import {acceptHost,issueGrant,connectPage,stateSchema,type GrantKeys} from './direct-grant';
import {z} from 'zod';
import {createHash,timingSafeEqual} from 'node:crypto';
import {readSession,localSessionDigest} from '../../../lib/local-auth';
import {submittedPurchase} from '../../../lib/submitted-purchase';
import type {Purchase} from '../../../app/model';
import {defaultEstimateCriteria,estimateCriteriaSchema,type EstimateCriteria} from '../../../app/estimate-criteria';
import {withAuthorizedEstimateCriteria,estimateJob} from '../../../lib/integrations';
import {listingUrl,verifyProduct} from './product-verification';
import {estimateFromLines,type EstimateLine} from '../../../app/estimate-lines';
import {budgetMonth} from '../../../app/budget';


const answer=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const text=(max:number)=>z.string().trim().min(1).max(max);
const itemFields={item:text(140),quantity:z.number().int().min(1).max(100000),unit:text(30),category:text(80)};
const common={purpose:z.string().trim().min(5).max(2000),role:text(100),deliveryLocation:text(150),priority:z.enum(['Essencial','Importante','Adiável']),classification:text(80),
  stockVerified:z.literal(true),duplicationVerified:z.literal(true),quantityVerified:z.literal(true)};
const simple={...common,...itemFields,price:z.number().finite().nonnegative().optional()};
export const quote=z.object({...common,mode:z.literal('quote'),title:text(140),sourceName:text(150),reason:text(500),
  requestType:z.enum(['Compra','Manutenção','Serviço']),items:z.array(z.object({...itemFields,
    unitPrice:z.number().positive().max(10000000).multipleOf(.01)}).strict()).min(1).max(50)}).strict();
export const multiple=z.object({...common,mode:z.literal('common'),title:text(140),requestType:z.enum(['Compra','Manutenção','Serviço']),
  items:z.array(z.object({...itemFields,price:z.number().finite().nonnegative().optional()}).strict()).min(1).max(50)}).strict();
const entry=z.union([multiple,z.object(simple).strict(),quote,z.object({...simple,mode:z.literal('listing'),url:listingUrl,model:text(160)}).strict()]);
type Input=z.infer<typeof entry>;
const source='hermes-operacional-direct-v1';
const director='user:diretoria.adm';
type Draft={criteria?:EstimateCriteria;allCriteria?:EstimateCriteria[];confirmedAt?:string;owner:string;session:string;expires:number;stage:string;input:Input;department:string;operatorName:string;review:string};
const hash=(s:string)=>createHash('sha256').update(s).digest();
export function purchase(input:Input,actor:{id:string;name:string;department:string},departments:string[],id:string,now:string){
  const supplied='items' in input;
  const items=supplied?input.mode==='quote'?input.items.map(i=>({...i,price:i.unitPrice})):input.items:[input];
  return submittedPurchase({title:supplied?input.title:input.item,department:actor.department,reason:input.purpose,priority:input.priority,
    items:items.map(i=>({name:i.item,quantity:i.quantity,unit:i.unit,category:i.category,spec:'',estimatedUnitPrice:i.price})),
    form:{version:2,kind:'monthly',accepted:true,references:[],fields:{responsible:actor.name,role:input.role,
      deliveryLocation:input.deliveryLocation,purpose:input.purpose,requestPriority:input.priority,classification:input.classification,
      requestType:supplied?input.requestType:'Compra',stockVerified:input.stockVerified,duplicationVerified:input.duplicationVerified,quantityVerified:input.quantityVerified}}},
    {...actor,role:'solicitante'},{departments},id,now);
}
export function suppliedEstimate(q:z.infer<typeof quote>,items:Purchase['items'],actor:string,now:string){
  const lines:EstimateLine[]=q.items.flatMap((item,itemIndex)=>[
    {kind:'product',itemIndex,value:item.unitPrice,origin:'manual',sourceName:q.sourceName,author:actor,at:now},
    {kind:'freight',itemIndex,value:null,origin:'pending',reason:'Frete não informado no orçamento',at:now}
  ]);
  return estimateFromLines(lines,items,{method:'manual',notes:q.reason,recordedAt:now});
}
export async function handleDirect(req:Request,db:D1Database,env:{OPERATOR_ID:string;digest:string;MODEL_READER?:Fetcher}&GrantKeys,departments:string[],operatorPage:string,dev=false){
  const url=new URL(req.url);
  const agent=url.pathname.startsWith('/mcp/');
  if(req.method==='POST'&&url.pathname==='/operador/propostas-diretas'){
    try{
      const packet=await acceptHost(req,db,env);if(!packet)return answer({},403);
      const input=entry.parse(packet.input),{grant,account}=packet;
      const now=new Date().toISOString(),id=grant.id;
      const submitted=purchase(input,{id:grant.subject,...account},departments,id,now);
      const allCriteria=!('mode' in input)||input.mode==='common'?submitted.items.map(i=>estimateCriteriaSchema.parse(defaultEstimateCriteria(i))):undefined;
      const draft={owner:grant.subject,session:grant.session,expires:grant.expires,stage:'preparada',input,department:account.department,operatorName:account.name,review:crypto.randomUUID(),inputHash:packet.inputHash,criteria:allCriteria?.[0],allCriteria};
      const key='entrada:'+id;
      await db.prepare("INSERT INTO records VALUES (?,'direct_input',?,1) ON CONFLICT(id) DO NOTHING").bind(key,JSON.stringify(draft)).run();
      const existing=await db.prepare("SELECT json_extract(data,'$.inputHash') hash FROM records WHERE id=? AND kind='direct_input'").bind(key).first<{hash:string}>();
      if(existing?.hash!==packet.inputHash)return answer({error:'Conteúdo alterado. Inicie uma nova prévia.'},409);
      return answer({id,expires:grant.expires,reviewUrl:url.origin+'/operador?revisar='+id});
    }catch{return answer({},400);}
  }
  let user=null,session=null;
  if(agent){
    if(!timingSafeEqual(hash(req.headers.get('authorization')??''),Buffer.from(env.digest,'hex')))return answer({},401);
  }else{
    const cookie=req.headers.get('cookie')??'';
    user=await readSession(db,cookie,dev);
    const reviewLink=url.pathname==='/operador'&&/^[a-f0-9-]{36}$/.test(url.searchParams.get('revisar')||'');
    const connect=url.pathname==='/operador/conectar'&&stateSchema.safeParse(url.searchParams.get('state')).success;
    if(!user&&req.method==='GET'&&(reviewLink||connect))return Response.redirect(url.origin+'/login?retorno='+encodeURIComponent(url.pathname+url.search),302);
    if(!user||user.id!==director||user.id!==env.OPERATOR_ID||user.role!=='administrativo')return answer({},403);
    session=localSessionDigest(cookie,dev);
    if(!session)return answer({},403);
    if(connect&&req.method==='GET')return connectPage(url.searchParams.get('state')!);
    if(connect&&req.method==='POST'){
      if(req.headers.get('origin')!==url.origin||!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return answer({},403);
      const state=(await req.formData()).get('state');
      if(state!==url.searchParams.get('state'))return answer({},400);
      return issueGrant(db,env,user.id,session,state as string);
    }
    if(req.method==='GET'&&url.pathname==='/operador')return new Response(operatorPage,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY'}});
    if(req.method==='POST'&&(req.headers.get('origin')!==url.origin||!req.headers.get('content-type')?.startsWith('application/json')))return answer({},403);
  }
  try{
    if(!agent&&user&&url.pathname==='/operador/entrada'&&req.method==='POST'){
      const raw=await req.json();
      const parsed=entry.safeParse(raw);
      if(!parsed.success)return answer({error:raw && typeof raw==='object' && 'mode' in raw && raw.mode==='quote'?'Complete a origem, o motivo e os dados de cada linha do orçamento (item, categoria, quantidade, unidade e preço unitário).':'Confira os campos da solicitação.'},400);
      const input=parsed.data,id=crypto.randomUUID();
      const submitted=purchase(input,user,departments,id,new Date().toISOString());
      const allCriteria=!('mode' in input)||input.mode==='common'?submitted.items.map(i=>estimateCriteriaSchema.parse(defaultEstimateCriteria(i))):undefined;
      const criteria=allCriteria?.[0];
      const draft={criteria,allCriteria,owner:user.id,session,expires:Date.now()+900000,stage:'entrada',input,department:user.department,operatorName:user.name,review:crypto.randomUUID()};
      await db.prepare("INSERT INTO records VALUES (?,'direct_input',?,1)").bind('entrada:'+id,JSON.stringify(draft)).run();
      return answer({id},201);
    }
    const match=/^\/(mcp|operador)\/(preparar|registrar|consultar|revisar|confirmar|claim|finish)\/([0-9a-f-]{36})$/.exec(url.pathname);
    if(!match)return answer({},404);
    const [, ,action,id]=match;
    const own=async()=>{const row=await db.prepare("SELECT json_extract(data,'$.code') code,json_extract(data,'$.status') status,json_extract(data,'$.productVerification') verification FROM records WHERE id=? AND kind='request' AND json_extract(data,'$.directOrigin')=? AND json_extract(data,'$.authorId')=?").bind(id,source,env.OPERATOR_ID).first<{code:string;status:string;verification:string|null}>();
      return row?{code:row.code,status:row.status,...(row.verification?{verificacao:JSON.parse(row.verification)}:{})}:null;
    };
    async function finishVerification(){
      if(!dev)return;
      const key='verify:'+id;
      const token=crypto.randomUUID();
      const claimed=await db.prepare(`UPDATE records SET data=json_set(data,'$.state','reading','$.lease',?,'$.token',?)
        WHERE id=? AND kind='direct_verification' AND (json_extract(data,'$.state')='queued' OR json_extract(data,'$.lease')<?)
        AND json_extract(data,'$.state')!='done' RETURNING data`).bind(Date.now()+30000,token,key,Date.now()).first<{data:string}>();
      if(!claimed)return;
      const task=JSON.parse(claimed.data);
      const evidence=await verifyProduct(task.url,task.model,env.MODEL_READER);
      await db.batch([
        db.prepare("UPDATE records SET data=json_set(data,'$.state','done','$.result',json(?)) WHERE id=? AND json_extract(data,'$.token')=?").bind(JSON.stringify(evidence),key,token),
        db.prepare("UPDATE records SET data=json_set(data,'$.status','admin_review','$.updatedAt',?,'$.productVerification',json(?)),version=version+1 WHERE id=? AND kind='request' AND json_extract(data,'$.status')='estimating' AND changes()=1").bind(new Date().toISOString(),JSON.stringify(evidence),id)
      ]);
    }
    if(!dev&&agent&&req.method==='POST'&&['claim','finish'].includes(action)){
      if(!(await own()))return answer({},404);
      const key='verify:'+id;
      if(action==='claim'){
        const token=crypto.randomUUID();
        const row=await db.prepare("UPDATE records SET data=json_set(data,'$.token',?,'$.state','reading','$.lease',?) WHERE id=? AND kind='direct_verification' AND (json_extract(data,'$.state')='queued' OR (json_extract(data,'$.state')='reading' AND json_extract(data,'$.lease')<?)) RETURNING data").bind(token,Date.now()+180000,key,Date.now()).first<{data:string}>();
        return answer(row?JSON.parse(row.data):{});
      }
      const result=z.object({token:z.string().uuid(),evidence:z.discriminatedUnion('status',[
        z.object({status:z.literal('confirmed'),description:text(300),model:text(160)}).strict(),
        z.object({status:z.literal('not_confirmed'),diagnostic:z.enum(['source_unavailable','invalid_request','model_mismatch','insufficient_evidence'])}).strict()
      ])}).strict().parse(await req.json());
      const row=await db.prepare("SELECT data FROM records WHERE id=? AND kind='direct_verification'").bind(key).first<{data:string}>();
      if(!row)return answer({},404);
      const task=JSON.parse(row.data);
      if(result.evidence.status==='confirmed'&&result.evidence.model.trim().toLowerCase()!==task.model.trim().toLowerCase())return answer({},400);
      const evidence=JSON.stringify({...result.evidence,url:task.url,checkedAt:new Date().toISOString()});
      const [updated]=await db.batch([
        db.prepare("UPDATE records SET data=json_set(data,'$.state','done','$.result',json(?)) WHERE id=? AND json_extract(data,'$.state')='reading' AND json_extract(data,'$.token')=? AND json_extract(data,'$.lease')>?").bind(evidence,key,result.token,Date.now()),
        db.prepare("UPDATE records SET data=json_set(data,'$.status','admin_review','$.productVerification',json(?),'$.updatedAt',?),version=version+1 WHERE id=? AND kind='request' AND json_extract(data,'$.status')='estimating' AND changes()=1").bind(evidence,new Date().toISOString(),id)
      ]);
      return answer({},updated.meta.changes?200:409);
    }
    const previewStatus=agent&&action==='consultar'&&req.method==='GET'&&url.searchParams.get('previa')==='1';
    if(agent&&action==='consultar'&&req.method==='GET'&&!previewStatus){const row=await own();return row?answer({id,...row}):answer({},404);}
    if(agent&&action==='registrar'&&req.method==='POST'){const previous=await own();if(previous){await finishVerification();return answer({id,...await own()});}}
    const key='entrada:'+id;
    const row=await db.prepare("SELECT data FROM records WHERE id=? AND kind='direct_input'").bind(key).first<{data:string}>();
    if(!row)return answer({},404);
    const d:Draft=JSON.parse(row.data);
    if(d.owner!==director||d.owner!==env.OPERATOR_ID||d.expires<=Date.now()||(!agent&&session!==d.session))return answer({},403);
    if(previewStatus){
      const active=await db.prepare(`SELECT 1 FROM records s JOIN records u
        ON u.id=json_extract(s.data,'$.userId') AND u.kind='local_user'
        WHERE s.id=? AND s.kind='local_session' AND u.id=? AND json_extract(s.data,'$.expiresAt')>?
        AND u.version=json_extract(s.data,'$.userVersion') AND json_extract(u.data,'$.active')=1
        AND json_extract(u.data,'$.role')='administrativo' AND json_extract(u.data,'$.deletedAt') IS NULL`)
        .bind('session:'+d.session,d.owner,Date.now()).first();
      if(!('inputHash' in d)||!active)return answer({},403);
      return answer({status:await own()?'registered':d.stage==='confirmada'?'confirmed':'pending'});
    }
    if(agent&&action==='preparar'&&req.method==='POST'){
      await db.prepare("UPDATE records SET data=json_set(data,'$.stage','preparada') WHERE id=? AND json_extract(data,'$.stage')='entrada'").bind(key).run();
      return answer({id,input:d.input,criterios:d.criteria,criteriosPorItem:d.allCriteria,department:d.department,frete:'Não informado',revisao:'/operador/revisar/'+id});
    }
    if(!agent&&action==='revisar'&&req.method==='GET'&&d.stage==='preparada')return answer({id,input:d.input,criterios:d.criteria,criteriosPorItem:d.allCriteria,department:d.department,frete:'Não informado',revisao:d.review});
    if(!agent&&action==='confirmar'&&req.method==='POST'&&d.stage==='preparada'){
      const confirmation=z.object({revisao:z.literal(d.review),confirmar:z.literal(true),...('mode' in d.input?
        {modo:z.literal(d.input.mode)}:{autorizarEstimativa:z.literal(true)})}).strict().parse(await req.json());
      const updated=await db.prepare("UPDATE records SET data=json_set(data,'$.stage','confirmada','$.confirmedAt',?) WHERE id=? AND json_extract(data,'$.review')=? AND json_extract(data,'$.stage')='preparada'").bind(new Date().toISOString(),key,confirmation.revisao).run();
      return updated.meta.changes?answer({id,confirmada:true}):answer({},409);
    }
    if(agent&&action==='registrar'&&req.method==='POST'&&d.stage==='confirmada'){
      const now=new Date().toISOString();
      const p=purchase(d.input,{id:d.owner,name:d.operatorName,department:d.department},departments,id,now);
      if(!d.confirmedAt)return answer({},409);
      const initial:Purchase={...p,priority:d.input.priority,id,version:1,status:'pending'};
      let next=initial,action:string,decision:string;
      const tasks:D1PreparedStatement[]=[];
      if('mode' in d.input&&d.input.mode==='quote'){
        const q=d.input;
        next={...initial,status:'admin_review',estimate:suppliedEstimate(q,p.items,d.operatorName,d.confirmedAt)};
        action='supplied_quote';decision='Diretor confirmou o orçamento fornecido e dispensou a pesquisa: '+q.reason;
      }else if('mode' in d.input&&d.input.mode==='listing'){
        next={...initial,status:'estimating'};
        action='verify_product';decision='Diretor autorizou somente verificar a existência do modelo do anúncio';
        tasks.push(db.prepare("INSERT INTO records SELECT ?,'direct_verification',?,1 WHERE changes()=1").bind('verify:'+id,JSON.stringify({url:d.input.url,model:d.input.model,state:'queued'})));
      }else{
        if(!d.criteria?.authorizedSites?.length)return answer({},409);
        const criteria=(d.allCriteria??[d.criteria]).map((c,index)=>({index,criteria:estimateCriteriaSchema.parse(c)}));
        if(criteria.length!==initial.items.length)return answer({},409);
        next=withAuthorizedEstimateCriteria(initial,criteria,d.operatorName,d.confirmedAt);
        for(const {index} of criteria){
          const job=await estimateJob(next,index,'estimate_search',now);
          tasks.push(db.prepare("INSERT INTO records SELECT ?,'integration_job',?,1 WHERE changes()=1").bind(job.id,JSON.stringify(job)));
        }
        action='research';decision='Diretor autorizou os critérios e o início da estimativa';
      }
      const record={...next,directOrigin:source,directAuthorization:{operatorId:d.owner,role:'administrativo',confirmedAt:d.confirmedAt,review:d.review,action,createdBy:source}};
      const write=db.prepare(`INSERT INTO records(id,kind,data,version) SELECT ?,'request',?,1 FROM records s JOIN records u ON u.id=json_extract(s.data,'$.userId')
        WHERE s.id=? AND s.kind='local_session' AND u.kind='local_user' AND u.id=? AND u.version=json_extract(s.data,'$.userVersion')
        AND json_extract(s.data,'$.expiresAt')>? AND json_extract(u.data,'$.active')=1 AND json_extract(u.data,'$.deletedAt') IS NULL
        AND json_extract(u.data,'$.role')='administrativo' AND json_extract(u.data,'$.department')=?
        AND EXISTS(SELECT 1 FROM records d WHERE d.id=? AND d.kind='direct_input' AND json_extract(d.data,'$.stage')='confirmada' AND json_extract(d.data,'$.expires')>?)
        AND NOT EXISTS(SELECT 1 FROM records WHERE kind='budget_closing' AND json_extract(data,'$.month')=? AND json_extract(data,'$.status')='Concluído')
        ON CONFLICT(id) DO NOTHING`).bind(id,JSON.stringify(record), 'session:'+d.session,d.owner,Date.now(),d.department,key,Date.now(),budgetMonth(p as Parameters<typeof budgetMonth>[0]));
      // changes() encadeia as inserções no mesmo batch: nenhum efeito adicional em retry.
      await db.batch([write,...tasks,
        db.prepare('INSERT INTO audit SELECT ?,?,?,?,? WHERE changes()=1').bind(crypto.randomUUID(),id,source,'Solicitação criada pelo serviço MCP após confirmação da prévia',now),
        db.prepare('INSERT INTO audit SELECT ?,?,?,?,? WHERE changes()=1').bind(crypto.randomUUID(),id,d.owner,decision,d.confirmedAt)]);
      if(action==='verify_product')await finishVerification();
      const result=await own();
      return result?answer({id,...result}):answer({},409);
    }
    return answer({},403);
  }catch(e){return answer({},e instanceof z.ZodError||e instanceof SyntaxError||e instanceof Error&&'status' in e?400:503);}
}
