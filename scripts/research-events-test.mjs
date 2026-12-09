import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import {readFile,readdir} from 'node:fs/promises';
const bindings={name:'test-bindings',setup(b){
 b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'bindings',namespace:'test'}));
 b.onResolve({filter:/local-session$/},()=>({path:'session',namespace:'test'}));
 b.onLoad({filter:/.*/,namespace:'test'},a=>({contents:a.path==='bindings'?'export const env=globalThis.redoTestEnv;':'export const currentLocalUser=async()=>globalThis.redoTestUser;',loader:'js'}));
}};
await build({entryPoints:['app/api/data/route.ts'],outfile:'outputs/research-events-route.mjs',bundle:true,platform:'node',format:'esm',plugins:[bindings]});
await build({stdin:{contents:"export * from './lib/integrations';",resolveDir:process.cwd()},outfile:'outputs/research-events-api.mjs',bundle:true,platform:'node',format:'esm'});
const api=await import('../outputs/research-events-api.mjs?'+Date.now());

const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB']});
const later=(at,minutes)=>new Date(Date.parse(at)+minutes*60000).toISOString();
try{
 const db=await mf.getD1Database('DB'),now=new Date().toISOString(); // a rota HTTP usa o relógio real; um horário fixo deixa a tarefa no futuro
 const sql=await readFile('drizzle/'+(await readdir('drizzle')).find(n=>n.endsWith('.sql')),'utf8');
 for(const s of sql.split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await db.prepare(s).run();
 await db.prepare('INSERT INTO school VALUES (1,?,?)').bind('test',JSON.stringify({minQuotes:1,holidays:[],departments:['Administrativo']})).run();
 globalThis.redoTestEnv={DB:db,WHATSAPP_SEND_ENABLED:'false'};
 const adm={id:'adm',name:'TESTE ADM',role:'administrativo'};globalThis.redoTestUser=adm;
 const route=await import('../outputs/research-events-route.mjs?'+Date.now());
 const post=body=>route.POST(new Request('https://example.com/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
 const read=async id=>(await api.rows(db,'request')).find(r=>r.id===id);
 const jobs=async()=>(await api.rows(db,'integration_job'));

 const found={name:'Assento sanitário Modelo Alfa',spec:'Branco',unit:'un',quantity:5},missing={name:'Peça rara Modelo Ômega',spec:'Cinza',unit:'un',quantity:2};
 const source={title:'Página fictícia',url:'https://example.com/product',description:'Fonte fictícia'};
 const priced=(job,amount)=>{const quote=`Preço R$ ${amount.toFixed(2).replace('.',',')}`;return {jobId:job.id,leaseToken:job.leaseToken,outcome:'success',sources:[source],analysisReason:'Produto correspondente.',priceEvidence:{origin:'public',url:source.url,title:source.title,text:source.title+'\n'+quote+'\nPor unidade.',analysis:{status:'verified',sourceUrl:source.url,productName:source.title,productQuote:source.title,priceAmount:amount,currency:'BRL',priceType:'total',priceQuote:quote,packageQuantity:1,unit:'un',unitQuote:'Por unidade.',itemMatches:true,unitMatches:true,reason:'Produto, cor e unidade correspondem ao pedido.'}}}};
 const noPrice=job=>({jobId:job.id,leaseToken:job.leaseToken,outcome:'success',sources:[{...source,url:'https://example.com/other'}],analysisReason:'Nenhuma página mostra preço por unidade.'});
 const claim=async at=>api.claimJob(db,{},at,false,'criteria-v1');

 // Cenário de resultado parcial e reprocessamento, com a rota HTTP e D1 locais.
 const sample={id:'redo',code:'SIM-1',title:'Fictício',department:'Administrativo',authorId:'setor',authorName:'Setor de teste',
   status:'estimating',items:[found],quotes:[],createdAt:now,updatedAt:now};
 await db.prepare('INSERT INTO records VALUES (?,?,?,1)').bind('redo','request',JSON.stringify(sample)).run();
 await api.tick(db,{},now);
 const j=await claim(now);assert.equal(j.researchAttempt,1);
 await api.completeJob(db,noPrice(j),now);
 let saved=await read('redo');
 const criteria={searchName:'Assento sanitário',minimumRequirements:'Material branco',brandPolicy:'reference',brandModel:'',allowSimilar:true,authorizedSites:['amazon.com.br','mercadolivre.com.br']};
 const redo=async()=>{const r=await post({action:'research_item',id:'redo',version:(await read('redo')).version,itemIndex:0,criteria});assert.equal(r.status,200,await r.clone().text())};
 await redo();
 const previous=await claim(later(now,1));await redo();const current=await claim(later(now,2));
 const observation={at:later(now,2),round:'exact',store:'amazon.com.br',stage:'open',code:'blocked'};
 const secret='do-not-persist-TEST';
 await assert.rejects(()=>api.completeJob(db,{...priced(current,120),researchEvents:[{...observation,token:secret}]},later(now,3)));
 await assert.rejects(()=>api.completeJob(db,{...priced(current,120),researchEvents:[{...observation,store:'https://example.com/?secret='+secret}]},later(now,3)));
 await assert.rejects(()=>api.completeJob(db,{...priced(current,120),researchEvents:[{...observation,stage:'search',query:'https://example.com/?secret='+secret}]},later(now,3)));
 await assert.rejects(()=>api.completeJob(db,{...priced(current,120),researchEvents:[{...observation,stage:'search',step:'livre'}]},later(now,3)));
 await api.completeJob(db,{...priced(previous,21),researchEvents:[observation]},later(now,3));
 const currentLine=() => read('redo').then(r=>r.estimate.lines.find(l=>l.kind==='product'));
 assert.equal((await currentLine()).searchRevision,current.researchCriteria.revision);
 assert.equal((await currentLine()).value,null);
 const failure={jobId:current.id,leaseToken:current.leaseToken,outcome:'error',analysisReason:'Pesquisa indisponível.',researchEvents:[observation]};
 await api.completeJob(db,failure,later(now,3));
 const repeated=await api.completeJob(db,failure,later(now,3));assert.equal(repeated.duplicate,true);
 const retry=await claim(later(now,6));assert.equal(retry.id,current.id);assert.equal(retry.researchAttempt,2);
 const response={...priced(retry,129.9),researchEvents:[
  {...observation,at:later(now,7)}, {...observation,at:later(now,7),store:'mercadolivre.com.br',stage:'price',code:'found'},
  {...observation,at:later(now,7),store:'mercadolivre.com.br',stage:'freight',code:'not_shown'},
  {...observation,at:later(now,7),store:'cocil.com.br'},
  {...observation,at:later(now,7),stage:'search',code:'empty',step:'initial',query:'Assento sanitário Material branco'},
  {...observation,at:later(now,7),stage:'search',code:'found',step:'reformulated',query:'Assento promoção'}]};
 await api.completeJob(db,response,later(now,7));
 assert.deepEqual(await api.completeJob(db,response,later(now,7)),{duplicate:true});
 const finished=(await jobs()).find(x=>x.id===retry.id), events=finished.researchEvents;
 assert.equal((await currentLine()).value,129.9,'preço preservado no sucesso parcial');
 assert.deepEqual(events.filter(e=>e.stage==='execution').map(e=>[e.attempt,e.code]),[[1,'started'],[1,'unavailable'],[2,'started'],[2,'completed']]);
 assert.equal(events.length,new Set(events.map(e=>e.id)).size,'sem duplicidade');
 assert.equal(events.filter(e=>e.stage==='open').length,2);
 assert.ok(events.some(e=>e.stage==='freight'&&e.code==='not_shown'));
 assert.ok(!events.some(e=>e.store==='cocil.com.br'));
 const searches=events.filter(e=>e.stage==='search').map(({step,query,code})=>({step,query,code}));
 assert.deepEqual(searches,[{step:'initial',query:'Assento sanitário Material branco',code:'empty'},{step:'reformulated',query:undefined,code:'found'}],'consulta só com palavras dos critérios');
 const get=()=>route.GET(new Request('https://example.com/api/data'));
 for(const role of ['admin','administrativo','geral','financeiro','solicitante']){
  globalThis.redoTestUser={...adm,role,id:role==='solicitante'?'setor':'adm'};
  const http=await get();assert.equal(http.status,200,await http.clone().text());
  const json=await http.json(), grants=['admin','administrativo'].includes(role);
  assert.equal(!!json.integrations,grants);
  assert.equal(JSON.stringify(json).includes(events[0].id),grants);
  assert.ok(!JSON.stringify(json).includes(secret));
 }
 globalThis.redoTestUser=adm;
 const shoppingCriteria={...criteria,authorizedSites:['amazon.com.br','google-shopping']};
 const startShopping=await post({action:'research_item',id:'redo',version:(await read('redo')).version,itemIndex:0,criteria:shoppingCriteria});
 assert.equal(startShopping.status,200,await startShopping.clone().text());
 assert.equal(await claim(later(now,8)),null,'Shopping exige ponte Hermes');
 const shoppingJob=await api.claimJob(db,{},later(now,8),false,'criteria-v1',undefined,'hermes-item-v1');
 assert.equal(shoppingJob.researchTrace,'shopping-v1');
 const origin='google_shopping';
 const shoppingEvent={...observation,at:later(now,9),origin,stage:'validation',code:'different_volume',url:'https://www.amazon.com.br/dp/fixture'};
 for(const url of ['https://www.amazon.com.br.evil.test/dp/fixture','https://www.amazon.com.br/dp/fixture?secret=TEST','https://www.amazon.com.br/checkout/fixture']){
  await assert.rejects(()=>api.completeJob(db,{...noPrice(shoppingJob),researchEvents:[{...shoppingEvent,url}]},later(now,9)));
 }
 await api.completeJob(db,{...noPrice(shoppingJob),researchEvents:[
  shoppingEvent,{...shoppingEvent,store:'cocil.com.br',url:'https://www.cocil.com.br/dp/fixture'},
  {at:later(now,9),origin,round:'exact',stage:'search',code:'empty'},
  {at:later(now,9),origin,round:'exact',stage:'search',code:'unavailable'},
 ]},later(now,9));
 const shoppingHistory=(await jobs()).find(j=>j.id===shoppingJob.id).researchEvents.filter(e=>e.origin===origin);
 assert.deepEqual(shoppingHistory.map(e=>e.code),['different_volume','empty','unavailable']);
 assert.equal(shoppingHistory[0].url,shoppingEvent.url);
 console.log('PASS: consulta e etapa da busca sanitizadas, falha parcial, tentativas numeradas, idempotência, revisão atrasada, sanitização e GET da API em cinco perfis.');
}finally{await mf.dispose();delete globalThis.redoTestEnv;delete globalThis.redoTestUser}
