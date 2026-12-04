import {estimateLinesTotal,adjustedTotal} from './estimate-lines';
import { z } from 'zod';
import {masterReanalysis} from './master-reanalysis';
import {budgetTransition,ensureAdministrativeReview} from './budget-workflow';
import { estimateSchema, estimateItemsSchema, estimateFreightItemsSchema, estimateIcmsItemsSchema, quoteSchema, quoteTotal, type Purchase, type Supplier, type Settings, type Member } from './model';
import {normalizeQuote,quoteComparable} from './quote-comparison';
import {parseManagement} from './budget';
import {estimatePendingMessage,estimateSendBlockMessage,fillEstimateItems,acceptEstimateItem,fillEstimateFreight,acceptEstimateFreight,applyFreightPercent,fillEstimateIcms,acceptEstimateIcms,applyIcmsTable,freightPolicy,EstimateEditError} from './estimate-lines';
export class FlowError extends Error {constructor(message:string,public status=400){super(message)}}
export const todayManaus=(at:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Manaus'}).format(new Date(at));
export function nextBusinessDay(at:string,holidays:string[]=[]){
  // Manaus is UTC-04:00. Keep the original local time, skip weekends and configured holidays.
  const local=new Date(new Date(at).getTime()-4*60*60*1000);
  do{local.setUTCDate(local.getUTCDate()+1)}while([0,6].includes(local.getUTCDay())||holidays.includes(local.toISOString().slice(0,10)));
  return new Date(local.getTime()+4*60*60*1000).toISOString();
}
export function localExpired(r:Purchase,at:string){return !r.archived&&r.status==='quoting'&&!!r.localDeadline&&r.localDeadline<=at&&!r.quotes.some(q=>q.validUntil>=todayManaus(at)&&quoteComparable(q,r));}
export function transition(old:Purchase,b:any,me:{role:Member['role'];name:string},suppliers:Supplier[],settings:Settings,now:string){
  if(b.action==='master_reanalysis')return masterReanalysis(old,b.reason,me,now);
  if(['archive_request','restore_request'].includes(b.action)){
    if(me.role!=='admin')throw new FlowError('Somente o Master pode arquivar ou restaurar solicitações.',403);
    const reason=z.string().trim().min(5,'Informe uma justificativa com pelo menos 5 caracteres.').max(2000).parse(b.reason),archiving=b.action==='archive_request';
    if(archiving===!!old.archived)throw new FlowError(archiving?'Esta solicitação já está arquivada.':'Esta solicitação já está ativa.',409);
    const data:Purchase={...old,updatedAt:now,archiveHistory:[...(old.archiveHistory||[]),{action:archiving?'archive':'restore',actor:me.name,at:now,reason}]};
    if(archiving)data.archived={actor:me.name,at:now,reason};else delete data.archived;
    return {data,action:'Solicitação '+(archiving?'arquivada':'restaurada')+' pelo Master: '+reason};
  }
  if(old.archived)throw new FlowError('Solicitação arquivada. O Master deve restaurá-la antes de alterar.',409);
  const budget=budgetTransition(old,b,me,settings,now);if(budget)return budget;
  const data:Purchase={...old,updatedAt:now};let action='';
  const permit=(role:Member['role'])=>{if(me.role!=='admin'&&me.role!==role)throw new FlowError('Seu perfil não permite esta ação.',403)};
  const stage=(...stages:string[])=>{if(!stages.includes(old.status))throw new FlowError('Esta ação não está disponível na etapa atual.')};
  const reason=()=>z.string().trim().min(5,'Informe uma justificativa com pelo menos 5 caracteres.').max(2000).parse(b.reason);
  const validQuote=()=>{const q=old.quotes.find(q=>q.id===(b.quoteId||old.selectedQuoteId));if(!q)throw new FlowError('Selecione uma proposta.');if(q.validUntil<todayManaus(now))throw new FlowError('A proposta está vencida. Atualize a cotação.');if(!quoteComparable(q,old)||typeof q.total!=='number'||!Number.isFinite(q.total))throw new FlowError('A proposta precisa atender integralmente ao escopo, ser comparável e ter conversão para reais conferida.');return q};
  switch(b.action){
    case 'estimate':{
      permit('administrativo');stage('estimating','pending','admin_review');
      // Contrato antigo: estimativa manual completa. Não substitui a estimativa por item,
      // em que os preços automáticos permanecem e só as pendências são completadas.
      if(Array.isArray(old.estimate?.lines))throw new FlowError('Esta estimativa é por item: informe preço só nos itens com pendência.',409);
      const e=estimateSchema.parse(b.data);
      if(e.freightKnown===false)e.freight=0;
      if(e.references.length!==old.items.length)throw new FlowError('Informe uma referência para cada item.');
      if(e.references.some(r=>r.researchedOn>todayManaus(now)))throw new FlowError('A data de pesquisa não pode estar no futuro.');
      data.estimate={...e,total:quoteTotal(old.items,e.references.map(r=>r.unitPrice),e.freight),recordedAt:now,method:'manual'};data.status='admin_review';action='Estimativa de referência registrada; encaminhada à diretoria administrativa';break;
    }
    case 'estimate_item':{
      permit('administrativo');stage('admin_review');
      const adjustmentsOnly=b.changedValuesOnly===true&&Array.isArray(b.entries)&&b.entries.length===0&&(b.orderDiscount!==undefined||b.markupPercent!==undefined);
      const entries=adjustmentsOnly?[]:estimateItemsSchema.parse(b.entries);
      if(entries.some(x=>x.researchedOn>todayManaus(now)))throw new FlowError('A data de pesquisa não pode estar no futuro.');
      try{
        const productEntries=b.changedValuesOnly===true?entries.filter(entry=>{
          const item=old.items[entry.itemIndex];
          const prev=old.estimate?.lines?.find(l=>l.kind==='product'&&l.itemIndex===entry.itemIndex);
          if(!item||prev?.value==null)return true;
          const price=prev.grossUnitPrice??Math.round((prev.value+(prev.unitDiscount??0))*100)/100;
          const discount=prev.lineDiscount??Math.round((prev.unitDiscount??0)*item.quantity*100)/100;
          return price!==entry.unitPrice||discount!==(entry.lineDiscount??0)||prev.sourceName!==entry.sourceName||
            (prev.sourceUrl??'')!==(entry.sourceUrl??'')||!!prev.localSource!==!!entry.localSource||prev.researchedOn!==entry.researchedOn;
        }):entries;
        const filled=fillEstimateItems(old,productEntries,me.name,now,freightPolicy(old,settings,now));
        const freight=entries.flatMap(entry=>entry.freight===undefined||(b.changedValuesOnly===true&&old.estimate?.lines?.some(l=>l.kind==='freight'&&l.itemIndex===entry.itemIndex&&l.value===entry.freight))?[]:[{itemIndex:entry.itemIndex,value:entry.freight,sourceName:entry.sourceName,sourceUrl:entry.sourceUrl}]);
        if(freight.length){
          const revised=fillEstimateFreight({...old,estimate:filled.estimate},freight,me.name,now,freightPolicy(old,settings,now));
          filled.estimate=revised.estimate;
          filled.edits.push(...revised.edits);
        }
        const beforeDiscount=estimateLinesTotal(filled.estimate.lines!,old.items);
        const discount=z.number().nonnegative().multipleOf(0.01).parse(b.orderDiscount??filled.estimate.orderDiscount??0);
        const productTotal=Math.round((beforeDiscount-filled.estimate.freight)*100)/100;
        if(discount>productTotal)throw new FlowError('O desconto geral supera o valor dos produtos após os descontos dos itens.');
        filled.estimate.orderDiscount=discount;
        const percent=z.number().nonnegative().multipleOf(0.01).parse(b.markupPercent??filled.estimate.markupPercent??0);
        filled.estimate.markupPercent=percent;
        filled.estimate.total=adjustedTotal(beforeDiscount,discount,percent);
        if(!Number.isSafeInteger(Math.round(filled.estimate.total*100)))throw new FlowError('Total acima do limite suportado.');
        data.estimate=filled.estimate;data.estimateEditHistory=[...(old.estimateEditHistory||[]),...filled.edits];
      }catch(error){if(error instanceof EstimateEditError)throw new FlowError(error.message,error.status);throw error}
      action=adjustmentsOnly?'Desconto ou acréscimo geral da estimativa atualizado':'Revisão dos valores da estimativa pela diretoria administrativa para '+entries.map(x=>old.items[x.itemIndex].name).join(', ');break;
    }
    case 'accept_estimate_item':{
      permit('administrativo');stage('admin_review');
      const itemIndex=z.number().int().min(0).max(49).parse(b.itemIndex),freight=b.kind==='freight',icms=b.kind==='icms';
      try{
        // Ticket 06: kind freight aceita o frete do item; ticket 08: kind icms aceita o ICMS.
        const accepted=(freight?acceptEstimateFreight:icms?acceptEstimateIcms:acceptEstimateItem)(old,itemIndex,me.name,now,freightPolicy(old,settings,now));
        data.estimate=accepted.estimate;data.estimateEditHistory=[...(old.estimateEditHistory||[]),accepted.edit];
      }catch(error){if(error instanceof EstimateEditError)throw new FlowError(error.message,error.status);throw error}
      action='Revisão da estimativa: '+(freight?'frete a conferir aceito':icms?'ICMS a conferir aceito':'valor a conferir aceito')+' pela diretoria administrativa para '+old.items[itemIndex].name;break;
    }
    case 'estimate_freight':{
      permit('administrativo');stage('admin_review');
      const entries=estimateFreightItemsSchema.parse(b.entries);
      try{
        const filled=fillEstimateFreight(old,entries,me.name,now,freightPolicy(old,settings,now));
        data.estimate=filled.estimate;data.estimateEditHistory=[...(old.estimateEditHistory||[]),...filled.edits];
      }catch(error){if(error instanceof EstimateEditError)throw new FlowError(error.message,error.status);throw error}
      action='Revisão da estimativa: frete informado pela diretoria administrativa para '+entries.map(x=>old.items[x.itemIndex].name).join(', ');break;
    }
    case 'estimate_freight_percent':{
      permit('administrativo');stage('admin_review');
      try{
        const applied=applyFreightPercent(old,me.name,now,freightPolicy(old,settings,now));
        data.estimate=applied.estimate;data.estimateEditHistory=[...(old.estimateEditHistory||[]),...applied.edits];
      }catch(error){if(error instanceof EstimateEditError)throw new FlowError(error.message,error.status);throw error}
      action='Revisão da estimativa: frete calculado pelo percentual padrão'+(typeof settings.freightPercent==='number'?' ('+settings.freightPercent+'%)':'');break;
    }
    case 'estimate_icms':{
      // Ticket 08: UF de origem (tabela vigente aplicada pelo Site) ou valor manual do ICMS.
      permit('administrativo');stage('admin_review');
      const entries=estimateIcmsItemsSchema.parse(b.entries);
      try{
        const filled=fillEstimateIcms(old,entries,me.name,now,freightPolicy(old,settings,now));
        data.estimate=filled.estimate;data.estimateEditHistory=[...(old.estimateEditHistory||[]),...filled.edits];
      }catch(error){if(error instanceof EstimateEditError)throw new FlowError(error.message,error.status);throw error}
      action='Revisão da estimativa: ICMS informado pela diretoria administrativa para '+entries.map(x=>old.items[x.itemIndex].name+('uf' in x?' (origem '+x.uf+(x.exception?', '+x.exception:'')+')':'')).join(', ');break;
    }
    case 'estimate_icms_table':{
      permit('administrativo');stage('admin_review');
      try{
        const applied=applyIcmsTable(old,me.name,now,freightPolicy(old,settings,now));
        data.estimate=applied.estimate;data.estimateEditHistory=[...(old.estimateEditHistory||[]),...applied.edits];
      }catch(error){if(error instanceof EstimateEditError)throw new FlowError(error.message,error.status);throw error}
      action='Revisão da estimativa: ICMS calculado pela tabela vigente';break;
    }
    case 'admin_review':permit('administrativo');stage('admin_review');ensureAdministrativeReview(old);if(!old.estimate)throw new FlowError('A estimativa da internet deve estar concluída antes da aprovação administrativa.');{const pending=estimateSendBlockMessage(old,settings.icmsEnabled===true);if(pending)throw new FlowError(pending,409);}data.adminReview=reason();data.status='general_review';action='Diretoria administrativa aprovou e encaminhou à Diretoria Geral: '+data.adminReview;break;
    case 'approve':permit('geral');stage('general_review');if(old.form)throw new FlowError('Use a decisão estruturada do formulário.');if(!old.adminReview||!old.estimate)throw new FlowError('A análise administrativa é obrigatória.');{const pending=estimatePendingMessage(old);if(pending)throw new FlowError(pending,409);}data.generalApproval={actor:me.name,at:now,reason:reason()};data.status='quoting';action='Diretoria geral aprovou a necessidade do pedido, sem aprovação de valor: '+data.generalApproval.reason;break;
    case 'reject':
      // Administrative rejection may happen before, during or after the automatic
      // estimate: a rejected request needs neither the research nor the DG decision.
      if(['pending','estimating','admin_review'].includes(old.status)){permit('administrativo');if(old.generalApproval)throw new FlowError('Este pedido já tem aprovação da necessidade.',409);}else{permit('geral');stage('general_review')};
      data.decision=reason();
      if(b.data&&old.status!=='general_review'){
        // Saves the administrative conference and rejects in one versioned write.
        const parsed=parseManagement(b.data,old.form?.kind||'monthly',old.originalScope?.items||old.items);
        data.management={...old.management,...parsed};
        for(const key of Object.keys(b.data))if(parsed[key]===undefined)delete data.management[key];
        if(old.management?.referenceMonth)data.management.referenceMonth=old.management.referenceMonth;
      }
      data.status='rejected';action=(old.status==='general_review'?'Pedido não aprovado: ':old.status==='admin_review'?'Pedido não aprovado na análise administrativa: ':'Pedido não aprovado pela Diretoria Administrativa antes da conclusão da estimativa: ')+data.decision;break;
    case 'local_contact':{
      permit('administrativo');stage('quoting');if(!old.generalApproval)throw new FlowError('Regularize as aprovações deste pedido do fluxo anterior.');
      const s=suppliers.find(s=>s.id===b.supplierId&&!s.removed&&(s.scope||'local')==='local');if(!s)throw new FlowError('Selecione um fornecedor local.');
      const note=reason();data.localAttempts=[...(old.localAttempts||[]),{supplierId:s.id,supplierName:s.name,at:now,note}];
      if(!old.localStartedAt){data.localStartedAt=now;data.localDeadline=nextBusinessDay(now,settings.holidays||[])}
      action='Contato local registrado: '+s.name+' — '+note;break;
    }
    case 'national':
      permit('administrativo');stage('quoting');if(!localExpired(old,now))throw new FlowError('A busca nacional exige 1 dia útil desde o primeiro contato local e nenhuma proposta válida.');data.nationalReason=reason();data.status='national';action='Prazo local encerrado; encaminhado à pesquisa nacional: '+data.nationalReason;break;
    case 'quote':{
      permit('administrativo');stage('quoting','national');if(!old.generalApproval)throw new FlowError('Regularize as aprovações deste pedido do fluxo anterior.');
      const q=quoteSchema.parse(b.data);const s=suppliers.find(s=>s.id===q.supplierId&&!s.removed);if(!s)throw new FlowError('Fornecedor não encontrado.');
      if(old.status==='quoting'&&(s.scope||'local')!=='local')throw new FlowError('Nesta etapa, cote primeiro com fornecedores de Manaus.');
      const normalized=normalizeQuote(old,q);
      data.quoteHistory=[...(old.quoteHistory||[]),...old.quotes.filter(v=>v.supplierId===q.supplierId)];
      data.quotes=[...old.quotes.filter(v=>v.supplierId!==q.supplierId),{...normalized,id:crypto.randomUUID(),supplierName:s.name,createdAt:now}];action='Proposta real registrada: '+s.name;break;
    }
    case 'select':{
      permit('administrativo');stage('quoting','national');if(!old.generalApproval)throw new FlowError('O pedido precisa da aprovação da diretoria geral.');const q=validQuote();
      const comparableQuotes=old.quotes.filter(q=>q.validUntil>=todayManaus(now)&&quoteComparable(q,old));
      if(comparableQuotes.length<settings.minQuotes&&!hasQuoteException(old))throw new FlowError(`A regra atual exige ${settings.minQuotes} propostas integralmente comparáveis e válidas. Ajuste nas configurações se necessário.`);
      if(old.form&&q.total!>Math.min(...comparableQuotes.map(v=>v.total!))&&!old.management?.selectionReason)throw new FlowError('Justifique objetivamente a escolha de proposta acima do menor preço.');
      data.selectedQuoteId=q.id;data.decision=reason();data.status='execution';action='Diretoria administrativa selecionou proposta para execução: '+q.supplierName+' — '+data.decision;break;
    }
    case 'execution_note':permit('administrativo');stage('execution','ordered');{const note=reason();data.executionNotes=[...(old.executionNotes||[]),{at:now,actor:me.name,note}];action='Acompanhamento da execução: '+note;}break;
    case 'ordered':permit('administrativo');stage('execution','approved');validQuote();data.status='ordered';action='Pedido realizado: '+reason();break;
    case 'received':permit('administrativo');stage('ordered');data.status='received';action='Recebimento conferido: '+reason();break;
    case 'restart_estimate':permit('administrativo');stage('quoting');if(old.generalApproval)throw new FlowError('Pedido já está no fluxo atual.');data.status='estimating';action='Pedido do fluxo anterior encaminhado para estimativa e novas análises';break;
    default:throw new FlowError('Ação desconhecida.');
  }
  return {data,action};
}

function hasQuoteException(r:Purchase){return !!(r.management?.quotationException&&r.management?.quotationExceptionReason&&r.management?.quotationExceptionEvidence);}
