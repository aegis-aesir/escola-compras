'use client';
import DeferredRequestForm from './deferred-request-form';
import EstimateSettingsPanel from './estimate-settings-panel';
import {canEditDeferred} from './deferred-request';
import { useEffect, useRef, useState, type ReactNode, type FormEvent } from 'react';
import { ClipboardList, Scale, Store, MessageCircle, Plus, Search, ArrowUpRight, ArrowRight, X, PackageCheck, Clock3, Trash2, Check, RefreshCw, Archive } from 'lucide-react';
import RequestHistory from './request-history';
import RequestArchiveDialog from './request-archive-dialog';
import RequestArchiveDetails from './request-archive-details';
import NotificationCenter from './notification-center';
import type {PurchaseNotice} from '../lib/purchase-notifications';
import WorkflowPanel from './workflow-panel';
import IntegrationPanel from './integration-panel';
import PurchaseDetailFrame from './purchase-detail-frame';
import {estimateCoverage} from './estimate-coverage';
import {needsMyAction,requestWork} from './request-work';
import DashboardShell, {type DashboardView} from './dashboard-shell';
import UsersPanel from './users-panel';
import RequestForm from './budget-request-form';
import DraftRequestForm from './draft-request-form';
import MasterDraftsPanel from './master-drafts-panel';
import MasterReanalysisPanel from './master-reanalysis-panel';
import {Attachments, BudgetRecordPanel} from './budget-record-panel';
import BudgetMonthPanel from './budget-month-panel';
import { OfficialQuoteForm } from './quote-commercial-fields';
import RequestQuotationPanel from './request-quotation-panel';
import QuotationMessageForm from './quotation-message-form';
import ContactAgenda from './contact-agenda';
import { visibleViews, canCreateRequest, roleLabels } from './access';
import { categoryOptions } from './supplier-discovery';
import {contextualActionsForView,requestMatchesView} from './process-navigation';
import {SYSTEM_VERSION} from './system-version';
import PurchaseDashboardPanel from './purchase-dashboard-panel';
import {deskGroupLabels,deskLists,deskRows,usesUnifiedDesk,type DeskGroup} from './request-desk';
import {readEstimate} from './estimate-lines';
import { type Snapshot, type Purchase, type Supplier, type Item, displayStages, money, requestTimingLabel } from './model';
const day=(s:string)=>s?s.slice(0,10).split('-').reverse().join('/'):'—';
const recentFirst=(a:Purchase,b:Purchase)=>b.updatedAt.localeCompare(a.updatedAt)||b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id);
const blankItem=():Item=>({name:'',quantity:1,unit:'un.',spec:'',category:''});
function Modal({title,children,onClose,protectEscape=false}:{title:string;children:ReactNode;onClose:()=>void;protectEscape?:boolean}){const ref=useRef<HTMLDialogElement>(null);useEffect(()=>{ref.current?.showModal()},[]);return <dialog ref={ref} onCancel={e=>{if(protectEscape)e.preventDefault();else onClose()}}><div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Fechar"><X size={20}/></button></div>{children}</dialog>}
function Field({label,children}:{label:string;children:ReactNode}){return <label className="field"><span>{label}</span>{children}</label>}
function displayStatus(request:Purchase){return request.pendingClarification?'correction':request.quantityReviewNeeded?'quantity_review':request.estimateWaived&&request.status==='admin_review'?'estimate_waived':request.estimateExecuted?'estimate_done':request.conferenceComplete?'conference_complete':request.status}
function Badge({request}:{request:Purchase}){const status=displayStatus(request);return <span className={'badge purchase-status '+status}><i/>{displayStages[status]}</span>}
export default function Dashboard(){
 const opener=useRef<{id:string;index:number;scroll:number;trigger?:HTMLElement}|null>(null);
 const [deferredEditing,setDeferredEditing]=useState<Purchase|null>(null);
 const [editing,setEditing]=useState<Purchase|null>(null);
 const [archiveAction,setArchiveAction]=useState<'archive'|'restore'|null>(null);
 const [data,setData]=useState<Snapshot|null>(null),[view,setView]=useState<DashboardView>('overview'),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[search,setSearch]=useState(''),[filter,setFilter]=useState('all'),[modal,setModal]=useState<'request'|'supplier'|null>(null),[selected,setSelected]=useState<string|null>(null),[quoteFor,setQuoteFor]=useState<string|null>(null),[messageFor,setMessageFor]=useState<string|null>(null),[decision,setDecision]=useState<{action:string;quoteId?:string}|null>(null);
 const [queueFilter,setQueueFilter]=useState<DashboardView|'all'>('all');
 const [deskGroup,setDeskGroup]=useState<DeskGroup>('all');
 const [estimateNotice,setEstimateNotice]=useState<string|null>(null);
 async function openNotice(item:PurchaseNotice){
  if(item.kind==='recurring'){setEditing(null);setSelected(null);setModal('request');return}
  const latest=await loadDashboard();
  if(!latest?.requests.some(request=>request.id===item.requestId))throw new Error('Pedido indisponível.');
  setEstimateNotice(item.kind==='estimate'?item.requestId:null);
  setSelected(item.requestId);
 }
 async function refresh(){await loadDashboard()}
 async function loadDashboard(){const r=await fetch('/api/data',{cache:'no-store'});const d=await r.json() as Snapshot & {error?:string};if(r.status===401){window.location.assign('/login');return}if(!r.ok)throw new Error(d.error);setView(current=>visibleViews(d.me.role).includes(current)?current:visibleViews(d.me.role)[0] as DashboardView);setData(d);return d}
 useEffect(()=>{refresh().catch(e=>setError(e.message))},[]);
 async function save(payload:unknown){setBusy(true);setError('');setNotice('');try{const r=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const d=await r.json() as {error?:string;id?:string};if(!r.ok)throw new Error(d.error);await refresh();if((payload as {action?:string}).action==='request'&&d.id)setSelected(d.id);setNotice('Alterações salvas.');return true}catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar.');return false}finally{setBusy(false)}}
 const request=data?.requests.find(r=>r.id===selected);
 const work=request?requestWork(request):undefined;
 const detailSection=estimateNotice===request?.id||view==='estimates'?'estimates':work?.section;
 const approvalEstimate=request&&(data?.me.role==='geral'||request.status==='general_review')?readEstimate(request):undefined;
 const coverage=request&&approvalEstimate?estimateCoverage(request,approvalEstimate):undefined;
 const quoteRequest=data?.requests.find(r=>r.id===quoteFor);const messageRequest=data?.requests.find(r=>r.id===messageFor);
 const canBuy=!!data&&['admin','administrativo'].includes(data.me.role);
 const activeRequests=(data?.requests||[]).filter(r=>!r.archived);
 const generalApprovals=data?data.requests.filter(r=>requestMatchesView(r,'general_approval',data.me.role)):[],quoting=activeRequests.filter(r=>['quoting','national'].includes(r.status)).sort(recentFirst)||[];
 const live=activeRequests.filter(r=>requestWork(r).owner!=='closed').sort(recentFirst);
 const personal=data?live.filter(r=>needsMyAction(r,data.me)):[];
 const following=data?live.filter(r=>!needsMyAction(r,data.me)):[];
 function selectRow(r:Purchase,trigger?:HTMLElement){
   const buttons=Array.from(document.querySelectorAll<HTMLButtonElement>('[data-request-row]'));
   opener.current={id:r.id,index:buttons.findIndex(b=>b.dataset.requestRow===r.id),scroll:window.scrollY,trigger};
   setEstimateNotice(null);setDecision(null);setArchiveAction(null);setSelected(r.id);
 }
 function closeRequest(){
   setSelected(null);setEstimateNotice(null);setDecision(null);setArchiveAction(null);
   const previous=opener.current;opener.current=null;
   if(!previous)return;
   requestAnimationFrame(()=>{
     const rows=Array.from(document.querySelectorAll<HTMLButtonElement>('[data-request-row]'));
     const original=previous.trigger?.isConnected?previous.trigger:rows.find(b=>b.dataset.requestRow===previous.id);
     const next=original||rows[Math.min(Math.max(previous.index,0),rows.length-1)]||document.querySelector<HTMLElement>('#main-content h1');
     if(!original)setNotice('O pedido saiu desta lista.');
     window.scrollTo({top:previous.scroll,behavior:'instant'});
     next?.focus({preventScroll:true});
     if(next){const rect=next.getBoundingClientRect();if(rect.bottom>window.innerHeight||rect.top<0)next.scrollIntoView({block:'nearest'});}
   });
 }
 const unifiedDesk=!!data&&view==='requests'&&usesUnifiedDesk(data.me.role);
 const desk=unifiedDesk&&data?deskLists(data.requests,data.me):undefined;
 const viewRows=(data?.requests||[]).filter(r=>!!data&&requestMatchesView(r,view,data.me.role));
 const baseRows=unifiedDesk&&data?deskRows(data.requests,data.me,deskGroup):viewRows;
 const visible=baseRows.filter(r=>!!data&&(view!=='all_requests'||queueFilter==='all'||requestMatchesView(r,queueFilter,data.me.role))&&(filter==='all'||displayStatus(r)===filter)&&`${r.title} ${r.code} ${r.department}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())).sort(recentFirst);
 const deskEmptyText=!unifiedDesk||deskGroup==='exceptions'?undefined:deskGroup==='mine'?'Nenhuma ação pendente para seu perfil.':deskGroup==='following'?'Nenhum pedido em acompanhamento.':'Nenhuma solicitação ativa ou não aprovada.';
 const contextualActions=data?contextualActionsForView(view,data.me.role):[];
 function navigate(v:DashboardView){if(!data||!visibleViews(data.me.role).includes(v))return;setSelected(null);opener.current=null;setDecision(null);setView(v);setSearch('');setFilter('all');setQueueFilter('all');setDeskGroup('all')}
 const emptyQueue:Partial<Record<DashboardView,string>>={
   overview:'Nenhuma solicitação recente.',
   all_requests:'Nenhuma solicitação disponível para consulta.',
   requests:deskEmptyText||(data?.me.role==='solicitante'?'Você ainda não tem solicitações ativas.':data?.me.role==='financeiro'?'Nenhuma solicitação aprovada para acompanhar nesta fila.':'Nenhuma solicitação com pendência, adiada ou rejeitada.'),
   analysis:'Nenhuma solicitação aguarda análise administrativa.',
   estimates:'Nenhuma pesquisa em andamento ou estimativa para conferir.',
   general_approval:'Nenhuma necessidade aguarda decisão da Diretoria Geral.',
   quotes:'Nenhuma solicitação para cotar.',
   execution:'Nenhuma compra para acompanhar nesta etapa.',
 };
 const scopedDesk=data&&view==='requests'&&['solicitante','financeiro'].includes(data.me.role);
 function table(rows:Purchase[],emptyText?:string){
   if(!rows.length)return <p className="padded muted">{search||filter!=='all'?'Nenhum resultado. Altere a busca ou o filtro.':emptyText||emptyQueue[view]}</p>;
   return <ul className="purchase-queue">{rows.map(r=>{
     const step=requestWork(r);
     return <li key={r.id}><button data-request-row={r.id} className="purchase-line" aria-current={selected===r.id?'true':undefined} onClick={()=>selectRow(r)}>
       <span><strong>{r.title}</strong><small>{r.code} · {r.department}</small></span>
       <span><b>{step.action}</b><small>{step.label}{step.deadline?' · Até '+day(step.deadline):''}</small></span>
       <Badge request={r}/><ArrowRight size={16} aria-hidden="true"/>
     </button></li>})}</ul>
 }
 const pageTitle=({all_requests:'Todas as solicitações',archives:'Solicitações e rascunhos',drafts:'Solicitações e rascunhos',budget:'Resumo Mensal',overview:'Dashboard',analysis:'Análise ADM',estimates:'Estimativa',execution:'Execução',requests:data?.me.role==='solicitante'?'Minhas solicitações':'Solicitação',general_approval:'Aprovação Diretoria',quotes:'Cotação',suppliers:'Agenda de contatos',whatsapp:'Agente WhatsApp',settings:'Configurações'})[view];
 return <><DashboardShell notificationCenter={data&&['admin','administrativo','solicitante'].includes(data.me.role)?<NotificationCenter key={data.me.id} onOpen={openNotice}/>:undefined} view={view} role={data?.me.role||'solicitante'} allowedViews={(data?visibleViews(data.me.role):[]) as DashboardView[]} userName={data?.me.name||'Carregando…'} roleLabel={data?roleLabels[data.me.role]:'Colégio Estrelas'} pendingApprovals={generalApprovals.length} onNavigate={navigate}><main id="main-content">
 <div className="page-heading"><div><h1 tabIndex={-1}>{pageTitle}</h1>{view==='general_approval'&&<p>A decisão da DG autoriza a necessidade da compra. O valor é uma estimativa.</p>}</div>{data&&(contextualActions.length>0||(canCreateRequest(data.me.role)&&['overview','requests'].includes(view)))&&<div className="page-actions">{unifiedDesk&&canBuy&&<button className="button secondary" onClick={()=>navigate('whatsapp')}>Agente WhatsApp</button>}{contextualActions.map(action=><button key={action.view} className="button secondary" onClick={()=>navigate(action.view)}>{action.label}</button>)}{canCreateRequest(data.me.role)&&['overview','requests'].includes(view)&&<>{view==='requests'&&<button className="button secondary" onClick={()=>setModal('request')}>Meus rascunhos</button>}<button className="button primary" disabled={!data} onClick={()=>setModal('request')}><Plus size={18}/> Nova solicitação</button></>}</div>}</div>
 {error&&<div className="alert error" role="alert">{error}<button onClick={()=>{setError('');refresh().catch(e=>setError(e.message))}}>Recarregar</button></div>}{notice&&<div className="alert success" role="status"><Check size={16}/>{notice}<button onClick={()=>setNotice('')} aria-label="Dispensar"><X size={16}/></button></div>}
 {!data?<div className="panel empty"><RefreshCw size={24}/><h3>{error?'Não foi possível carregar o painel':'Preparando o CEEA Manager…'}</h3></div>:<>
 {view==='budget'&&<BudgetMonthPanel data={data} busy={busy} onSave={save} onOpenRequest={id=>{const r=data.requests.find(row=>row.id===id);if(r)selectRow(r,document.activeElement instanceof HTMLElement?document.activeElement:undefined)}}/>}
 {['drafts','archives'].includes(view)&&data.me.role==='admin'&&<MasterDraftsPanel data={data} onRefresh={refresh} onOpenRequest={setSelected} initialTab={view==='archives'?'archives':'drafts'}/>}
 {view==='whatsapp'&&<IntegrationPanel data={data} busy={busy} error={error} onSave={save} onRefresh={()=>{refresh().catch(e=>setError(e.message))}}/>}
 {view==='overview'&&<PurchaseDashboardPanel data={data} onNavigate={navigate} onNewRequest={()=>setModal('request')} onOpenRequest={(r,trigger)=>selectRow(r,trigger)}>
   {data.me.role==='geral'&&<div className="desk-layout">
   <section className="panel"><div className="panel-heading"><h2>Precisa da sua ação</h2><b>{personal.length}</b></div>{table(personal,'Nenhuma ação pendente para seu perfil.')}</section>
   <section className="panel"><div className="panel-heading"><h2>Em acompanhamento</h2><b>{following.length}</b></div>{table(following,'Nenhum pedido em acompanhamento.')}</section>
   </div>}
 </PurchaseDashboardPanel>}
 {view==='requests'&&data.me.role==='solicitante'&&<PurchaseDashboardPanel compact data={data} onNavigate={navigate} onOpenRequest={(r,trigger)=>selectRow(r,trigger)}/>}
 {unifiedDesk&&<div className="desk-links"><button className="button primary" onClick={()=>navigate('all_requests')}>Ver todas <ArrowRight size={16}/></button>
   <button className="button secondary" onClick={()=>navigate('general_approval')}>Aguardando decisão da DG <strong>{generalApprovals.length}</strong></button></div>}
 {['all_requests','requests','analysis','estimates','general_approval','quotes','execution'].includes(view)&&<section className="panel"><div className="filters"><div className="search"><Search size={17}/><input type="search" aria-label="Buscar solicitações" placeholder="Buscar por pedido, setor ou código…" value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setSearch('')}}/>{search&&<button type="button" className="icon-button" aria-label="Limpar busca" onClick={e=>{setSearch('');e.currentTarget.parentElement?.querySelector('input')?.focus()}}><X size={16}/></button>}</div>
 {view==='all_requests'&&<select aria-label="Filtrar fila" value={queueFilter} onChange={e=>setQueueFilter(e.target.value as DashboardView|'all')}><option value="all">Todas as filas</option>{([['analysis','Análise ADM'],['estimates','Estimativa'],['general_approval','Decisão da DG'],['quotes','Cotação'],['execution','Execução']] as const).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>}{unifiedDesk&&<select aria-label="Mostrar solicitações" value={deskGroup} onChange={e=>setDeskGroup(e.target.value as DeskGroup)}>{(Object.keys(deskGroupLabels) as DeskGroup[]).map(key=><option key={key} value={key}>{deskGroupLabels[key]}</option>)}</select>}{(view==='requests'||view==='all_requests')&&<select aria-label="Filtrar status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Todos os status</option>{Object.entries(displayStages).filter(([k])=>(unifiedDesk&&desk?desk.all:viewRows).some(r=>displayStatus(r)===k)).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select>}<span className="muted">{visible.length} {visible.length===1?'solicitação':'solicitações'}</span></div>{scopedDesk&&!search&&filter==='all'?<>
 {data.me.role!=='financeiro'&&<><div className="panel-heading"><h2>Precisa da sua ação</h2></div>{table(visible.filter(r=>needsMyAction(r,data.me)),'Nenhuma ação pendente.')}</>}
 <div className="panel-heading"><h2>Em acompanhamento</h2></div>{table(visible.filter(r=>!needsMyAction(r,data.me)),'Nenhuma solicitação para acompanhar.')}</>:unifiedDesk&&desk&&!search&&filter==='all'&&deskGroup==='all'?<>
 <div className="panel-heading"><h2>Precisa da sua ação</h2><b>{desk.personal.length}</b></div>{table(desk.personal,'Nenhuma ação pendente para seu perfil.')}
 <div className="panel-heading"><h2>Em acompanhamento</h2><b>{desk.following.length}</b></div>{table(desk.following,'Nenhum pedido em acompanhamento.')}
 {desk.notApproved.length>0&&<><div className="panel-heading"><h2>Não aprovadas</h2><b>{desk.notApproved.length}</b></div>{table(desk.notApproved)}</>}</>:table(visible)}</section>}
 {unifiedDesk&&!!data.activity.length&&<details className="budget-details"><summary>Atividade recente</summary>{data.activity.slice(0,4).map(a=><p key={a.id}>{a.action}<small> · {a.actor} · {day(a.at)}</small></p>)}</details>}
 {view==='suppliers'&&<ContactAgenda categories={categoryOptions(data.suppliers)} onChanged={refresh}/>}
 {view==='whatsapp'&&<section className="panel padded"><h2>Solicitações para cotar</h2>{quoting.length?quoting.map(r=><button key={r.id} className="quote-link" onClick={()=>setMessageFor(r.id)}><div><strong>{r.title}</strong><small>{r.code} · {r.department}</small></div><ArrowRight size={18}/></button>):<p className="muted">Nenhuma mensagem de cotação para preparar.</p>}<details><summary>Como funciona o contato</summary><p>Comece pelos fornecedores de Manaus. Após um dia útil sem proposta local válida, consulte fornecedores nacionais. Confira as respostas antes de registrar a proposta.</p><p>O envio de mensagens exige liberação no servidor e na ponte. A decisão de compra cabe à pessoa responsável.</p></details></section>}
 {view==='settings'&&data.me.role==='admin'&&<div className="bottom-grid"><section className="panel padded"><h2>Regras e setores</h2><div className="note"><b>Análise e execução:</b> Diretoria Administrativa.<br/><b>Aprovação da necessidade:</b> Diretora Geral Franciluce Lima. A diretoria geral não aprova valores.<br/><b>Mercado local:</b> Manaus/AM. Prazo: 1 dia útil desde o primeiro contato realizado.</div><p className="muted">Regra inicial sugerida: 3 cotações. Ajuste conforme a política da escola.</p><form key={JSON.stringify(data.settings)} onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);await save({action:'settings',data:{minQuotes:Number(f.get('minQuotes')),departments:String(f.get('departments')).split('\n').map(s=>s.trim()).filter(Boolean),holidays:String(f.get('holidays')).split('\n').map(s=>s.trim()).filter(Boolean)}})}}><Field label="Quantidade mínima de cotações válidas"><input name="minQuotes" type="number" min="1" max="10" defaultValue={data.settings.minQuotes} required/></Field><Field label="Setores (um por linha)"><textarea name="departments" rows={9} defaultValue={data.settings.departments.join('\n')} required/></Field><Field label="Feriados e dias sem expediente (AAAA-MM-DD, um por linha)"><textarea name="holidays" rows={4} defaultValue={(data.settings.holidays||[]).join('\n')} placeholder="2026-11-20"/></Field><p className="muted">Cadastre os dias sem expediente para a contagem do prazo local. O calendário não é consultado automaticamente.</p><button className="button primary" disabled={busy}>Salvar configurações</button></form></section><EstimateSettingsPanel data={data} busy={busy} onSave={save}/><UsersPanel data={data} onRefresh={refresh}/></div>}
 </>}
 <datalist id="supplier-category-options">{categoryOptions(data?.suppliers||[]).map(c=><option key={c} value={c}/>)}</datalist><footer>Colégio Estrelas <span>Centro Educacional Estrelas do Amanhã LTDA</span><small>CEEA Manager · Versão {SYSTEM_VERSION}</small></footer></main></DashboardShell>
 {modal==='request'&&data&&<Modal protectEscape title={editing?'Complementar solicitação':'Solicitações e rascunhos'} onClose={()=>{if(!busy){setModal(null);setEditing(null)}}}>{editing?<RequestForm key={editing.id} request={editing} data={data} busy={busy} error={error} attachments={<Attachments request={editing} data={data} busy={busy}/>} onSave={async values=>{const target=editing;if(await save({action:'resubmit_request',id:target.id,version:target.version,data:values})){setModal(null);setEditing(null);setSelected(target.id)}}}/>:<DraftRequestForm data={data} busy={busy} error={error} onSave={async(values,draft)=>{const ok=await save({action:'request',data:values,draftId:draft.id,draftVersion:draft.version});if(ok){setModal(null);setEditing(null)}return ok}}/>}</Modal>}
 {deferredEditing&&data&&<Modal protectEscape title={deferredEditing.code+' · Revisão do adiado'} onClose={()=>{if(!busy){setDeferredEditing(null);void refresh().catch(e=>setError(e.message))}}}><DeferredRequestForm request={deferredEditing} data={data} busy={busy} onSave={async payload=>{const ok=await save(payload);if(ok){setDeferredEditing(null);setSelected(deferredEditing.id)}return ok}}/></Modal>}
 {modal==='supplier'&&<Modal title="Cadastrar fornecedor" onClose={()=>setModal(null)}><form className="modal-body" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);if(await save({action:'supplier',data:Object.fromEntries(f)}))setModal(null)}}><Field label="Nome da empresa"><input name="name" required minLength={2}/></Field><Field label="Categoria"><input name="category" list="supplier-category-options" placeholder="Ex.: Papelaria" required minLength={2} maxLength={100}/></Field><Field label="Abrangência"><select name="scope"><option value="local">Local — Manaus/AM</option><option value="national">Nacional — atende Manaus</option></select></Field><Field label="CNPJ / CPF"><input name="taxId" maxLength={30}/></Field><Field label="E-mail"><input name="email" type="email" maxLength={150}/></Field><Field label="Pessoa de contato"><input name="contact"/></Field><Field label="WhatsApp com DDI e DDD"><input name="phone" placeholder="5592999999999" pattern="\+?[1-9][0-9]{9,14}" required/></Field><FormEnd error={error} busy={busy} label="Salvar fornecedor"/></form></Modal>}
 {request&&work&&data&&<PurchaseDetailFrame key={request.id} code={request.code} onClose={closeRequest}><div className="modal-body detail"><div className="detail-title"><div className="detail-heading"><h2>{request.title}</h2><Badge request={request}/></div></div>
 <section className="purchase-next"><small>Próxima ação</small><h3>{work.action}</h3><p>{work.label}{work.deadline?' · Até '+day(work.deadline):''}</p></section>
 {(data.me.role==='geral'||request.status==='general_review')&&<div className="note approval-estimate"><small>Valor estimado da compra</small><strong>{approvalEstimate?(coverage?.hasAmount?money(approvalEstimate.total):'Não informado'):'Estimativa ainda não registrada'}{coverage?.partial&&' · Total parcial'}</strong></div>}<details className="budget-details"><summary>Itens e justificativa · {request.items.length}</summary><p>{requestTimingLabel(request)} · Prioridade {request.priority}</p><p>{request.reason}</p><small className="muted">Solicitado por {request.authorName} em {day(request.createdAt)}</small><h3>Itens solicitados</h3><div className="items-list">{request.items.map((it,i)=><div key={i}><span className="item-number">{i+1}</span><div><strong>{it.name}</strong><small>{it.spec||'Sem especificação adicional'} · Categoria: {it.category||'a definir'}</small></div><b>{it.quantity} {it.unit}</b></div>)}</div></details>
 {request.archived&&<div className="note"><b>Solicitação arquivada — somente consulta</b><p>{request.archived.reason}</p><small>{request.archived.actor} · {new Date(request.archived.at).toLocaleString('pt-BR',{timeZone:'America/Manaus'})}</small><p>Formulário, aprovações, propostas, documentos e histórico preservados. As tarefas automáticas estão pausadas.</p></div>}
 {canEditDeferred(request,data.me)&&<div className="actions"><button type="button" className="button primary" onClick={()=>{setDeferredEditing(request);setSelected(null)}}>Revisar e reapresentar solicitação adiada</button></div>}

 <BudgetRecordPanel section={detailSection} openConference={detailSection==='conference'} key={request.id+'-'+request.version} request={request} data={data} busy={busy} onSave={save} onEdit={()=>{setEditing(request);setSelected(null);setModal('request')}} estimates={(actions,onDirtyChange)=><WorkflowPanel onEstimateDirtyChange={onDirtyChange} actions={actions} focusEstimate={detailSection==='estimates'||(!request.form&&detailSection==='decision')} initiallyCollapsed={detailSection!=='estimates'} request={request} data={data} busy={busy} onSave={save} onDecision={setDecision}/>} quotations={<RequestQuotationPanel request={request} role={data.me.role} minQuotes={data.settings.minQuotes} busy={busy} onRegister={()=>setQuoteFor(request.id)} onMessage={()=>setMessageFor(request.id)} onSelect={quoteId=>setDecision({action:'select',quoteId})}/>}/>
 {request.decision&&<div className="note"><b>Justificativa da decisão:</b> {request.decision}</div>}
 {!request.archived&&['execution','approved'].includes(request.status)&&canBuy&&<button className="button primary" onClick={()=>setDecision({action:'ordered'})}>Registrar pedido realizado</button>}{!request.archived&&request.status==='ordered'&&canBuy&&<button className="button primary" onClick={()=>setDecision({action:'received'})}><PackageCheck size={18}/> Confirmar recebimento</button>}
 {decision&&<form className="decision-box" onSubmit={async e=>{e.preventDefault();const reason=new FormData(e.currentTarget).get('reason');if(await save({...decision,id:request.id,version:request.version,reason}))setDecision(null)}}><Field label={({admin_review:'Parecer da diretoria administrativa',approve:'Justificativa da aprovação da necessidade (sem valor)',execution_note:'Andamento, contato com fornecedor ou próxima ação',select:'Por que esta proposta foi escolhida?',reject:'Motivo da não aprovação',ordered:'Número do pedido e observações',received:'Responsável pela conferência e observações'} as Record<string,string>)[decision.action]}><textarea name="reason" minLength={5} required rows={3}/></Field><FormEnd error={error} busy={busy} label="Confirmar registro"/><button type="button" className="text-button" onClick={()=>setDecision(null)}>Cancelar</button></form>}
 {request.archived&&data.me.role==='admin'&&<RequestArchiveDetails request={request} data={data}/>}
 {!decision&&error&&<div className="alert error">{error}</div>}<details className="budget-details" open={detailSection==='history'}><summary>Histórico do pedido</summary><RequestHistory request={request} data={data}/></details>
 {data.me.role==='admin'&&<details className="budget-details"><summary>Outras ações</summary><MasterReanalysisPanel request={request} busy={busy} onSave={save}/><button type="button" className="button secondary" disabled={busy} onClick={()=>{setError('');setArchiveAction(request.archived?'restore':'archive')}}><Archive size={16}/>{request.archived?'Restaurar solicitação':'Arquivar solicitação'}</button></details>}</div></PurchaseDetailFrame>}
 {archiveAction&&request&&data?.me.role==='admin'&&<RequestArchiveDialog request={request} restore={archiveAction==='restore'} busy={busy} error={error} onClose={()=>{if(!busy)setArchiveAction(null)}} onConfirm={async reason=>{if(await save({action:archiveAction==='restore'?'restore_request':'archive_request',id:request.id,version:request.version,reason})){setArchiveAction(null);setDecision(null)}}}/>}
 {quoteRequest&&data&&<Modal title="Registrar proposta recebida" onClose={()=>setQuoteFor(null)}><QuoteForm request={quoteRequest} suppliers={data.suppliers} error={error} busy={busy} onSave={async values=>{if(await save({action:'quote',id:quoteRequest.id,version:quoteRequest.version,data:values}))setQuoteFor(null)}}/></Modal>}
 {messageRequest&&data&&<Modal protectEscape={busy} title="Preparar mensagem de cotação" onClose={()=>{if(!busy)setMessageFor(null)}}><QuotationMessageForm key={messageRequest.id+'-'+messageRequest.version} request={messageRequest} suppliers={data.suppliers} busy={busy} error={error} onPrepare={(recipients,preparationId)=>save({action:'prepare_openclaw',id:messageRequest.id,version:messageRequest.version,recipients,preparationId})}/></Modal>}
 </>
}
function FormEnd({error,busy,label}:{error:string;busy:boolean;label:string}){return <>{error&&<div role="alert" className="alert error">{error}</div>}<div className="form-end"><button className="button primary" disabled={busy}>{busy?'Salvando…':label}<ArrowRight size={16}/></button></div></>}
function QuoteForm(props:{request:Purchase;suppliers:Supplier[];error:string;busy:boolean;onSave:(values:unknown)=>void}){return <OfficialQuoteForm {...props}/>}
