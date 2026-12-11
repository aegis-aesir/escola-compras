import {createHash,createPrivateKey,createPublicKey,randomUUID,sign,verify} from 'node:crypto';
import {z} from 'zod';
export type GrantKeys={DIRECT_GRANT_SIGNER?:string;DIRECT_HOST_PUBLIC?:string};
export const stateSchema=z.string().regex(/^[\w-]{43}$/);
const callback='https://hermes-agents.tailc8f777.ts.net/ceea-rascunho/conectar';
const issuer='https://ceea.colegioestrelas.com';
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url');
const noCache={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
export function connectPage(state:string){
 stateSchema.parse(state);
 return new Response('<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Conectar ao Operacional</title><main><h1>Nova entrada pelo Hermes</h1><p>Conecte esta sessão para descrever uma nova solicitação ao Operacional. Você poderá revisar os itens antes de confirmar o pedido.</p><form method="POST"><input type="hidden" name="state" value="'+state+'"><button>Conectar ao Operacional</button></form></main></html>',{headers:{...noCache,'Content-Type':'text/html;charset=utf-8'}});
}
export async function issueGrant(db:D1Database,keys:GrantKeys,subject:string,session:string,state:string){
 if(!keys.DIRECT_GRANT_SIGNER||!keys.DIRECT_HOST_PUBLIC)return new Response(null,{status:503,headers:noCache});
 const now=Math.floor(Date.now()/1000),jti=randomUUID();
 const claims={iss:issuer,aud:'hermes-operacional-draft',sub:subject,scope:'draft:direct',state:stateSchema.parse(state),jti,iat:now,exp:now+900};
 const head=encode({alg:'EdDSA',typ:'JWT'})+'.'+encode(claims);
 const key=createPrivateKey({key:Buffer.from(keys.DIRECT_GRANT_SIGNER,'base64'),format:'der',type:'pkcs8'});
 const jwt=head+'.'+sign(null,Buffer.from(head),key).toString('base64url');
 await db.prepare("INSERT INTO records VALUES (?,'direct_grant',?,1)").bind('grant:'+sha(jwt),JSON.stringify({id:jti,subject,session,expires:claims.exp*1000})).run();
 return new Response(null,{status:303,headers:{...noCache,Location:callback+'#grant='+jwt+'&state='+state}});
}
export async function acceptHost(req:Request,db:D1Database,keys:GrantKeys){
 if(!keys.DIRECT_HOST_PUBLIC||!req.headers.get('content-type')?.startsWith('application/json'))return null;
 const signature=req.headers.get('X-CEEA-Proof')||'';
 if(!/^[\w-]{86}$/.test(signature))return null;
 const body=await req.text();
 if(body.length>65536||!verify(null,Buffer.from(body),createPublicKey({key:Buffer.from(keys.DIRECT_HOST_PUBLIC,'base64'),format:'der',type:'spki'}),Buffer.from(signature,'base64url')))return null;
 const packet=z.object({grant:z.string().max(2000),input:z.unknown()}).strict().parse(JSON.parse(body));
 const row=await db.prepare(`SELECT g.data grantData,u.data account FROM records g
 JOIN records s ON s.id='session:'||json_extract(g.data,'$.session') AND s.kind='local_session'
 JOIN records u ON u.id=json_extract(s.data,'$.userId') AND u.kind='local_user'
 WHERE g.id=? AND g.kind='direct_grant' AND json_extract(g.data,'$.expires')>?
 AND u.id='user:diretoria.adm' AND json_extract(g.data,'$.subject')=u.id AND json_extract(u.data,'$.role')='administrativo'
 AND json_extract(u.data,'$.active')=1 AND json_extract(u.data,'$.deletedAt') IS NULL AND u.version=json_extract(s.data,'$.userVersion')
 AND json_extract(s.data,'$.expiresAt')>?`).bind('grant:'+sha(packet.grant),Date.now(),Date.now()).first<{grantData:string;account:string}>();
 if(!row)return null;
 return {grant:JSON.parse(row.grantData) as {id:string;session:string;subject:string;expires:number},account:JSON.parse(row.account) as {name:string;department:string},input:packet.input,inputHash:sha(JSON.stringify(packet.input))};
}
