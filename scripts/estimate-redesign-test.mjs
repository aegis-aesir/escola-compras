import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createElement as h} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {simplifiedBudgetFixture} from './budget-fixture.mjs';

await build({entryPoints:['app/workflow.ts','app/workflow-panel.tsx','app/budget-month-panel.tsx'],outdir:'outputs/estimate-redesign',bundle:true,platform:'node',format:'esm',external:['react','react-dom','lucide-react'],outExtension:{'.js':'.mjs'}});
const {transition}=await import('../outputs/estimate-redesign/workflow.mjs');
const {default:Panel}=await import('../outputs/estimate-redesign/workflow-panel.mjs');
const {default:Month}=await import('../outputs/estimate-redesign/budget-month-panel.mjs');
const req={...simplifiedBudgetFixture(),id:'local-test',code:'CE-TESTE',status:'admin_review',createdAt:'2026-12-01T10:00:00Z',version:1,quotes:[]};
const now=req.createdAt;
const source={at:now,sourceUrl:'https://example.invalid/produto',sourceName:'Loja fictícia',researchedOn:'2026-12-01'};
const entry={itemIndex:0,unitPrice:10,lineDiscount:0,freight:0,sourceName:source.sourceName,sourceUrl:source.sourceUrl,researchedOn:source.researchedOn};
const estimate={method:'automatic',references:[],total:30,recordedAt:now,notes:'',lines:[
  {kind:'product',origin:'automatic',value:10,itemIndex:0,...source},
  {kind:'freight',origin:'automatic',freightSource:'store',value:0,itemIndex:0,...source}
]};
const user={name:'ADM de teste',role:'administrativo'};
const settings={minQuotes:3,holidays:[],departments:[]};
for(const entries of [[],[entry]]){
  const after=transition({...req,estimate},{action:'estimate_item',changedValuesOnly:true,entries,orderDiscount:1,markupPercent:10},user,[],settings,now).data;
  assert.equal(after.estimate.total,31.9);
  assert.equal(after.estimateEditHistory.length,0);
  assert.equal(after.estimate.lines.find(l=>l.kind==='product').origin,'automatic');
  assert.equal(after.estimate.lines.find(l=>l.kind==='freight').origin,'automatic');
}
const work=role=>({me:{...user,role},settings,suppliers:[],activity:[],requests:[],integrations:{jobs:[],bridgeConfigured:true}});
const options={busy:false,onSave:async()=>true,onDecision:()=>{}};
function page(request,role,jobs=[]){const data=work(role);data.integrations.jobs=jobs;return renderToStaticMarkup(h(Panel,{...options,request,data}))}
const job={id:'JOB-101',requestId:req.id,type:'estimate_search',state:'review',createdAt:now,updatedAt:now,itemIndex:0,item:req.items[0],researchEvents:[{id:'EV-0',attempt:1,at:now,store:'cocil.com.br',stage:'search',round:'exact',code:'empty',step:'reformulated',query:'glasu semibrilho branco neve'},{id:'EV-1',attempt:1,at:now,store:'amazon.com.br',stage:'open',round:'exact',code:'blocked'}]};
job.researchEvents.push(
 {id:'EV-2',attempt:1,at:now,stage:'search',round:'exact',origin:'google_shopping',code:'unavailable'},
 {id:'EV-3',attempt:1,at:now,stage:'search',round:'exact',origin:'google_shopping',code:'empty'},
 {id:'EV-4',attempt:1,at:now,stage:'validation',round:'exact',origin:'google_shopping',store:'cocil.com.br',code:'different_volume',url:'https://www.cocil.com.br/tintas/fixture'});
const partial={...req,estimate:{...estimate,lines:[estimate.lines[0],{...estimate.lines[1],origin:'pending',value:null}]}};
const html=page(partial,'admin',[job]);
for(const text of ['Total parcial da estimativa','Loja fictícia','01/12/2026','Não informado','Detalhes da pesquisa','amazon.com.br','Acesso bloqueado','Conferir o frete','consulta reformulada','“glasu semibrilho branco neve”','Google Shopping','Consulta indisponível','Consulta concluída sem resultados','Volume diferente','href="https://www.cocil.com.br/tintas/fixture"'])assert.ok(html.includes(text),text);
for(const role of ['geral','financeiro','solicitante']){
 const result=page(partial,role,[job]);
 for(const text of ['JOB-101','EV-1','Acesso bloqueado','glasu semibrilho','Ajustar valores da estimativa','Google Shopping','/tintas/fixture'])assert.ok(!result.includes(text),role+' indevido: '+text);
}
const missing=page({...req,estimate:{...estimate,lines:estimate.lines.map(l=>({...l,origin:'pending',value:null}))}},'admin');
assert.match(missing,/Total parcial da estimativa<\/small><strong>Não informado/);
const noPriceReason='A Cocil não exibiu o preço principal desta oferta na página pública.';
const noPriceRequest={...req,estimate:{...estimate,lines:[{...estimate.lines[0],origin:'pending',value:null,reason:noPriceReason}]}};
assert.ok(page(noPriceRequest,'admin',[job]).includes(noPriceReason));
assert.ok(!page(noPriceRequest,'financeiro',[job]).includes(noPriceReason));
const legacy=page({...req,form:undefined,estimate:{...estimate,lines:undefined,freightKnown:false,freight:0,references:[entry]}},'admin');
assert.ok(legacy.includes('Total parcial da estimativa'));assert.match(legacy,/Frete para [\s\S]*?<dd>Não informado<\/dd>/);assert.ok(legacy.includes('Detalhamento por loja indisponível'));
const month=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Manaus'}).format(new Date()).slice(0,7);
const snapshot={...work('admin'),requests:[{...req,management:{referenceMonth:month}},{...req,id:'second',management:{referenceMonth:month,contractedAmount:0}}]};
const monthly=renderToStaticMarkup(h(Month,{...options,data:snapshot}));assert.match(monthly,/Total parcial · <!-- -->1<!-- --> de <!-- -->2|Total parcial · 1 de 2/);
console.log('PASS: procedência e frete zero preservados, parcial sem preço, cobertura mensal, legado, diagnóstico por permissão e sucesso parcial.');
