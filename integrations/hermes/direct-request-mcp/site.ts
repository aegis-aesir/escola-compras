import operatorPage from './operator.html?raw';
import {handleDirect} from './handler';

export async function directEndpoint(req:Request,env:{DB?:D1Database;DIRECT_MCP_BEARER_DIGEST?:string;DIRECT_GRANT_SIGNER?:string;DIRECT_HOST_PUBLIC?:string}){
  const digest=env.DIRECT_MCP_BEARER_DIGEST;
  if(!env.DB||new URL(req.url).origin!=='https://ceea.colegioestrelas.com'||!digest||!/^[a-f0-9]{64}$/.test(digest))return new Response(null,{status:503});
  const row=await env.DB.prepare('SELECT data FROM school WHERE id=1').first<{data:string}>();
  const departments=row&&JSON.parse(row.data).departments;
  if(!Array.isArray(departments))return new Response(null,{status:503});
  return handleDirect(req,env.DB,{OPERATOR_ID:'user:diretoria.adm',digest,DIRECT_GRANT_SIGNER:env.DIRECT_GRANT_SIGNER,DIRECT_HOST_PUBLIC:env.DIRECT_HOST_PUBLIC},departments,operatorPage);
}
