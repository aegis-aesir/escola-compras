import assert from 'node:assert/strict';
import {build} from 'esbuild';

await build({
  entryPoints:['app/process-navigation.ts'],
  outfile:'outputs/process-navigation-test.mjs',
  bundle:true,
  platform:'node',
  format:'esm',
});

const navigation=await import('../outputs/process-navigation-test.mjs?test='+Date.now());

const administrativeSteps=[
  ['overview','Dashboard'],
  ['requests','Solicitação'],
  ['analysis','Análise ADM'],
  ['estimates','Estimativa'],
  ['general_approval','Aprovação Diretoria'],
  ['quotes','Cotação'],
  ['execution','Execução'],
  ['budget','Resumo Mensal'],
];

assert.deepEqual(navigation.primaryNavigationForRole('admin').map(({id,label})=>[id,label]),administrativeSteps);
assert.deepEqual(navigation.primaryNavigationForRole('administrativo').map(({id,label})=>[id,label]),administrativeSteps);
assert.deepEqual(navigation.primaryNavigationForRole('solicitante').map(({id,label})=>[id,label]),[['requests','Minhas solicitações']]);
assert.deepEqual(navigation.primaryNavigationForRole('geral').map(({id,label})=>[id,label]),[
  ['overview','Dashboard'],['general_approval','Aprovação Diretoria'],['budget','Resumo Mensal'],
]);
assert.deepEqual(navigation.primaryNavigationForRole('financeiro').map(({id,label})=>[id,label]),[
  ['overview','Dashboard'],['requests','Solicitação'],['execution','Execução'],['budget','Resumo Mensal'],
]);

const adminAllowed=navigation.allowedViewsForRole('admin');
for(const auxiliary of ['suppliers','whatsapp','archives','drafts','settings'])assert.ok(adminAllowed.includes(auxiliary),`Master mantém acesso auxiliar a ${auxiliary}`);
assert.ok(!navigation.primaryNavigationForRole('admin').some(({id})=>['suppliers','whatsapp','archives','drafts','settings'].includes(id)),'funções auxiliares não são etapas principais');
assert.deepEqual(navigation.allowedViewsForRole('financeiro'),['overview','budget','requests','execution'],'Financeiro recebe o Dashboard de acompanhamento (decisão de 05/12/2026), sem telas operacionais');
for(const view of ['analysis','estimates','general_approval','quotes','suppliers','whatsapp','settings','archives','drafts','all_requests'])assert.ok(!navigation.allowedViewsForRole('financeiro').includes(view),`Financeiro não recebe ${view}`);
assert.deepEqual(navigation.allowedViewsForRole('geral'),['overview','general_approval','budget','all_requests'],'a Diretoria Geral acompanha o processo sem receber telas operacionais');

const administrativeStatusView={
  correction:'requests',
  deferred:'requests',
  rejected:'requests',
  pending:'analysis',
  estimating:'estimates',
  admin_review:'analysis',
  general_review:'general_approval',
  quoting:'quotes',
  national:'quotes',
  execution:'execution',
  approved:'execution',
  ordered:'execution',
  received:'execution',
};
const queueViews=['requests','analysis','estimates','general_approval','quotes','execution'];
for(const [status,expectedView] of Object.entries(administrativeStatusView)){
  const request={status,archived:null};
  const matches=queueViews.filter(view=>navigation.requestMatchesView(request,view,'administrativo'));
  assert.deepEqual(matches,[expectedView],`${status} deve aparecer exclusivamente em ${expectedView}`);
  assert.equal(navigation.requestMatchesView(request,'requests','solicitante'),true,`Setor continua acompanhando ${status}`);
}

const completed={status:'admin_review',estimateExecuted:true};
for(const [request,expected] of [[completed,'estimates'],[{...completed,pendingClarification:true},'requests'],[{...completed,quantityReviewNeeded:true},'analysis'],[{...completed,status:'general_review'},'general_approval']]){
  assert.deepEqual(queueViews.filter(view=>navigation.requestMatchesView(request,view,'administrativo')),[expected]);
}
for(const status of ['pending','admin_review']){
  const request={status,pendingClarification:true};
  assert.equal(navigation.requestMatchesView(request,'analysis','administrativo'),false);
  assert.equal(navigation.requestMatchesView(request,'requests','administrativo'),true);
  assert.equal(navigation.requestMatchesView({...request,pendingClarification:false},'analysis','administrativo'),true);
}
assert.equal(navigation.requestMatchesView({status:'general_review',archived:null},'general_approval','geral'),true);
assert.equal(navigation.requestMatchesView({status:'admin_review',archived:null},'general_approval','geral'),false);
assert.equal(navigation.requestMatchesView({status:'admin_review',archived:null,generalReturn:{reason:'Apurar quantidade',actor:'Diretora Geral',at:'2026-11-12T12:00:00.000Z'}},'analysis','administrativo'),true,'pedido devolvido pela Diretoria Geral volta à etapa da Diretoria Administrativa');
assert.equal(navigation.requestMatchesView({status:'admin_review',archived:null,generalReturn:{reason:'Apurar quantidade',actor:'Diretora Geral',at:'2026-11-12T12:00:00.000Z'}},'general_approval','geral'),false,'pedido devolvido sai da fila da Diretoria Geral');
assert.equal(navigation.requestMatchesView({status:'deferred',archived:null,deferred:{reason:'Próximo mês',actor:'Diretora Geral',at:'2026-11-12T12:00:00.000Z',draftId:'00000000-0000-4000-8000-000000000001',availableMonth:'2026-12'}},'requests','solicitante'),true,'setor continua acompanhando o original adiado');
assert.equal(navigation.requestMatchesView({status:'pending',archived:null},'requests','financeiro'),false,'Financeiro não acompanha solicitação antes da aprovação da Diretora Geral');
assert.equal(navigation.requestMatchesView({status:'quoting',archived:null},'requests','financeiro'),false,'Financeiro não classifica pedido sem o registro da aprovação da Diretora Geral');
assert.equal(navigation.requestMatchesView({status:'quoting',archived:null,generalApproval:{actor:'Diretora Geral TESTE',at:'2026-11-12T12:00:00.000Z',reason:'Necessidade aprovada'}},'requests','financeiro'),true,'Financeiro acompanha o pedido aprovado antes da execução em Solicitação');
assert.equal(navigation.requestMatchesView({status:'execution',archived:null},'requests','financeiro'),false,'Financeiro não mantém o pedido na fila anterior após iniciar a execução');
assert.equal(navigation.requestMatchesView({status:'execution',archived:null,generalApproval:{actor:'Diretora Geral TESTE',at:'2026-11-12T12:00:00.000Z',reason:'Necessidade aprovada'}},'execution','financeiro'),true,'Financeiro acompanha a compra aprovada na etapa Execução');
assert.equal(navigation.requestMatchesView({status:'execution',archived:{at:'2026-11-12'}},'execution','admin'),false,'arquivadas não permanecem nas filas ativas');
assert.equal(navigation.requestMatchesView({status:'execution',archived:{at:'2026-11-12'}},'archives','admin'),true,'arquivadas ficam na consulta auxiliar');

assert.deepEqual(navigation.contextualActionsForView('requests','admin'),[{view:'drafts',label:'Rascunhos e arquivadas'}],'Master abre a área unificada dentro de Solicitação');
assert.deepEqual(navigation.contextualActionsForView('requests','administrativo'),[],'Diretoria Administrativa não recebe o controle exclusivo de arquivamento');
assert.deepEqual(navigation.contextualActionsForView('quotes','admin'),[
  {view:'suppliers',label:'Agenda de contatos'},
  {view:'whatsapp',label:'Agente WhatsApp'},
]);
assert.deepEqual(navigation.contextualActionsForView('quotes','administrativo'),[
  {view:'suppliers',label:'Agenda de contatos'},
  {view:'whatsapp',label:'Agente WhatsApp'},
]);
assert.deepEqual(navigation.contextualActionsForView('requests','solicitante'),[],'Setor mantém a tela simples');

console.log('PASS: menu por perfil e filas exclusivas seguem as etapas do processo orçamentário.');

const dgIds=Array.from({length:6},(_,i)=>'DG-'+(i+1));
const samples=[...dgIds.map(id=>({id,status:'general_review'})),{id:'ADM-1',status:'admin_review'},
  {id:'ARQ-1',status:'general_review',archived:{at:'2026-12-04'}}];
const ids=(view,role)=>samples.filter(r=>navigation.requestMatchesView(r,view,role)).map(r=>r.id);
for(const role of ['admin','administrativo','geral']){
  assert.deepEqual(ids('general_approval',role),dgIds);
  assert.deepEqual(ids('all_requests',role),[...dgIds,'ADM-1',...(role==='admin'?['ARQ-1']:[])]);
}
for(const role of ['solicitante','financeiro']){
  for(const view of ['all_requests','general_approval']){
    assert.ok(!navigation.allowedViewsForRole(role).includes(view));
    assert.deepEqual(ids(view,role),[]);
  }
}
