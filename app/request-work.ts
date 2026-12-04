import type {Purchase, Member} from './model';

export type WorkSection = 'conference'|'estimates'|'decision'|'sector'|'quotes'|'execution'|'receipt'|'history';
type Owner = 'adm'|'dg'|'sector'|'automatic'|'closed';
export type RequestWork = {owner:Owner;label:string;action:string;section:WorkSection;deadline?:string};

export function requestWork(r:Purchase):RequestWork {
  const adm=(action:string,section:WorkSection,deadline?:string):RequestWork=>({owner:'adm',label:'Diretoria Administrativa',action,section,deadline});
  if(r.archived)return {owner:'closed',label:'Arquivada',action:'Consultar histórico',section:'history'};
  switch(r.status){
    case 'correction': return {owner:'sector',label:r.department,action:'Complementar solicitação',section:'sector',deadline:r.returnForCorrection?.due};
    case 'deferred': return {owner:'sector',label:r.department,action:'Revisar pedido adiado',section:'sector',deadline:r.deferred?.due};
    case 'pending': return r.conferenceComplete?adm('Iniciar pesquisa','estimates'):adm('Conferir solicitação','conference');
    case 'estimating': return {owner:'automatic',label:'Hermes',action:'Acompanhar pesquisa',section:'estimates'};
    case 'admin_review':
      if(r.generalReturn||r.quantityReviewNeeded||r.pendingClarification)return adm('Revisar conferência','conference');
      return r.estimateExecuted||r.estimate?adm('Conferir estimativa','estimates'):adm('Conferir solicitação','conference');
    case 'general_review': return {owner:'dg',label:'Diretoria Geral',action:'Decidir necessidade',section:'decision'};
    case 'quoting': return adm('Acompanhar cotação local','quotes',r.localDeadline);
    case 'national': return adm('Conferir cotações nacionais','quotes');
    case 'execution': case 'approved': return adm('Registrar pedido','execution');
    case 'ordered': return adm('Conferir recebimento','execution');
    case 'received': return {owner:'closed',label:'Recebida',action:'Consultar prestação de contas',section:'receipt'};
    case 'rejected': return {owner:'closed',label:'Encerrada',action:'Consultar decisão',section:'history'};
  }
}

export function needsMyAction(r:Purchase,me:Pick<Member,'id'|'role'>){
  const {owner}=requestWork(r);
  if(owner==='sector')return r.authorId===me.id&&me.role!=='financeiro'&&me.role!=='geral';
  return owner==='adm'&&(me.role==='admin'||me.role==='administrativo')||
         owner==='dg'&&(me.role==='admin'||me.role==='geral');
}
