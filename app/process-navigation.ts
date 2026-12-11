import type {Member,Purchase} from './model';

export type ProcessView='all_requests'|'archives'|'drafts'|'budget'|'overview'|'analysis'|'estimates'|'execution'|'requests'|'general_approval'|'quotes'|'suppliers'|'whatsapp'|'settings';
export type PrimaryNavigationItem={id:ProcessView;label:string};
export type ContextualNavigationItem={view:ProcessView;label:string};

const administrativeSteps:PrimaryNavigationItem[]=[
  {id:'overview',label:'Dashboard'},
  {id:'requests',label:'Solicitação'},
  {id:'analysis',label:'Análise ADM'},
  {id:'estimates',label:'Estimativa'},
  {id:'general_approval',label:'Aprovação Diretoria'},
  {id:'quotes',label:'Cotação'},
  {id:'execution',label:'Execução'},
  {id:'budget',label:'Resumo Mensal'},
];

const labels:Record<ProcessView,string>={
  all_requests:'Todas as solicitações',overview:'Dashboard',requests:'Solicitação',analysis:'Análise ADM',estimates:'Estimativa',general_approval:'Aprovação Diretoria',quotes:'Cotação',execution:'Execução',budget:'Resumo Mensal',suppliers:'Agenda de contatos',whatsapp:'Agente WhatsApp',archives:'Solicitações e rascunhos',drafts:'Solicitações e rascunhos',settings:'Configurações',
};

export function primaryNavigationForRole(role:Member['role']):PrimaryNavigationItem[]{
  if(role==='solicitante')return [{id:'requests',label:'Minhas solicitações'}];
  if(role==='geral')return [
    {id:'overview',label:'Dashboard'},
    {id:'general_approval',label:'Aprovação Diretoria'},
    {id:'budget',label:'Resumo Mensal'},
  ];
  // Financeiro com Dashboard (decisão do Victor, 05/12/2026): só acompanhamento, sem ações.
  if(role==='financeiro')return [
    {id:'overview',label:'Dashboard'},
    {id:'requests',label:'Solicitação'},
    {id:'execution',label:'Execução'},
    {id:'budget',label:'Resumo Mensal'},
  ];
  return administrativeSteps;
}

export function allowedViewsForRole(role:Member['role']):ProcessView[]{
  if(role==='geral')return ['overview','general_approval','budget','all_requests'];
  if(role==='solicitante')return ['requests'];
  if(role==='financeiro')return ['overview','budget','requests','execution'];
  if(role==='admin')return ['overview','all_requests','budget','requests','analysis','estimates','general_approval','quotes','execution','suppliers','whatsapp','archives','drafts','settings'];
  return ['overview','all_requests','budget','requests','analysis','estimates','general_approval','quotes','execution','suppliers','whatsapp'];
}

export function processViewLabel(view:ProcessView,role:Member['role']):string{
  if(view==='requests'&&role==='solicitante')return 'Minhas solicitações';
  return labels[view];
}

export function primaryParentView(view:ProcessView,role?:Member['role']):ProcessView{
  if(view==='suppliers'||view==='whatsapp')return 'quotes';
  // "Ver todas" fica na aba Solicitação para Master/ADM (antiga Mesa); a DG a abre pelo Dashboard.
  if(view==='all_requests')return role==='admin'||role==='administrativo'?'requests':'overview';
  if(view==='archives'||view==='drafts')return 'requests';
  return view;
}

export function contextualActionsForView(view:ProcessView,role:Member['role']):ContextualNavigationItem[]{
  if(view==='requests'&&role==='admin')return [{view:'drafts',label:'Rascunhos e arquivadas'}];
  if(view==='quotes'&&(role==='admin'||role==='administrativo'))return [
    {view:'suppliers',label:'Agenda de contatos'},
    {view:'whatsapp',label:'Agente WhatsApp'},
  ];
  return [];
}

export function requestMatchesView(request:Pick<Purchase,'status'|'archived'|'generalApproval'|'pendingClarification'|'quantityReviewNeeded'|'estimateExecuted'|'estimateWaived'>,view:ProcessView,role:Member['role']):boolean{
  if(view==='all_requests')return allowedViewsForRole(role).includes(view) && (!request.archived || role==='admin');
  if(view==='archives')return !!request.archived;
  if(request.archived)return false;
  if(role==='financeiro'&&!request.generalApproval)return false;
  if(view==='requests'){
    if(role==='solicitante')return true;
    if(role==='financeiro')return !['execution','approved','ordered','received'].includes(request.status);
    return !!request.pendingClarification || ['correction','deferred','rejected'].includes(request.status);
  }
  const estimateDone=request.status==='admin_review' && (request.estimateExecuted || request.estimateWaived) && !request.pendingClarification && !request.quantityReviewNeeded;
  if(view==='analysis')return !estimateDone && !request.pendingClarification && ['pending','admin_review'].includes(request.status);
  if(view==='estimates')return !request.pendingClarification && (request.status==='estimating'||!!estimateDone);
  if(view==='general_approval')return allowedViewsForRole(role).includes(view) && request.status==='general_review';
  if(view==='quotes')return ['quoting','national'].includes(request.status);
  if(view==='execution')return ['execution','approved','ordered','received'].includes(request.status);
  return false;
}
