import {env} from 'cloudflare:workers';
import {currentLocalUser} from '../../local-session';
import {listNotices,markNoticeRead} from '../../../lib/purchase-notifications';

export const dynamic='force-dynamic';
export async function GET(){
  const user=await currentLocalUser();
  if(!user)return new Response(null,{status:401});
  return Response.json(await listNotices(env.DB!,user),{headers:{'Cache-Control':'private, no-store'}});
}
export async function POST(req:Request){
  const user=await currentLocalUser();
  if(!user)return new Response(null,{status:401});
  if(req.headers.get('origin')!==new URL(req.url).origin || !req.headers.get('content-type')?.startsWith('application/json'))return new Response(null,{status:403});
  const body=await req.json().catch(()=>null) as {id?:unknown}|null;
  if(typeof body?.id!=='string'||body.id.length>100)return new Response(null,{status:400});
  await markNoticeRead(env.DB!,user,body.id);
  return new Response(null,{status:204});
}
