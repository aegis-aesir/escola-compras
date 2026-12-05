'use client';
import type {ReactNode} from 'react';
import {AlertTriangle,ArrowRight,Bot,CalendarClock,CircleCheck,ClipboardCheck,ClipboardList,FileText,Hourglass,MessageCircle,PackageCheck,Plus,Scale,Search,Wallet,type LucideIcon} from 'lucide-react';
import {money,type Purchase,type Snapshot} from './model';
import {buildDashboard,type Amount,type DashboardModel} from './purchase-dashboard';
import {allowedViewsForRole,type ProcessView} from './process-navigation';
import {canCreateRequest} from './access';
import {jobLabels} from './integration-model';

const day=(s:string)=>s?s.slice(0,10).split('-').reverse().join('/'):'—';
const monthLabel=(m:string)=>m.slice(5)+'/'+m.slice(0,4);
const amount=(a:Amount)=>a.total===null?'Sem valor':money(a.total);
const amountNote=(a:Amount)=>a.missing?`${a.known} com valor · ${a.missing} sem valor`:a.known===1?'1 solicitação':`${a.known} solicitações`;
const plural=(n:number,one:string,many:string)=>`${n} ${n===1?one:many}`;
const dueText=(days:number)=>days<0?`Venceu há ${plural(-days,'dia','dias')}`:days===0?'Vence hoje':`Vence em ${plural(days,'dia','dias')}`;

type Card={label:string;value:string|number;note:string;icon:LucideIcon;tone:string;view?:ProcessView};
type Props={data:Snapshot;onNavigate:(view:ProcessView)=>void;onOpenRequest:(request:Purchase,trigger?:HTMLElement)=>void;onNewRequest?:()=>void;compact?:boolean;children?:ReactNode};

function cards(model:DashboardModel,role:Snapshot['me']['role']):Card[]{
  const allowed=allowedViewsForRole(role);
  const pick=(...views:ProcessView[])=>views.find(v=>allowed.includes(v));
  const deadlines={label:'Prazos em até 7 dias',value:model.deadlines.length,note:model.deadlines.some(d=>d.days<0)?plural(model.deadlines.filter(d=>d.days<0).length,'vencido','vencidos'):'Nenhum vencido',icon:CalendarClock,tone:model.deadlines.some(d=>d.days<0)?'rejected':'amber'};
  if(role==='financeiro'){
    // Perfil só de acompanhamento: nada de "Precisa da sua ação"; números reais dos pedidos aprovados pela DG.
    const lane=(key:string)=>model.lanes.find(l=>l.key===key)?.count||0;
    return [
      {label:'Em acompanhamento',value:model.live,note:'Aprovadas pela DG, até o recebimento',icon:ClipboardList,tone:'blue',view:'requests'},
      {label:'Em execução',value:lane('execution'),note:'Compras sendo realizadas',icon:PackageCheck,tone:'green',view:'execution'},
      {label:'Recebidas',value:lane('received'),note:'Compras concluídas e recebidas',icon:CircleCheck,tone:'amber',view:'execution'},
      {label:'Necessidade aprovada no mês',value:model.money?amount(model.money.approved):'—',note:'Estimativa · competência '+monthLabel(model.month),icon:Wallet,tone:'violet',view:'budget'},
    ];
  }
  return [
    {label:'Precisa da sua ação',value:model.personal,note:role==='geral'?'Necessidades para decidir':role==='solicitante'?'Complementar ou revisar':'Pedidos com a sua etapa',icon:Hourglass,tone:'violet',view:role==='geral'?pick('general_approval'):pick('requests')},
    {label:'Em andamento',value:model.live,note:role==='solicitante'?'Suas solicitações ativas':'Da solicitação ao recebimento',icon:ClipboardList,tone:'blue',view:pick('all_requests','requests')},
    {label:'Aguardando a Diretoria Geral',value:model.waiting.dg,note:'Decisão da necessidade',icon:CircleCheck,tone:'amber',view:pick('general_approval')},
    deadlines,
  ];
}

function Metric({card,onNavigate}:{card:Card;onNavigate:(v:ProcessView)=>void}){
  const Icon=card.icon;
  const body=<><div className="metric-top"><span>{card.label}</span><span className={'metric-icon '+card.tone}><Icon size={16} aria-hidden="true"/></span></div><strong>{card.value}</strong><small>{card.note}</small></>;
  return card.view?<button type="button" className="metric" onClick={()=>onNavigate(card.view!)}>{body}</button>:<div className="metric">{body}</div>;
}

export default function PurchaseDashboardPanel({data,onNavigate,onOpenRequest,onNewRequest,compact=false,children}:Props){
  const role=data.me.role;
  const model=buildDashboard({requests:data.requests,me:data.me,integrations:data.integrations});
  const allowed=allowedViewsForRole(role);
  const finance=role==='financeiro';
  const metrics=<div className="metrics dash-metrics">{cards(model,role).map(card=><Metric key={card.label} card={card} onNavigate={onNavigate}/>)}</div>;
  if(compact)return metrics;
  const maxLane=Math.max(1,...model.lanes.map(l=>l.count));
  const shortcuts:[ProcessView|'new',string,LucideIcon][]=([['new','Nova solicitação',Plus],['requests','Solicitação',ClipboardList],['analysis','Análise ADM',ClipboardCheck],['estimates','Estimativa',Search],['general_approval','Aprovação Diretoria',CircleCheck],['quotes','Cotação',Scale],['whatsapp','Agente WhatsApp',MessageCircle],['execution','Execução',PackageCheck],['budget','Resumo Mensal',FileText],['all_requests','Todas as solicitações',ClipboardList]] as [ProcessView|'new',string,LucideIcon][])
    .filter(([view])=>view==='new'?!!onNewRequest&&canCreateRequest(role):allowed.includes(view));
  const requestButton=(r:Purchase,main:ReactNode,side:ReactNode)=><button type="button" data-request-row={r.id} onClick={e=>onOpenRequest(r,e.currentTarget)}><span><strong>{r.title}</strong><small>{r.code} · {r.department} · {main}</small></span><span className="dash-side">{side}</span><ArrowRight size={16} aria-hidden="true"/></button>;
  return <div className="purchase-dashboard">
    {metrics}
    <div className="dash-grid">
      <section className="panel" aria-labelledby="dash-lanes"><div className="panel-heading"><h2 id="dash-lanes">Solicitações por etapa</h2><small className="muted">{plural(model.total,'ativa','ativas')}</small></div>
        <ul className="dash-bars">{model.lanes.map(lane=>{const bar=<><span className="dash-bar-label">{lane.label}</span><span className="dash-bar-track" aria-hidden="true"><span className="dash-bar-fill" style={{width:`${lane.count?Math.max(4,lane.count/maxLane*100):0}%`}}/></span><b>{lane.count}</b></>;
          return <li key={lane.key}>{lane.view&&lane.count?<button type="button" className="dash-bar" title={`${lane.label}: ${lane.count}`} onClick={()=>onNavigate(lane.view!)}>{bar}</button>:<div className="dash-bar" title={`${lane.label}: ${lane.count}`}>{bar}</div>}</li>})}</ul>
      </section>
      <section className="panel" aria-labelledby="dash-owner"><div className="panel-heading"><h2 id="dash-owner">Com quem está</h2><small className="muted">Pedidos em andamento</small></div>
        <dl className="dash-owners">{([['Diretoria Administrativa',model.waiting.adm,'Conferir, estimar, cotar e executar'],['Diretoria Geral',model.waiting.dg,'Decidir a necessidade'],['Setores',model.waiting.sector,'Complementar ou revisar adiados'],['Pesquisa automática',model.waiting.automatic,'Estimativa em andamento']] as const).filter(([label])=>!finance||label!=='Pesquisa automática').map(([label,count,note])=><div key={label}><dt>{label}<small>{note}</small></dt><dd>{count}</dd></div>)}</dl>
      </section>
      <section className="panel" aria-labelledby="dash-stalled"><div className="panel-heading"><h2 id="dash-stalled">Paradas há mais tempo</h2><small className="muted">Sem atualização</small></div>
        {model.stalled.length?<ul className="dash-list">{model.stalled.map(({request,work,days})=><li key={request.id}>{requestButton(request,work.action,<b className={days>=7?'danger':undefined}>{days===0?'Hoje':plural(days,'dia','dias')}</b>)}</li>)}</ul>:<p className="padded muted">Nenhuma solicitação em andamento.</p>}
      </section>
      <section className="panel" aria-labelledby="dash-deadlines"><div className="panel-heading"><h2 id="dash-deadlines">Prazos vencendo</h2><small className="muted">Vencidos e próximos 7 dias</small></div>
        {model.deadlines.length?<ul className="dash-list">{model.deadlines.slice(0,6).map(d=><li key={d.request.id+d.label}>{requestButton(d.request,`${d.label} · ${day(d.date)}`,<b className={d.days<0?'danger':undefined}>{d.days<0&&<AlertTriangle size={14} aria-hidden="true"/>}{dueText(d.days)}</b>)}</li>)}</ul>:<p className="padded muted">Nenhum prazo vencido ou para os próximos 7 dias.</p>}
        {model.deadlines.length>6&&<p className="padded muted">Mais {model.deadlines.length-6} na lista de solicitações.</p>}
      </section>
      {model.money&&<section className="panel" aria-labelledby="dash-money"><div className="panel-heading"><h2 id="dash-money">Valores do mês · {monthLabel(model.month)}</h2>{allowed.includes('budget')&&<button type="button" className="text-button" onClick={()=>onNavigate('budget')}>Resumo Mensal</button>}</div>
        <dl className="dash-money">
          <div><dt>Estimado</dt><dd>{amount(model.money.estimated)}</dd><small>{amountNote(model.money.estimated)}</small></div>
          <div><dt>Necessidade aprovada pela DG</dt><dd>{amount(model.money.approved)}</dd><small>Estimativa · {amountNote(model.money.approved)}</small></div>
          <div><dt>Realizado</dt><dd>{amount(model.money.realized)}</dd><small>{amountNote(model.money.realized)}</small></div>
        </dl>
        <p className="padded muted dash-foot">{plural(model.money.count,'solicitação','solicitações')} na competência de {monthLabel(model.month)} (horário de Manaus). A DG aprova a necessidade, não o valor.</p>
      </section>}
      {model.integrations&&<section className="panel" aria-labelledby="dash-auto"><div className="panel-heading"><h2 id="dash-auto">Pesquisas e cotações automáticas</h2><small className="muted"><Bot size={14} aria-hidden="true"/> {model.integrations.lastSeenAt?'Ponte vista em '+new Date(model.integrations.lastSeenAt).toLocaleString('pt-BR',{timeZone:'America/Manaus',dateStyle:'short',timeStyle:'short'}):model.integrations.bridgeConfigured?'Ponte sem contato registrado':'Ponte não configurada'}</small></div>
        <div className="dash-jobs-scroll"><table className="dash-jobs"><thead><tr><th scope="col">Tarefa</th><th scope="col">Em andamento</th><th scope="col">Conferir</th><th scope="col">Com falha</th></tr></thead><tbody>{model.integrations.groups.map(g=><tr key={g.key}><th scope="row">{g.label}{g.blocked>0&&<small>{g.blocked} com envio desativado</small>}</th><td>{g.active}</td><td>{g.review}</td><td className={g.failed?'danger':undefined}>{g.failed}</td></tr>)}</tbody></table></div>
        {model.integrations.failures.length>0&&<ul className="dash-list">{model.integrations.failures.map(({job,request})=><li key={job.id}>{request?requestButton(request,jobLabels[job.state],<small>{day(job.updatedAt)}</small>):<div className="padded muted">{jobLabels[job.state]} · pedido indisponível</div>}</li>)}</ul>}
        <p className="padded muted dash-foot">Envio de mensagens: {model.integrations.sendingEnabled?'liberado no servidor':'desativado no servidor'}.{allowed.includes('whatsapp')&&<> <button type="button" className="text-button" onClick={()=>onNavigate('whatsapp')}>Abrir Agente WhatsApp</button></>}</p>
      </section>}
      {shortcuts.length>0&&<section className="panel" aria-labelledby="dash-shortcuts"><div className="panel-heading"><h2 id="dash-shortcuts">Atalhos</h2></div>
        <div className="dash-shortcuts">{shortcuts.map(([view,label,Icon])=><button key={view} type="button" className={view==='new'?'button primary':'button secondary'} onClick={()=>view==='new'?onNewRequest?.():onNavigate(view)}><Icon size={16} aria-hidden="true"/>{label}</button>)}</div>
      </section>}
    </div>
    {children}
    {!finance&&!!data.activity.length&&<details className="budget-details"><summary>Atividade recente</summary>{data.activity.slice(0,6).map(a=><p key={a.id}>{a.action}<small> · {a.actor} · {day(a.at)}</small></p>)}</details>}
  </div>;
}
