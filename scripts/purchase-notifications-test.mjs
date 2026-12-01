import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import {readFile} from 'node:fs/promises';

await build({entryPoints:['lib/purchase-notifications.ts'],outfile:'outputs/purchase-notifications.mjs',bundle:true,platform:'node',format:'esm'});
const {listNotices,markNoticeRead}=await import('../outputs/purchase-notifications.mjs');
const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response()}}',d1Databases:['DB']});
try{
  const db=await mf.getD1Database('DB');
  for(const sql of (await readFile('drizzle/0000_flawless_korvac.sql','utf8')).split('--> statement-breakpoint'))await db.prepare(sql).run();
  await db.prepare("INSERT INTO records VALUES ('r','request',?,1)").bind(JSON.stringify({title:'Teste',authorId:'s'})).run();
  for(const [id,action] of Object.entries({a:'Estimativa automática concluída com 1 falha na pesquisa',b:'Devolvido ao setor para complementação até amanhã',c:'Solicitação complementada pelo setor; aguardando análise',d:'Evento interno'}))
    await db.prepare("INSERT INTO audit VALUES (?,'r','Teste',?,'2026-12-01')").bind(id,action).run();
  const sector={id:'s',role:'solicitante'},admin={id:'a',role:'admin'};
  assert.deepEqual((await listNotices(db,sector)).items.map(x=>x.id),['b']);
  assert.equal((await listNotices(db,{...sector,id:'outro'})).unread,0);
  assert.deepEqual((await listNotices(db,admin)).items.map(x=>x.kind),['reply','estimate']);
  await markNoticeRead(db,sector,'a');
  await markNoticeRead(db,admin,'a');await markNoticeRead(db,admin,'a');
  assert.equal((await listNotices(db,admin)).unread,1);
  assert.equal((await listNotices(db,{id:'adm2',role:'administrativo'})).unread,2);
  assert.equal((await listNotices(db,{id:'f',role:'financeiro'})).unread,0);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM records WHERE kind='notice_read'").first()).n,1);
  await db.prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<80)
    INSERT INTO audit SELECT 'nova-'||i,'r','Teste','Estimativa automática preenchida com fontes','2026-12-02' FROM n`).run();
  const feed=await listNotices(db,admin);
  assert.equal(feed.unread,81);
  assert.equal(feed.items.filter(x=>!x.isRead).length,80);
  assert.deepEqual(feed.items.filter(x=>x.isRead).map(x=>x.id),['a']);
  console.log('PASS: arquivo disponível mesmo com mais de 80 avisos não lidos.');
  console.log('PASS: eventos, permissões, leitura individual e idempotência.');
}finally{await mf.dispose()}
