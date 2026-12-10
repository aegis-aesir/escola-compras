import {readSession,localSessionDigest} from './local-auth';
import {confirmed} from './selected-request-receiver';
import {makeReceipt,validReceipt} from './selected-request-consent';
import {hasMessageSelection} from '../integrations/openclaw/selected-message.mjs';
import {submittedPurchase} from './submitted-purchase';

const escape=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const page=(content:string,status=200)=>new Response('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Confirmar solicitação</title><main><h1>Confirmar solicitação</h1>'+content+'</main></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",'Referrer-Policy':'no-referrer'}});
export async function selectedRequestOperator(req:Request,env:Cloudflare.Env){
  const {DB:db,SELECTED_REQUEST_SUBJECT:subject,SELECTED_REQUEST_CONFIRM_KEY:key,SELECTED_REQUEST_CONSENT_KEY:consentKey,SELECTED_REQUEST_DEPARTMENT:department}=env;
  if(!db)return page('Serviço indisponível.',503);
  const cookie=req.headers.get('cookie')??'';
  const user=await readSession(db,cookie);
  if(!user)return page('<a href="/login">Entrar no Compras</a><p>Após entrar, volte a esta página para consultar o vínculo da conta.</p>',401);
  if(!subject||!key||key.length<32||!department||!consentKey||consentKey.length<32||consentKey===key||consentKey===env.SELECTED_REQUEST_TOKEN){
    return req.method==='GET'?page('<p>Configuração do registro pelo Operacional pendente.</p><p>Identificador da sua conta autenticada: <code>'+escape(user.id)+'</code></p>'):page('Confirmação indisponível.',503);
  }
  if(user.id!==subject)return page('Conta sem vínculo com esta seleção.',403);
  if(req.method==='GET')return page('<form method="post"><label>Prévia assinada do Operacional<br><textarea required name="package" rows="8"></textarea></label><p><button>Revisar mensagem e pedido</button></p></form>');
  if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin)return page('Origem inválida.',403);
  try{
    const raw=await req.text();
    if(raw.length>1000000)return page('Prévia muito grande.',413);
    const form=new URLSearchParams(raw);
    const packet=form.get('package')??'';
    const {body,signature}=JSON.parse(packet);
    if(typeof body!=='string'||body.length>256000||typeof signature!=='string'||!await confirmed(body,signature,key))return page('Assinatura inválida.',403);
    const {binding,selected,data,confirmationId}=JSON.parse(body);
    if(!hasMessageSelection(selected)||binding?.subject!==subject||binding.targetId!==selected.messageId||selected.selection.actor!==subject||
      selected.from!==env.SELECTED_REQUEST_PHONE||!binding.instructionId||!binding.sessionId||!confirmationId)return page('Seleção inválida.',403);
    const school=await db.prepare('SELECT data FROM school WHERE id=1').first<{data:string}>();
    if(!school)return page('Escola indisponível.',503);
    const purchase=submittedPurchase(data,{id:subject,name:user.name,role:'solicitante',department},JSON.parse(school.data),'preview',new Date().toISOString());
    const challengeSubject='review:'+localSessionDigest(cookie);
    if(form.get('confirm')==='yes'){
      if(!await validReceipt(form.get('review'),consentKey,challengeSubject,signature))return page('Revise a prévia nesta sessão.',403);
      const receipt=await makeReceipt(consentKey,subject,signature,Date.now()+900000);
      return page('<p>Seleção e prévia confirmadas. Entregue este código ao Operacional em até 15 minutos.</p><code>'+escape(receipt)+'</code>');
    }
    const challenge=await makeReceipt(consentKey,challengeSubject,signature,Date.now()+900000);
    return page('<p>Ordem '+escape(binding.instructionId)+' · Mensagem '+escape(selected.messageId)+'</p><p>'+escape(selected.text)+'</p>'+
      selected.attachments.map((a:{id:string;mimeType?:string})=>'<p>'+escape(a.mimeType??'Referência')+' · '+escape(a.id)+'</p>').join('')+
      '<h2>'+escape(purchase.title)+'</h2><p>'+escape(purchase.department)+' · '+escape(purchase.reason)+'</p><p>'+escape(purchase.form.fields.purpose)+'</p><ul>'+
      purchase.items.map(item=>'<li>'+escape(item.name)+' · '+escape(item.quantity)+' '+escape(item.unit)+' · Valor de referência: '+escape(item.estimatedUnitPrice??'Não informado')+'</li>').join('')+
      '</ul><p>Frete não informado.</p><details><summary>Formulário completo</summary><pre>'+escape(JSON.stringify(data,null,2))+'</pre></details>'+
      '<form method="post"><input type="hidden" name="review" value="'+challenge+'"><input type="hidden" name="package" value="'+escape(packet)+'"><label><input type="checkbox" required name="confirm" value="yes"> Selecionei esta mensagem e confirmo a criação com os dados acima.</label><p><button>Confirmar prévia</button></p></form>');
  }catch{return page('Prévia inválida.',400);}
}
