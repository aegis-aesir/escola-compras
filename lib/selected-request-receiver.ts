import {validReceipt} from './selected-request-consent';
import {z} from 'zod';
import {submittedPurchase} from './submitted-purchase';
import {hasMessageSelection} from '../integrations/openclaw/selected-message.mjs';
import {budgetMonth} from '../app/budget';

const encoder=new TextEncoder();
const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function digest(value:string) {
  const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(value));
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
}
export async function confirmed(body:string, hex:string|null, key:string) {
  if(!hex||!(/^[a-f0-9]{64}$/.test(hex)))return false;
  const signature=Uint8Array.from(hex.match(/../g)!,x=>parseInt(x,16));
  const cryptoKey=await crypto.subtle.importKey('raw',encoder.encode(key),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',cryptoKey,signature,encoder.encode(body));
}
const envelope=z.object({selected:z.record(z.string(),z.unknown()),data:z.record(z.string(),z.unknown()),binding:z.object({subject:z.string().min(1),sessionId:z.string().min(1),instructionId:z.string().min(1),targetId:z.string().min(1)}).strict().optional(),confirmationId:z.string().trim().min(1).max(200)}).strict();

type Scope = {db:D1Database;token:string;confirmKey:string;actor:{id:string;name:string;role:'solicitante';department:string};
  ownerMarker?:string; identity?:{subject:string;phone:string;consentKey:string}};
export async function receiveSelectedRequest(request:Request,path:string,{db,token,confirmKey,actor,ownerMarker,identity}:Scope) {
  if(token.length<32 || confirmKey.length<32 || token===confirmKey) return response({},503);
  if(request.headers.get('authorization')!=='Bearer '+token)return response({},401);
  try{
    const school=await db.prepare('SELECT owner,data FROM school WHERE id=1').first<{owner:string;data:string}>();
    if(!school || (ownerMarker && school.owner!==ownerMarker))return response({},503);
    if(request.method==='GET'&&/^\/requests\/[a-f0-9-]{36}$/.test(path)){
      const id=path.slice('/requests/'.length);
      const owned=await db.prepare("SELECT json_extract(data,'$.code') code,json_extract(data,'$.status') status FROM records WHERE id=? AND kind='request' AND json_extract(data,'$.authorId')=? AND json_extract(data,'$.selectedSource') IS NOT NULL").bind(id,actor.id).first<{code:string;status:string}>();
      return owned?response({id,...owned}):response({},404);
    }
    if(path!=='/requests'||request.method!=='POST')return response({},404);
    const body=await request.text();
    if(body.length>256000)return response({},413);
    if(!await confirmed(body,request.headers.get('X-CEEA-Confirmation'),confirmKey))return response({},403);
    if(identity && !await validReceipt(request.headers.get('X-CEEA-Operator-Consent'),identity.consentKey,identity.subject,request.headers.get('X-CEEA-Confirmation')!))return response({},403);
    const parsed=envelope.safeParse(JSON.parse(body));
    if(!parsed.success||!hasMessageSelection(parsed.data.selected))return response({},400);
    const {data,selected,confirmationId,binding}=parsed.data;
    if (identity && (!binding || binding.subject!==identity.subject || binding.targetId!==selected.messageId ||
        selected.from!==identity.phone || (selected.selection as {actor:string}).actor!==identity.subject)) return response({},403);
    const origin=await digest(JSON.stringify([selected.protocol,selected.accountId,selected.messageId]));
    const id=[origin.slice(0,8),origin.slice(8,12),origin.slice(12,16),origin.slice(16,20),origin.slice(20,32)].join('-');
    const fingerprint=await digest(JSON.stringify([selected.from,selected.messageId,selected.text,selected.receivedAt,selected.selection&&
      (selected.selection as {attachmentIds:string[]}).attachmentIds,data]));
    const prior=()=>db.prepare("SELECT json_extract(data,'$.selectedSource.fingerprint') fingerprint FROM records WHERE id=? AND kind='request' AND json_extract(data,'$.authorId')=?").bind(id,actor.id).first<{fingerprint:string}>();
    const existing=await prior();
    if(existing)return existing.fingerprint===fingerprint?response({id}):response({},409);
    const now=new Date().toISOString();
    const submission=submittedPurchase(data,actor,JSON.parse(school.data),id,now);
    const purchase={...submission,selectedSource:{origin,fingerprint,confirmationId,protocol:selected.protocol,
      accountId:selected.accountId,messageId:selected.messageId,
      ...(binding ? {instructionId:binding.instructionId,subject:binding.subject} : {}),
      attachmentIds:(selected.selection as {attachmentIds:string[]}).attachmentIds}};
    const write=db.prepare("INSERT INTO records(id,kind,data,version) SELECT ?,'request',?,1 WHERE NOT EXISTS (SELECT 1 FROM records WHERE kind='budget_closing' AND json_extract(data,'$.month')=? AND json_extract(data,'$.status')='Concluído') ON CONFLICT(id) DO NOTHING").bind(id,JSON.stringify(purchase),budgetMonth(purchase as Parameters<typeof budgetMonth>[0]));
    const log=db.prepare("INSERT INTO audit(id,entity,actor,action,at) SELECT ?,?,?,?,? WHERE changes()=1").bind(crypto.randomUUID(),id,actor.name,'Solicitação confirmada após seleção individual',now);
    const [written]=await db.batch([write,log]);
    if(written.meta.changes===1)return response({id},201);
    return (await prior())?.fingerprint===fingerprint?response({id}):response({},409);
  }catch(err){
    if(err instanceof SyntaxError||err instanceof z.ZodError)return response({},400);
    if(err instanceof Error&&'status' in err&&[400,403,409].includes(Number(err.status)))return response({},Number(err.status));
    return response({},503);
  }
}
