import assert from 'node:assert/strict';
import {build} from 'esbuild';

// Dashboard de Compras e aba Solicitação unificada (antiga Mesa de compras): somente dados fictícios.
await build({entryPoints:['app/purchase-dashboard.ts','app/request-desk.ts','app/process-navigation.ts'],outdir:'outputs/purchase-dashboard',bundle:true,platform:'node',format:'esm',outExtension:{'.js':'.mjs'}});
const stamp='?test='+Date.now();
const dash=await import('../outputs/purchase-dashboard/purchase-dashboard.mjs'+stamp);
const desk=await import('../outputs/purchase-dashboard/request-desk.mjs'+stamp);
const nav=await import('../outputs/purchase-dashboard/process-navigation.mjs'+stamp);

const approval={actor:'Diretora Geral TESTE',at:'2026-11-10T12:00:00.000Z',reason:'Necessidade aprovada'};
let n=0;
const req=(status,extra={})=>{n++;return {id:'R'+n,code:'TESTE-'+String(n).padStart(3,'0'),title:'Pedido fictício '+n,department:'Pedagógico',authorId:'setor-a',authorName:'Setor A',priority:'Normal',neededBy:'',reason:'Teste local',items:[{name:'Caneta',quantity:2,unit:'un.',spec:''}],quotes:[],status,createdAt:'2026-11-01T12:00:00.000Z',updatedAt:'2026-11-20T12:00:00.000Z',version:1,form:{kind:'monthly',fields:{referenceMonth:'2026-11'},references:[],accepted:true},...extra};};

const requests=[
  req('pending'),                                                                 // R1 ADM
  req('admin_review',{estimateExecuted:true,estimate:{total:100,method:'automatic'}}), // R2 estimativa executada
  req('estimating',{updatedAt:'2026-11-05T12:00:00.000Z'}),                       // R3 automático, parado há mais tempo
  req('general_review',{estimate:{total:250.5}}),                                 // R4 DG
  req('correction',{authorId:'setor-b',returnForCorrection:{due:'2026-11-29'}}), // R5 setor, vencido
  req('deferred',{deferred:{due:'2026-12-20'}}),                                  // R6 setor, fora do horizonte
  req('quoting',{generalApproval:approval,estimate:{total:300},localDeadline:'2026-12-01T15:00:00.000Z'}), // R7
  req('execution',{generalApproval:approval,estimate:{total:50},management:{referenceMonth:'2026-11',realizedAmount:48}}), // R8
  req('received',{generalApproval:approval,estimate:{total:20},management:{referenceMonth:'2026-11',realizedAmount:19.9}}), // R9
  req('rejected',{estimate:{total:999}}),                                          // R10
  req('general_review',{archived:{at:'2026-11-21',actor:'Master',reason:'Teste'}}), // R11 arquivado
  req('pending',{authorId:'setor-b',neededBy:'2026-12-03',form:{kind:'monthly',fields:{referenceMonth:'2026-12'},references:[],accepted:true}}), // R12 outro mês
];
// 30/11/2026 23:30 em Manaus = 01/12/2026 03:30 UTC: a competência continua sendo novembro.
const now=new Date('2026-12-01T03:30:00.000Z');
const integrations={provider:'OpenClaw',accountId:'operacional',schoolPhone:'+550000000000',bridgeConfigured:true,sendingEnabled:false,lastSeenAt:'2026-11-30T20:00:00.000Z',inbox:[],jobs:[
  {id:'J1',requestId:'R3',type:'estimate_search',state:'running',updatedAt:'2026-11-30T10:00:00.000Z'},
  {id:'J2',requestId:'R2',type:'estimate_search',state:'failed',updatedAt:'2026-11-30T11:00:00.000Z'},
  {id:'J3',requestId:'R7',type:'whatsapp_quote',state:'blocked',updatedAt:'2026-11-30T09:00:00.000Z'},
  {id:'J4',requestId:'R7',type:'whatsapp_quote',state:'uncertain',updatedAt:'2026-11-30T12:00:00.000Z'},
  {id:'J5',requestId:'R7',type:'local_supplier_search',state:'review',updatedAt:'2026-11-29T12:00:00.000Z'},
  {id:'J6',requestId:'R7',type:'whatsapp_quote',state:'failed',updatedAt:'2026-11-30T12:00:00.000Z',removed:{at:'x',by:'Master',reason:'Lixeira'}},
]};
const me=role=>({id:role==='solicitante'?'setor-a':'u-'+role,role});

// Master: visão completa.
const admin=dash.buildDashboard({requests,me:me('admin'),integrations,now});
assert.equal(admin.month,'2026-11','competência calculada em America/Manaus');
assert.equal(admin.today,'2026-11-30');
assert.equal(admin.total,11,'arquivadas ficam fora das contagens ativas');
assert.equal(admin.live,9,'recebidas, rejeitadas e arquivadas não estão em andamento');
assert.deepEqual(admin.waiting,{adm:5,dg:1,sector:2,automatic:1});
assert.equal(admin.personal,6,'Master age nas etapas da ADM e da DG');
const lanes=Object.fromEntries(admin.lanes.map(l=>[l.key,l.count]));
assert.deepEqual(lanes,{sector:2,analysis:2,estimates:2,general_approval:1,quotes:1,execution:1,received:1,rejected:1});
assert.deepEqual(Object.fromEntries(admin.lanes.map(l=>[l.key,l.view])),{sector:'requests',analysis:'analysis',estimates:'estimates',general_approval:'general_approval',quotes:'quotes',execution:'execution',received:'execution',rejected:'requests'});
assert.equal(admin.stalled[0].request.id,'R3','parada há mais tempo aparece primeiro');
assert.equal(admin.stalled[0].days,25);
assert.ok(admin.stalled.length<=5);
assert.deepEqual(admin.deadlines.map(d=>[d.request.id,d.date,d.days]),[['R5','2026-11-29',-1],['R7','2026-12-01',1],['R12','2026-12-03',3]],'vencidos e próximos 7 dias, sem o adiado de 20/12');
assert.deepEqual(admin.money.estimated,{total:1719.5,known:6,missing:5},'estimado soma as estimativas do mês, inclusive arquivadas, como o Resumo Mensal');
assert.deepEqual(admin.money.approved,{total:370,known:3,missing:0},'aprovado considera apenas necessidade aprovada pela DG');
assert.deepEqual(admin.money.realized,{total:67.9,known:2,missing:9});
const groups=Object.fromEntries(admin.integrations.groups.map(g=>[g.key,g]));
assert.deepEqual([groups.estimates.active,groups.estimates.failed],[1,1]);
assert.deepEqual([groups.quotes.failed,groups.quotes.blocked],[1,1],'tarefa na Lixeira não conta');
assert.equal(groups.suppliers.review,1);
assert.deepEqual(admin.integrations.failures.map(f=>f.job.id),['J4','J2']);
assert.equal(admin.integrations.sendingEnabled,false);

// Diretoria Administrativa recebe as integrações; a DG não, mesmo se vierem por engano.
assert.ok(dash.buildDashboard({requests,me:me('administrativo'),integrations,now}).integrations);
const geral=dash.buildDashboard({requests,me:me('geral'),integrations,now});
assert.equal(geral.integrations,undefined,'integrações só para Master/ADM');
assert.equal(geral.personal,1,'DG age somente na decisão da necessidade');
assert.deepEqual(Object.fromEntries(geral.lanes.map(l=>[l.key,l.view])),{sector:'all_requests',analysis:'all_requests',estimates:'all_requests',general_approval:'general_approval',quotes:'all_requests',execution:'all_requests',received:'all_requests',rejected:'all_requests'},'atalhos da DG levam só a telas que ela já tem');

// Financeiro: somente pedidos com aprovação da DG, sem integrações, sem ações.
const fin=dash.buildDashboard({requests,me:me('financeiro'),integrations,now});
assert.equal(fin.total,3);
assert.equal(fin.personal,0);
assert.equal(fin.integrations,undefined);
assert.deepEqual(fin.money.estimated,{total:370,known:3,missing:0});
for(const lane of fin.lanes)assert.ok([undefined,'requests','execution'].includes(lane.view),'Financeiro só navega para suas abas');
assert.ok(fin.stalled.every(s=>s.request.generalApproval)&&fin.deadlines.every(d=>d.request.generalApproval));
// Financeiro tem Dashboard (05/12/2026): as barras mostram só etapas posteriores à aprovação da DG.
for(const lane of fin.lanes)assert.ok(['quotes','execution','received'].includes(lane.key)||lane.count>0,'sem etapas anteriores à DG vazias');
assert.ok(!fin.lanes.some(l=>['analysis','estimates','general_approval'].includes(l.key)),'nenhum pedido sem aprovação aparece nas etapas anteriores');
assert.equal(fin.lanes.reduce((a,l)=>a+l.count,0),fin.total,'as barras contam somente os pedidos aprovados recebidos pelo perfil');
assert.ok(nav.allowedViewsForRole('financeiro').includes('overview')&&nav.primaryNavigationForRole('financeiro')[0].id==='overview','Dashboard é o primeiro item do Financeiro');
for(const view of ['whatsapp','quotes','suppliers','settings','analysis','estimates','general_approval','all_requests'])assert.ok(!nav.allowedViewsForRole('financeiro').includes(view),'Financeiro sem tela operacional '+view);

// Setor: só os próprios pedidos e nenhum valor.
const setor=dash.buildDashboard({requests,me:me('solicitante'),integrations,now});
assert.ok([...setor.stalled.map(s=>s.request),...setor.deadlines.map(d=>d.request)].every(r=>r.authorId==='setor-a'));
assert.equal(setor.total,9,'setor-a tem 9 pedidos ativos não arquivados');
assert.equal(setor.money,undefined,'Setor não vê valores');
assert.equal(setor.integrations,undefined);
assert.equal(setor.personal,1,'só o adiado do próprio setor pede ação');
assert.ok(setor.lanes.every(l=>l.view===undefined||l.view==='requests'));
console.log('PASS: Dashboard calcula etapas, responsáveis, prazos, valores e automação respeitando cada perfil.');

// Aba Solicitação unificada (Master/ADM).
assert.ok(desk.usesUnifiedDesk('admin')&&desk.usesUnifiedDesk('administrativo'));
for(const role of ['geral','solicitante','financeiro'])assert.ok(!desk.usesUnifiedDesk(role));
for(const role of ['admin','administrativo']){
  const lists=desk.deskLists(requests,me(role));
  const ids=list=>list.map(r=>r.id).sort();
  const oldRequestsTab=requests.filter(r=>nav.requestMatchesView(r,'requests',role)).map(r=>r.id).sort();
  assert.deepEqual(ids(lists.exceptions),oldRequestsTab,'lista anterior da aba Solicitação preservada no filtro');
  const oldMesa=requests.filter(r=>!r.archived&&!['received','rejected'].includes(r.status)).map(r=>r.id).sort();
  assert.deepEqual(ids([...lists.personal,...lists.following]),oldMesa,'listas da antiga Mesa preservadas');
  for(const id of [...oldRequestsTab,...oldMesa])assert.ok(lists.all.some(r=>r.id===id),`${id} não some da aba unificada`);
  assert.ok(!lists.all.some(r=>r.archived),'arquivadas continuam na área própria');
  assert.deepEqual(ids(lists.notApproved),['R10']);
  assert.deepEqual(ids(desk.deskRows(requests,me(role),'mine')),ids(lists.personal));
  assert.deepEqual(ids(desk.deskRows(requests,me(role),'exceptions')),oldRequestsTab);
}
assert.equal(nav.primaryParentView('all_requests','admin'),'requests','Ver todas fica sob Solicitação para Master/ADM');
assert.equal(nav.primaryParentView('all_requests','geral'),'overview','DG continua abrindo Todas as solicitações pelo Dashboard');
assert.equal(nav.primaryParentView('all_requests'),'overview');
console.log('PASS: aba Solicitação reúne a antiga Mesa sem perder pedidos nem alterar perfis.');
