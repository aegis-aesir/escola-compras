import {createHash, randomUUID, timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {budgetMonth} from '../../../app/budget';
import {purchase, quote, multiple, suppliedEstimate} from './handler';

export type DelegationConfig = {
  HERMES_DELEGATED_BEARER_DIGEST?:string;
  HERMES_DELEGATION_ID?:string;
  DIRECT_MCP_BEARER_DIGEST?:string;
};
const service='hermes-operacional-delegado';
const director='user:diretoria.adm';
const entry=z.discriminatedUnion('mode',[quote,multiple]);
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const reply=(status:number,data:unknown={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});

export async function delegatedRequest(req:Request,db:D1Database,env:DelegationConfig,departments:string[]){
  const digest=env.HERMES_DELEGATED_BEARER_DIGEST;
  const grant=env.HERMES_DELEGATION_ID;
  if(!digest || !/^[0-9a-f]{64}$/.test(digest) || digest===env.DIRECT_MCP_BEARER_DIGEST || !z.string().uuid().safeParse(grant).success)return reply(503);
  const authorization=req.headers.get('Authorization')??'';
  if(!authorization.startsWith('Bearer ') || !timingSafeEqual(Buffer.from(hash(authorization),'hex'),Buffer.from(digest,'hex')))return reply(401);
  const match=/^\/mcp\/delegado\/solicitacoes\/([^/]+)$/.exec(new URL(req.url).pathname);
  if(!match || !z.string().uuid().safeParse(match[1]).success)return reply(404);
  if(req.method!=='PUT' && req.method!=='GET')return reply(405);
  // The operation key is stable across retries; callers do not choose a purchase ID.
  const operationKey='operacao:'+service+':'+match[1].toLowerCase();
  const accountSQL="SELECT data FROM records WHERE id=? AND kind='local_user' AND json_extract(data,'$.role')='administrativo' AND json_extract(data,'$.active')=1 AND json_extract(data,'$.deletedAt') IS NULL";
  const account=await db.prepare(accountSQL).bind(director).first<{data:string}>();
  if(!account)return reply(403);
  const department=JSON.parse(account.data).department;
  if(!departments.includes(department))return reply(403);
  const read=()=>db.prepare(`SELECT r.id, json_extract(r.data,'$.code') code,json_extract(r.data,'$.status') status,
    json_extract(r.data,'$.estimateWaived') waived,json_extract(k.data,'$.fingerprint') fingerprint
    FROM records k JOIN records r ON r.id=json_extract(k.data,'$.id') AND r.kind='request'
    WHERE k.id=? AND k.kind='delegated_operation' AND json_extract(r.data,'$.authorId')=?
    AND json_extract(r.data,'$.delegatedAuthorization.delegatorId')=?`).bind(operationKey,service,director)
    .first<{id:string;code:string;status:string;waived:number|null;fingerprint:string}>();
  let fingerprint:string|undefined;
  if(req.method==='PUT'){
    if(!req.headers.get('content-type')?.startsWith('application/json'))return reply(415);
    const raw=await req.text();if(raw.length>65536)return reply(413);
    let input:z.infer<typeof entry>;
    try{input=entry.parse(JSON.parse(raw));}catch{return reply(400);}
    fingerprint=hash(JSON.stringify(input));
    const id=randomUUID(),now=new Date().toISOString();
    const actor={id:service,name:'Hermes Operacional',department};
    let initial;
    try{initial=purchase(input,actor,departments,id,now);}catch{return reply(400);}
    const isQuote=input.mode==='quote';
    const record={...initial,id,version:1,delegatedAuthorization:{actorId:service,delegatorId:director,
      grantId:grant,at:now,action:isQuote?'waive_estimate':'submit',source:'declared_by_service'},
      ...(input.mode==='quote'?{status:'admin_review',estimateWaived:true,estimate:suppliedEstimate(input,initial.items,actor.name,now)}:{})};
    const month=budgetMonth(initial as Parameters<typeof budgetMonth>[0]);
    await db.batch([
      db.prepare(`INSERT INTO records SELECT ?,'delegated_operation',?,1 WHERE EXISTS
        (SELECT 1 FROM (${accountSQL}) WHERE json_extract(data,'$.department')=?)
        AND NOT EXISTS(SELECT 1 FROM records WHERE kind='budget_closing' AND json_extract(data,'$.month')=? AND json_extract(data,'$.status')='Concluído')
        ON CONFLICT(id) DO NOTHING`).bind(operationKey,JSON.stringify({id,fingerprint}),director,department,month),
      db.prepare("INSERT INTO records SELECT ?,'request',?,1 WHERE changes()=1").bind(id,JSON.stringify(record)),
      db.prepare('INSERT INTO audit SELECT ?,?,?,?,? WHERE changes()=1').bind(randomUUID(),id,service,
        isQuote?'Solicitação registrada. Hermes Operacional dispensou a pesquisa por delegação de '+director+'; orçamento declarado pelo serviço.':'Solicitação registrada por delegação de '+director+'.',now)
    ]);
  }
  const row=await read();
  if(!row)return reply(req.method==='GET'?404:409);
  if(fingerprint && row.fingerprint!==fingerprint)return reply(409);
  return reply(200,{id:row.id,code:row.code,status:row.status,estimateWaived:!!row.waived});
}
