import type {Member,Purchase} from './model';
import type {IntegrationJob,IntegrationSnapshot} from './integration-model';
import {allowedViewsForRole,requestMatchesView,type ProcessView} from './process-navigation';
import {needsMyAction,requestWork,type RequestWork} from './request-work';
import {managementNumber,requestsForMonth,validNeed} from './budget-month';

// Dashboard de Compras: somente cálculos sobre os dados que o perfil já recebe da API.
// A função repete os recortes de acesso (Setor só os seus, Financeiro só com aprovação da DG,
// integrações só para Master/ADM) como segunda proteção; nada aqui busca dados novos.
type Me=Pick<Member,'id'|'role'>;
export type LaneKey='sector'|'analysis'|'estimates'|'general_approval'|'quotes'|'execution'|'received'|'rejected';
export type Lane={key:LaneKey;label:string;count:number;view?:ProcessView};
export type Amount={total:number|null;known:number;missing:number};
export type DeadlineEntry={request:Purchase;date:string;days:number;label:string};
export type StalledEntry={request:Purchase;days:number;work:RequestWork};
export type JobGroupKey='estimates'|'suppliers'|'quotes';
export type JobGroup={key:JobGroupKey;label:string;active:number;review:number;failed:number;blocked:number};
export type DashboardModel={
  month:string;today:string;
  total:number;live:number;personal:number;
  waiting:{adm:number;dg:number;sector:number;automatic:number};
  lanes:Lane[];
  stalled:StalledEntry[];
  deadlines:DeadlineEntry[];
  money?:{estimated:Amount;approved:Amount;realized:Amount;count:number};
  integrations?:{groups:JobGroup[];failures:{job:IntegrationJob;request?:Purchase}[];lastSeenAt?:string;bridgeConfigured:boolean;sendingEnabled:boolean};
};

const laneLabels:Record<LaneKey,string>={sector:'Com o setor (pendências e adiadas)',analysis:'Análise ADM',estimates:'Estimativa',general_approval:'Decisão da DG',quotes:'Cotação',execution:'Execução',received:'Recebidas',rejected:'Não aprovadas'};
const lanePreferred:Record<LaneKey,ProcessView>={sector:'requests',analysis:'analysis',estimates:'estimates',general_approval:'general_approval',quotes:'quotes',execution:'execution',received:'execution',rejected:'requests'};
const jobGroupLabels:Record<JobGroupKey,string>={estimates:'Pesquisas de estimativa',suppliers:'Busca de fornecedores',quotes:'Cotações pelo WhatsApp'};

export const manausDay=(at:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Manaus'}).format(at);
const dayNumber=(iso:string)=>Math.floor(Date.parse(iso.slice(0,10)+'T00:00:00Z')/86400000);

export function scopeForRole(requests:Purchase[],me:Me):Purchase[]{
  if(me.role==='solicitante')return requests.filter(r=>r.authorId===me.id);
  if(me.role==='financeiro')return requests.filter(r=>!!r.generalApproval);
  return requests;
}

export function laneOf(r:Purchase):LaneKey|undefined{
  if(r.archived)return undefined;
  if(r.status==='rejected')return 'rejected';
  if(r.status==='received')return 'received';
  // As filas usam a mesma regra das abas (perfil administrativo vê todas as etapas).
  for(const key of ['analysis','estimates','general_approval','quotes','execution'] as const)if(requestMatchesView(r,key,'administrativo'))return key;
  if(requestMatchesView(r,'requests','administrativo'))return 'sector';
  return undefined;
}

export function laneView(key:LaneKey,role:Member['role']):ProcessView|undefined{
  const allowed=allowedViewsForRole(role);
  return [lanePreferred[key],'all_requests','requests'].find(v=>allowed.includes(v as ProcessView)) as ProcessView|undefined;
}

function sum(values:(number|null|undefined)[]):Amount{
  const known=values.filter((v):v is number=>typeof v==='number'&&Number.isFinite(v));
  return {total:known.length?Math.round(known.reduce((a,v)=>a+Math.round(v*100),0))/100:null,known:known.length,missing:values.length-known.length};
}

function jobGroup(job:IntegrationJob):JobGroupKey{return job.type==='estimate_search'?'estimates':job.type==='whatsapp_quote'?'quotes':'suppliers';}

export function buildDashboard(input:{requests:Purchase[];me:Me;integrations?:IntegrationSnapshot;now?:Date;horizonDays?:number}):DashboardModel{
  const now=input.now||new Date(),today=manausDay(now),month=today.slice(0,7),horizon=input.horizonDays??7;
  const scoped=scopeForRole(input.requests,input.me);
  const active=scoped.filter(r=>!r.archived);
  const live=active.filter(r=>requestWork(r).owner!=='closed');
  const waiting={adm:0,dg:0,sector:0,automatic:0};
  for(const r of live){const owner=requestWork(r).owner;if(owner!=='closed')waiting[owner==='adm'?'adm':owner==='dg'?'dg':owner]++;}
  const counts=new Map<LaneKey,number>();
  for(const r of active){const lane=laneOf(r);if(lane)counts.set(lane,(counts.get(lane)||0)+1);}
  // Financeiro só recebe pedidos com aprovação da DG: as etapas anteriores ficam fora das barras.
  const financeLanes:LaneKey[]=['quotes','execution','received'];
  const lanes=(Object.keys(laneLabels) as LaneKey[]).map(key=>({key,label:laneLabels[key],count:counts.get(key)||0,view:laneView(key,input.me.role)}))
    .filter(lane=>input.me.role!=='financeiro'||financeLanes.includes(lane.key)||lane.count>0);
  const stalled=[...live].sort((a,b)=>a.updatedAt.localeCompare(b.updatedAt)||a.id.localeCompare(b.id)).slice(0,5)
    .map(request=>({request,work:requestWork(request),days:Math.max(0,dayNumber(today)-dayNumber(manausDay(new Date(request.updatedAt))))}));
  const deadlines:DeadlineEntry[]=[];
  for(const request of live){
    const work=requestWork(request);
    const candidates:[string|undefined,string][]=[[work.deadline,work.action],[request.neededBy||undefined,'Data necessária']];
    for(const [date,label] of candidates){
      if(!date||!/^\d{4}-\d{2}-\d{2}/.test(date))continue;
      const day=date.length>10?manausDay(new Date(date)):date;
      const days=dayNumber(day)-dayNumber(today);
      if(days<=horizon)deadlines.push({request,date:day,days,label});
    }
  }
  deadlines.sort((a,b)=>a.date.localeCompare(b.date)||a.request.code.localeCompare(b.request.code));
  const model:DashboardModel={month,today,total:active.length,live:live.length,personal:live.filter(r=>needsMyAction(r,input.me)).length,waiting,lanes,stalled,deadlines};
  // O Setor não recebe estimativas internas; os valores ficam com os perfis que já os consultam.
  if(input.me.role!=='solicitante'){
    const rs=requestsForMonth(scoped,month);
    model.money={count:rs.length,estimated:sum(rs.map(r=>r.estimate?.total)),approved:sum(rs.filter(validNeed).map(r=>r.estimate?.total)),realized:sum(rs.map(r=>managementNumber(r,'realizedAmount')))};
  }
  if((input.me.role==='admin'||input.me.role==='administrativo')&&input.integrations){
    const jobs=input.integrations.jobs.filter(j=>!j.removed);
    const groups=(Object.keys(jobGroupLabels) as JobGroupKey[]).map(key=>{const own=jobs.filter(j=>jobGroup(j)===key);return {key,label:jobGroupLabels[key],active:own.filter(j=>j.state==='queued'||j.state==='running').length,review:own.filter(j=>j.state==='review').length,failed:own.filter(j=>j.state==='failed'||j.state==='uncertain').length,blocked:own.filter(j=>j.state==='blocked').length};});
    const byId=new Map(input.requests.map(r=>[r.id,r]));
    const failures=jobs.filter(j=>j.state==='failed'||j.state==='uncertain').sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,5).map(job=>({job,request:byId.get(job.requestId)}));
    model.integrations={groups,failures,lastSeenAt:input.integrations.lastSeenAt,bridgeConfigured:input.integrations.bridgeConfigured,sendingEnabled:input.integrations.sendingEnabled};
  }
  return model;
}
