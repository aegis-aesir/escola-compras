import type {Member} from '../app/model';

type Recipient=Pick<Member,'id'|'role'>;
export type PurchaseNotice={id:string;requestId:string;title:string;action:string;at:string;kind:'estimate'|'correction'|'reply'|'recurring';isRead:number};
function eventQuery(user:Recipient){
  const sector=user.role==='solicitante';
  const allowed=sector ? "instr(a.action,'Devolvido ao setor para complementação até ')=1 AND json_extract(r.data,'$.authorId')=?" :
    "(instr(a.action,'Estimativa automática concluída com ')=1 OR instr(a.action,'Estimativa automática preenchida com fontes')=1 OR instr(a.action,'Revisão da estimativa: resultado da nova busca de ')=1 OR instr(a.action,'Solicitação complementada pelo setor')=1)";
  return {sql:`FROM audit a JOIN records r ON r.id=a.entity AND r.kind='request'
    WHERE ((${allowed}) OR (instr(a.action,'Rascunho recorrente disponível')=1 AND json_extract(r.data,'$.authorId')=?))`,args:sector?[user.id,user.id]:[user.id]};
}
export function receivesNotices(role:Member['role']){return ['admin','administrativo','solicitante'].includes(role)}
export async function listNotices(db:D1Database,user:Recipient){
  if(!receivesNotices(user.role))return {items:[],unread:0};
  const {sql,args}=eventQuery(user);
  const rows=await db.prepare(`WITH feed AS (
    SELECT a.id,a.entity AS requestId,json_extract(r.data,'$.title') AS title,a.action,a.at,
    CASE WHEN instr(a.action,'Rascunho recorrente disponível')=1 THEN 'recurring' WHEN instr(a.action,'Devolvido ao setor')=1 THEN 'correction' WHEN instr(a.action,'Solicitação complementada')=1 THEN 'reply' ELSE 'estimate' END AS kind,
    EXISTS(SELECT 1 FROM records s WHERE s.id=?||a.id AND s.kind='notice_read') AS isRead ${sql})
    SELECT id,requestId,title,action,at,kind,isRead,unread FROM (
      SELECT *,SUM(1-isRead) OVER () AS unread,
        ROW_NUMBER() OVER (PARTITION BY isRead ORDER BY at DESC,id DESC) AS position FROM feed
    ) WHERE position<=80 ORDER BY isRead,at DESC,id DESC`)
    .bind('notice-read:'+user.id+':',...args).all<PurchaseNotice&{unread:number}>();
  return {items:rows.results,unread:rows.results[0]?.unread??0};
}
export async function markNoticeRead(db:D1Database,user:Recipient,id:string){
  if(!receivesNotices(user.role))return;
  const {sql,args}=eventQuery(user);
  await db.prepare(`INSERT OR IGNORE INTO records(id,kind,data,version)
    SELECT ?,'notice_read','{}',1 ${sql} AND a.id=?`).bind('notice-read:'+user.id+':'+id,...args,id).run();
}
