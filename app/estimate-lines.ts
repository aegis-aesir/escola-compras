import {quoteTotal, type Estimate, type EstimateEdit, type Item, type Purchase, type Settings} from './model';
import {currentIcmsTable,icmsRateLabel,isUf,brazilStates,type IcmsTable,type Uf} from './estimate-icms';

// Estimativa por item (spec 2026-11-26, E1; ADR 0003). Cada valor é uma linha de
// produto, frete ou ICMS com origem, fonte, autor e data. Os registros gravados antes
// deste formato (referências + frete único) são lidos aqui sem migração nem regravação.
export type EstimateLineKind='product'|'freight'|'icms';
// automatic: comprovado pela página; to_check: a conferir; accepted: a conferir aceito pela
// Diretoria Administrativa; manual: informado por ela; not_applicable: assinaturas digitais;
// awaiting_accountant: ICMS desligado até a confirmação do contador; pending: sem valor
// (pendência de estimativa ou, nos registros antigos, frete não apurado).
export type EstimateOrigin='automatic'|'to_check'|'accepted'|'manual'|'not_applicable'|'awaiting_accountant'|'pending';
export type EstimateLine={
  kind:EstimateLineKind;
  marketOffers?:import('./estimate-market').MarketOffer[];
  // Linha da solicitação inteira quando ausente (frete único dos registros antigos).
  itemIndex?:number;
  // Produto: preço unitário. Frete e ICMS: valor da linha. null quando ainda sem valor.
  value:number|null;
  origin:EstimateOrigin;
  sourceName?:string;
  localSource?:boolean;
  grossUnitPrice?:number;
  lineDiscount?:number;
  unitDiscount?:number;
  sourceUrl?:string;
  researchedOn?:string;
  // Motivo da marca a conferir ou da pendência.
  reason?:string;
  // Ausente nas estimativas manuais antigas, que não registravam a autoria no próprio valor.
  author?:string;
  at:string;
  // Nova busca deste item em andamento na revisão (ticket 04): revisão do critério que a
  // originou. Só o resultado dessa busca preenche a linha; preço manual retira a marca.
  searchRevision?:string;
  // Frete por percentual (ticket 06): percentual aplicado e subtotal do produto usado no
  // cálculo. Quando o produto muda, a linha é recalculada e volta a ser a conferir.
  freightPercent?:number;
  freightBasis?:number;
  // Frete da loja (ticket 07): frete exibido pela mesma página do preço do produto, simulado
  // até o CEP comercial da escola. Vale enquanto o produto mantém essa fonte.
  freightSource?:'store';
  // ICMS (ticket 08). Produto: UF de origem da loja trazida pela pesquisa (verified quando o
  // trecho da página a comprova). Linha de ICMS: UF usada e de onde veio, exceção escolhida,
  // alíquotas, base (produto + frete) e a vigência da tabela que valeu no cálculo.
  purchaseScope?:'local'|'outside';
  originState?:Uf;
  originStateVerified?:boolean;
  originStateSource?:'research'|'manual';
  icmsException?:string;
  icmsInternalRate?:number;
  icmsInterstateRate?:number;
  icmsRate?:number;
  icmsBasis?:number;
  icmsTableFrom?:string;
};
export type EstimateView={markupPercent?:number;orderDiscount?:number;format:'legacy'|'items-v1';lines:EstimateLine[];total:number;freightKnown:boolean;method:'automatic'|'manual';notes:string;recordedAt:string};

const cents=(v:number)=>Math.round(v*100)/100;
export function markupAmount(base:number,percent=0){return cents(Math.max(0,base)*percent/100)}
export function adjustedTotal(base:number,discount=0,percent=0){
  const net=cents(base-discount);
  return cents(net+markupAmount(net,percent));
}
export function estimateLinesTotal(lines:EstimateLine[],items:Pick<Item,'quantity'>[]){
  return cents(lines.reduce((sum,l)=>{
    if(l.value===null || (estimateIcmsSuspended && l.kind==='icms'))return sum;
    if(l.kind==='product')return sum+(items[l.itemIndex!]?.quantity??0)*l.value;
    return sum+l.value;
  },0));
}

function legacyLines(e:Estimate):EstimateLine[] {
  const automatic=e.method==='automatic';
  const lines:EstimateLine[]=e.references.map((ref,itemIndex)=>({kind:'product',itemIndex,value:ref.unitPrice,origin:automatic?'automatic':'manual',sourceName:ref.sourceName,sourceUrl:ref.sourceUrl,researchedOn:ref.researchedOn,...(automatic?{author:'Sistema'}:{}),at:e.recordedAt}));
  lines.push(e.freightKnown===false
    ?{kind:'freight',value:null,origin:'pending',reason:'Frete não apurado — não incluído no total',...(automatic?{author:'Sistema'}:{}),at:e.recordedAt}
    :{kind:'freight',value:e.freight,origin:'manual',at:e.recordedAt});
  return lines;
}

// Única leitura da estimativa para exibição e para as próximas regras por item.
export function readEstimate(r:Pick<Purchase,'items'|'estimate'>):EstimateView|undefined {
  const e=r.estimate;
  if(!e)return undefined;
  const method=e.method==='automatic'?'automatic':'manual';
  if(Array.isArray(e.lines)){
    const freight=e.lines.filter(l=>l.kind==='freight');
    return {format:'items-v1',lines:e.lines,markupPercent:e.markupPercent,orderDiscount:e.orderDiscount,total:adjustedTotal(estimateLinesTotal(e.lines,r.items),e.orderDiscount,e.markupPercent),freightKnown:freight.length>0&&freight.every(l=>l.value!==null||l.origin==='not_applicable'),method,notes:e.notes,recordedAt:e.recordedAt};
  }
  // O total antigo é o gravado no registro: é o que o painel, o resumo mensal e a
  // Diretoria Geral sempre mostraram.
  return {format:'legacy',lines:legacyLines(e),total:e.total,freightKnown:e.freightKnown!==false,method,notes:e.notes,recordedAt:e.recordedAt};
}
export const estimateFreight=(v:EstimateView)=>cents(v.lines.reduce((s,l)=>l.kind==='freight'&&l.value!==null?s+l.value:s,0));

// Itens sem preço (pendência de estimativa). Frete não apurado dos registros antigos
// continua permitido, como antes; frete e ICMS entram nas próximas etapas do E1.
export function estimatePendingItems(r:Pick<Purchase,'items'|'estimate'>){
  return (readEstimate(r)?.lines||[]).filter(l=>l.kind==='product'&&l.value===null).map(l=>({itemIndex:l.itemIndex!,reason:l.reason,searching:!!l.searchRevision}));
}
// Valores a conferir ainda não aceitos nem substituídos (ticket 05): também impedem o envio.
export function estimateToCheckItems(r:Pick<Purchase,'items'|'estimate'>){
  return (readEstimate(r)?.lines||[]).filter(l=>l.kind==='product'&&l.origin==='to_check'&&l.value!==null).map(l=>({itemIndex:l.itemIndex!,reason:l.reason,value:l.value!}));
}
export function estimatePendingMessage(r:Pick<Purchase,'items'|'estimate'>){
  const n=estimatePendingItems(r).length,c=estimateToCheckItems(r).length;
  const parts=[n&&`Há pendência de estimativa em ${n===1?'1 item':n+' itens'}. Informe o preço`,c&&`Há ${c===1?'1 valor':c+' valores'} a conferir. Aceite ou substitua o valor`];
  return n||c?parts.filter(Boolean).join('. ')+' antes de enviar à Diretoria Geral.':undefined;
}

// Monta a estimativa no formato por item mantendo os campos antigos coerentes para os
// consumidores que ainda os leem (resumo mensal, redução de escopo, formulário manual).
// references só é preenchido, alinhado aos itens, quando todos os produtos têm valor.
export function estimateFromLines(lines:EstimateLine[],items:Pick<Item,'quantity'|'subscription'>[],base:{markupPercent?:number;orderDiscount?:number;notes:string;recordedAt:string;method:'automatic'|'manual'},policy?:FreightPolicy):Estimate{
  if(policy)lines=withIcmsLines(withFreightLines(lines,items,policy),items,policy);
  const products=items.map((_,i)=>lines.find(l=>l.kind==='product'&&l.itemIndex===i));
  const complete=products.every(l=>l&&l.value!==null);
  const freight=lines.filter(l=>l.kind==='freight');
  return {...base,lines,total:adjustedTotal(estimateLinesTotal(lines,items),base.orderDiscount,base.markupPercent),freight:cents(freight.reduce((s,l)=>s+(l.value??0),0)),freightKnown:freight.length>0&&freight.every(l=>l.value!==null||l.origin==='not_applicable'),
    references:complete?products.map(l=>({unitPrice:l!.value!,sourceUrl:l!.sourceUrl||'',sourceName:l!.sourceName||'',researchedOn:l!.researchedOn||base.recordedAt.slice(0,10)})):[]};
}

// Redução de escopo pela Diretoria Geral: mantém só os itens escolhidos, renumerados.
export function reduceEstimate(e:Estimate,indexes:number[],items:Item[],note:string):Estimate{
  if(!Array.isArray(e.lines)){
    const refs=indexes.map(i=>e.references[i]);
    return {...e,references:refs,total:quoteTotal(items,refs.map(r=>r.unitPrice),e.freight),notes:e.notes+note};
  }
  const lines=e.lines.flatMap(l=>l.itemIndex===undefined?[l]:indexes.includes(l.itemIndex)?[{...l,itemIndex:indexes.indexOf(l.itemIndex)}]:[]);
  return estimateFromLines(lines,items,{notes:e.notes+note,recordedAt:e.recordedAt,method:e.method});
}

// Revisão da estimativa (ticket 03): a Diretoria Administrativa informa preço e fonte só
// nos itens sem valor automático — pendência, valor manual a corrigir ou a conferir
// (substituição, ticket 05). Linhas automáticas e aceitas permanecem como estão.
export const estimateEditableOrigins:EstimateOrigin[]=['pending','manual','to_check'];
export type EstimateItemEntry={lineDiscount?:number;unitDiscount?:number;itemIndex:number;unitPrice:number;sourceName:string;localSource?:boolean;sourceUrl:string;researchedOn:string};
export class EstimateEditError extends Error {constructor(message:string,public status=400){super(message)}}
// Aceitar um valor a conferir (ticket 05): a linha passa a accepted em nome de quem aceitou,
// mantendo valor, fonte e motivo. Só linhas to_check podem ser aceitas.
export function acceptEstimateItem(r:Pick<Purchase,'items'|'estimate'>,itemIndex:number,actor:string,now:string,policy?:FreightPolicy):{estimate:Estimate;edit:EstimateEdit}{
  const e=r.estimate;
  if(!e||!Array.isArray(e.lines))throw new EstimateEditError('O aceite vale para estimativas por item.',409);
  if(!r.items[itemIndex])throw new EstimateEditError('Item inexistente nesta solicitação.');
  const lines=[...e.lines],at=lines.findIndex(l=>l.kind==='product'&&l.itemIndex===itemIndex),previous=lines[at];
  if(!previous||previous.origin!=='to_check'||previous.value===null)throw new EstimateEditError(`${r.items[itemIndex].name} não tem valor a conferir para aceitar.`,409);
  const line:EstimateLine={...previous,origin:'accepted',author:actor,at:now};
  lines[at]=line;
  return {estimate:estimateFromLines(lines,r.items,{markupPercent:e.markupPercent,orderDiscount:e.orderDiscount,notes:e.notes,recordedAt:e.recordedAt,method:e.method},policy),edit:{itemIndex,actor,at:now,previous,line,action:'accept'}};
}
export function fillEstimateItems(r:Pick<Purchase,'items'|'estimate'>,entries:EstimateItemEntry[],actor:string,now:string,policy?:FreightPolicy):{estimate:Estimate;edits:EstimateEdit[]}{
  const e=r.estimate;
  if(!e||!Array.isArray(e.lines))throw new EstimateEditError('O preenchimento por item vale para estimativas por item. Registre a estimativa completa.',409);
  const lines=[...e.lines],edits:EstimateEdit[]=[];
  for(const entry of entries){
    if(!r.items[entry.itemIndex])throw new EstimateEditError('Item inexistente nesta solicitação.');
    const at=lines.findIndex(l=>l.kind==='product'&&l.itemIndex===entry.itemIndex),previous=lines[at];
    const quantity=r.items[entry.itemIndex].quantity;
    const gross=cents(entry.unitPrice);
    const discount=cents(entry.lineDiscount??((entry.unitDiscount??0)*quantity));
    const subtotal=cents(gross*quantity);
    if(discount<0||discount>subtotal)throw new EstimateEditError('O desconto do item não pode superar quantidade × valor unitário.');
    const line:EstimateLine={kind:'product',itemIndex:entry.itemIndex,value:cents(subtotal-discount)/quantity,grossUnitPrice:gross,lineDiscount:discount,marketOffers:previous?.marketOffers,origin:'manual',sourceName:entry.sourceName,...(entry.localSource?{localSource:true}:{}),sourceUrl:entry.sourceUrl,researchedOn:entry.researchedOn,author:actor,at:now};
    const before=previous||{kind:'product',itemIndex:entry.itemIndex,value:null,origin:'pending',at:e.recordedAt};
    if(at<0)lines.push(line);else lines[at]=line;
    edits.push({itemIndex:entry.itemIndex,actor,at:now,previous:before,line});
  }
  return {estimate:estimateFromLines(lines,r.items,{markupPercent:e.markupPercent,orderDiscount:e.orderDiscount,notes:e.notes,recordedAt:e.recordedAt,method:e.method},policy),edits};
}

// Frete estimado (E1, tickets 06 e 07; ADR 0003). O frete de cada item vem da loja onde o
// preço foi encontrado (linha freightSource 'store', gravada pela pesquisa); ela permanece
// enquanto o produto mantém essa fonte. Sem frete da loja, o plano B é o percentual padrão
// do Master sobre o subtotal do produto, marcado a conferir.
// Assinaturas digitais: não se aplica. Sem percentual configurado ou sem preço do produto,
// a linha fica pendente com o motivo. Frete manual permanece; frete aceito permanece
// enquanto o produto não muda. A linha única "frete não apurado" das estimativas por item
// gravadas antes deste ticket é substituída pelas linhas por item.
// icms (ticket 08): chave do Master e tabela vigente na data do cálculo (Manaus). Sem icms
// (chamadas que não conhecem a configuração), as linhas de ICMS ficam como estão.
export const estimateIcmsSuspended = true;
export type IcmsPolicy={enabled:boolean;table?:IcmsTable};
export type FreightPolicy={percent?:number|null;digital?:boolean;icms?:IcmsPolicy};
const manausDay=(at:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Manaus'}).format(new Date(at));
export const freightPolicy=(r:Pick<Purchase,'form'>,settings:Pick<Settings,'freightPercent'|'icmsEnabled'|'icmsTables'>|undefined,now:string=new Date().toISOString()):FreightPolicy=>({percent:settings?.freightPercent,digital:r.form?.kind==='digital',icms:{enabled:!estimateIcmsSuspended && settings?.icmsEnabled===true,table:currentIcmsTable(settings?.icmsTables,manausDay(now))}});
export const freightPercentLabel=(p:number)=>p.toLocaleString('pt-BR',{maximumFractionDigits:2})+'%';
export const freightNoPercentReason='Percentual padrão de frete não configurado pelo Master. Informe o frete manualmente ou peça ao Master para configurar.';
const percentReason=(product:EstimateLine,percent:number)=>`Frete por percentual — ${product.origin==='manual'?'preço do produto informado manualmente':'loja não exibiu frete'} (${freightPercentLabel(percent)} sobre o valor do produto).`;
export function withFreightLines(lines:EstimateLine[],items:Pick<Item,'quantity'|'subscription'>[],policy:FreightPolicy):EstimateLine[]{
  if(lines.some(l=>l.kind==='freight'&&l.itemIndex===undefined&&l.value!==null))return lines;
  const at=lines.reduce((m,l)=>l.at>m?l.at:m,'');
  const out=lines.filter(l=>!(l.kind==='freight'&&(l.itemIndex===undefined||!items[l.itemIndex])));
  const percent=typeof policy.percent==='number'&&Number.isFinite(policy.percent)?policy.percent:undefined;
  items.forEach((item,i)=>{
    const product=out.find(l=>l.kind==='product'&&l.itemIndex===i);
    const k=out.findIndex(l=>l.kind==='freight'&&l.itemIndex===i),current=k<0?undefined:out[k];
    const basis=product&&product.value!==null?cents(item.quantity*product.value):undefined;
    let next:EstimateLine;
    if(policy.digital||item.subscription)next={kind:'freight',itemIndex:i,value:null,origin:'not_applicable',reason:'Assinatura digital: frete não se aplica.',author:'Sistema',at};
    else if(current?.origin==='manual')return;
    else if(current?.freightSource==='store'&&product&&product.value!==null&&current.sourceUrl===product.sourceUrl)return;
    else if(current&&basis!==undefined&&current.freightBasis===basis&&(current.origin==='accepted'||current.origin==='to_check'&&current.freightPercent===percent))return;
    else if(basis===undefined)next={kind:'freight',itemIndex:i,value:null,origin:'pending',reason:'Frete aguardando o preço do produto.',author:'Sistema',at};
    else if(percent===undefined)next={kind:'freight',itemIndex:i,value:null,origin:'pending',reason:'Loja não exibiu frete. '+freightNoPercentReason,author:'Sistema',at};
    else next={kind:'freight',itemIndex:i,value:cents(basis*percent/100),origin:'to_check',reason:percentReason(product!,percent),sourceName:'Percentual padrão de frete',freightPercent:percent,freightBasis:basis,author:'Sistema',at};
    if(current&&JSON.stringify({...current,at:''})===JSON.stringify({...next,at:''}))return;
    if(k<0)out.push(next);else out[k]=next;
  });
  return out;
}

// Envio à Diretoria Geral (ticket 06): além das pendências de produto e dos a conferir,
// todo item precisa de frete aceito, manual ou não se aplica. Estimativas por item sem
// linha de frete do item (gravadas antes do ticket 06) contam como frete pendente; no
// formato antigo vale o frete único: "frete não apurado" impede o envio. Não vale para
// pedidos já enviados à Diretoria Geral (a decisão da DG usa estimatePendingMessage).
export function estimateFreightIssues(r:Pick<Purchase,'items'|'estimate'|'form'>):{pending:{itemIndex?:number;reason?:string}[];toCheck:{itemIndex:number;reason?:string;value:number}[]}{
  const view=readEstimate(r);
  if(!view||r.form?.kind==='digital')return {pending:[],toCheck:[]};
  const freight=view.lines.filter(l=>l.kind==='freight');
  if(view.format==='legacy')return {pending:freight.filter(l=>l.value===null&&l.origin==='pending').map(l=>({reason:l.reason})),toCheck:[]};
  const pending:{itemIndex?:number;reason?:string}[]=[],toCheck:{itemIndex:number;reason?:string;value:number}[]=[];
  r.items.forEach((item,i)=>{
    const l=freight.find(l=>l.itemIndex===i);
    if(!l){if(!item.subscription)pending.push({itemIndex:i,reason:'Frete ainda não calculado para este item.'});return}
    if(l.origin==='to_check'&&l.value!==null)toCheck.push({itemIndex:i,reason:l.reason,value:l.value});
    else if(l.value===null&&l.origin==='pending')pending.push({itemIndex:i,reason:l.reason});
  });
  return {pending,toCheck};
}
// icmsEnabled (ticket 08): com a chave do ICMS ligada, o ICMS também precisa estar resolvido.
export function estimateSendBlockMessage(r:Pick<Purchase,'items'|'estimate'|'form'>,icmsEnabled=false){
  const base=estimatePendingMessage(r)?.replace(/ antes de enviar à Diretoria Geral\.$/,'');
  const {pending,toCheck}=estimateFreightIssues(r),icms=estimateIcmsIssues(r,icmsEnabled);
  const n=pending.length,c=toCheck.length,ni=icms.pending.length,ci=icms.toCheck.length;
  const parts=[base,n&&`Há frete pendente em ${n===1?'1 item':n+' itens'}. Informe o frete`,c&&`Há ${c===1?'1 frete':c+' fretes'} a conferir. Aceite ou substitua o frete`,
    ni&&`Há ICMS pendente em ${ni===1?'1 item':ni+' itens'}. Informe a UF de origem ou o valor do ICMS`,ci&&`Há ${ci===1?'1 ICMS':ci+' ICMS'} a conferir. Aceite ou substitua o ICMS`].filter(Boolean);
  return parts.length?parts.join('. ')+' antes de enviar à Diretoria Geral.':undefined;
}
// Composição da estimativa para a Diretoria Administrativa e a Diretoria Geral (ticket 06):
// produtos, frete e total geral separados. O total geral é o da estimativa (produtos + frete),
// e o frete é somado uma única vez.
// Ticket 08: o ICMS estimado entra como terceira parcela, também somada uma vez.
export function estimateComposition(r:Pick<Purchase,'items'|'estimate'>){
  const view=readEstimate(r);
  if(!view)return undefined;
  const freight=estimateFreight(view),icms=estimateIcms(view);
  return {products:cents(estimateLinesTotal(view.lines,r.items)-freight-icms-(view.orderDiscount??0)),freight,icms,total:view.total};
}

// Frete manual na revisão (ticket 06): valor da linha de frete do item, com fonte ou
// justificativa. Vale para frete pendente, a conferir ou manual a corrigir.
export type EstimateFreightEntry={itemIndex:number;value:number;sourceName:string;sourceUrl?:string};
export function fillEstimateFreight(r:Pick<Purchase,'items'|'estimate'|'form'>,entries:EstimateFreightEntry[],actor:string,now:string,policy:FreightPolicy):{estimate:Estimate;edits:EstimateEdit[]}{
  const e=r.estimate;
  if(!e||!Array.isArray(e.lines))throw new EstimateEditError('O frete por item vale para estimativas por item. Registre a estimativa completa.',409);
  let lines=withFreightLines(e.lines,r.items,policy);const edits:EstimateEdit[]=[];
  for(const entry of entries){
    const item=r.items[entry.itemIndex];
    if(!item)throw new EstimateEditError('Item inexistente nesta solicitação.');
    const at=lines.findIndex(l=>l.kind==='freight'&&l.itemIndex===entry.itemIndex),previous=lines[at];
    if(!previous||previous.origin==='not_applicable')throw new EstimateEditError(previous?.origin==='not_applicable'?`Frete não se aplica a ${item.name}.`:`O frete de ${item.name} já foi aceito e permanece.`,409);
    const line:EstimateLine={kind:'freight',itemIndex:entry.itemIndex,value:cents(entry.value),origin:'manual',sourceName:entry.sourceName,...(entry.sourceUrl?{sourceUrl:entry.sourceUrl}:{}),author:actor,at:now};
    lines=[...lines];lines[at]=line;
    edits.push({itemIndex:entry.itemIndex,actor,at:now,previous,line,kind:'freight',action:'fill'});
  }
  return {estimate:estimateFromLines(lines,r.items,{markupPercent:e.markupPercent,orderDiscount:e.orderDiscount,notes:e.notes,recordedAt:e.recordedAt,method:e.method},policy),edits};
}
export function acceptEstimateFreight(r:Pick<Purchase,'items'|'estimate'|'form'>,itemIndex:number,actor:string,now:string,policy:FreightPolicy):{estimate:Estimate;edit:EstimateEdit}{
  const e=r.estimate;
  if(!e||!Array.isArray(e.lines))throw new EstimateEditError('O aceite vale para estimativas por item.',409);
  if(!r.items[itemIndex])throw new EstimateEditError('Item inexistente nesta solicitação.');
  const lines=withFreightLines(e.lines,r.items,policy),at=lines.findIndex(l=>l.kind==='freight'&&l.itemIndex===itemIndex),previous=lines[at];
  if(!previous||previous.origin!=='to_check'||previous.value===null)throw new EstimateEditError(`${r.items[itemIndex].name} não tem frete a conferir para aceitar.`,409);
  const line:EstimateLine={...previous,origin:'accepted',author:actor,at:now};
  lines[at]=line;
  return {estimate:estimateFromLines(lines,r.items,{markupPercent:e.markupPercent,orderDiscount:e.orderDiscount,notes:e.notes,recordedAt:e.recordedAt,method:e.method},policy),edit:{itemIndex,actor,at:now,previous,line,kind:'freight',action:'accept'}};
}
// Recalcula as linhas de frete pelo percentual atual (frete manual e aceito permanecem).
export function applyFreightPercent(r:Pick<Purchase,'items'|'estimate'|'form'>,actor:string,now:string,policy:FreightPolicy):{estimate:Estimate;edits:EstimateEdit[]}{
  const e=r.estimate;
  if(!e||!Array.isArray(e.lines))throw new EstimateEditError('O frete por percentual vale para estimativas por item. Informe o frete na estimativa completa.',409);
  if(typeof policy.percent!=='number'&&!policy.digital)throw new EstimateEditError(freightNoPercentReason,409);
  const lines=withFreightLines(e.lines,r.items,policy).map(l=>l.kind==='freight'&&l.author==='Sistema'&&!e.lines!.includes(l)?{...l,at:now}:l);
  const edits:EstimateEdit[]=lines.filter(l=>l.kind==='freight'&&!e.lines!.includes(l)&&l.itemIndex!==undefined).map(l=>({itemIndex:l.itemIndex!,actor,at:now,previous:e.lines!.find(p=>p.kind==='freight'&&p.itemIndex===l.itemIndex)||{kind:'freight',itemIndex:l.itemIndex,value:null,origin:'pending',at:e.recordedAt},line:l,kind:'freight',action:'freight_percent'}));
  if(!edits.length)throw new EstimateEditError('O frete já está calculado pelo percentual atual.',409);
  return {estimate:estimateFromLines(withIcmsLines(lines,r.items,policy),r.items,{markupPercent:e.markupPercent,orderDiscount:e.orderDiscount,notes:e.notes,recordedAt:e.recordedAt,method:e.method}),edits};
}

// ICMS estimado (E1, ticket 08; ADR 0003). Premissa do usuário: a escola paga a diferença de
// alíquota (DIFAL) nas compras de outro estado. Por item: (interna AM − interestadual da UF de
// origem, ou da exceção escolhida) × (subtotal do produto + frete do item), pela tabela
// vigente do Master; nunca negativo. Loja do AM: não se aplica (ICMS já no preço). Assinatura
// digital: não se aplica (serviço digital, sem DIFAL de mercadoria). Chave desligada: linha
// aguardando contador, que não bloqueia o envio. Origem não identificada ou alíquota da UF
// ausente: a conferir sem valor (a Diretoria Administrativa informa a UF ou o valor). UF
// comprovada pela página: automático; UF da pesquisa sem trecho: a conferir com valor.
// ICMS manual (valor) permanece; UF manual e aceite permanecem enquanto produto, frete,
// tabela e alíquota não mudam — se mudarem, a linha é recalculada e volta a ser a conferir.
export const icmsDisabledReason='Cálculo do ICMS desligado pelo Master até a confirmação do contador.';
export const icmsNoOriginReason='Estado de origem da loja não identificado pela pesquisa. Informe a UF de origem ou o valor do ICMS.';
export const estimateIcms=(v:EstimateView)=>estimateIcmsSuspended?0:cents(v.lines.reduce((s,l)=>l.kind==='icms'&&l.value!==null?s+l.value:s,0));
type IcmsCalc={line?:EstimateLine;error?:string};
function icmsCalc(i:number,item:Pick<Item,'quantity'>,lines:EstimateLine[],table:IcmsTable|undefined,uf:Uf,source:'research'|'manual',exception?:string):IcmsCalc{
  const product=lines.find(l=>l.kind==='product'&&l.itemIndex===i),freight=lines.find(l=>l.kind==='freight'&&l.itemIndex===i);
  const base={kind:'icms' as const,itemIndex:i,originState:uf,originStateSource:source};
  if(!table)return {error:'Tabela de ICMS vigente não cadastrada pelo Master.'};
  if(!product||product.value===null)return {error:'ICMS aguardando o preço do produto.'};
  if(freight&&freight.value===null&&freight.origin!=='not_applicable')return {error:'ICMS aguardando o frete do item.'};
  if(uf==='AM')return {line:{...base,value:null,origin:'not_applicable',reason:'Loja do Amazonas: ICMS já incluído no preço.',icmsTableFrom:table.validFrom,at:''}};
  const ex=exception?table.exceptions?.find(x=>x.label===exception):undefined;
  if(exception&&!ex)return {error:`Exceção "${exception}" não cadastrada na tabela de ICMS vigente.`};
  const inter=ex?ex.rate:table.interstate[uf];
  if(typeof inter!=='number')return {error:`Alíquota interestadual de ${uf} não cadastrada na tabela de ICMS vigente.`};
  const rate=Math.max(0,Math.round((table.internalRate-inter)*100)/100),basis=cents(item.quantity*product.value+(freight?.value??0));
  return {line:{...base,value:cents(basis*rate/100),origin:'automatic',...(ex?{icmsException:ex.label}:{}),icmsInternalRate:table.internalRate,icmsInterstateRate:inter,icmsRate:rate,icmsBasis:basis,icmsTableFrom:table.validFrom,sourceName:'Tabela de ICMS do Master',
    reason:`DIFAL estimado: ${icmsRateLabel(table.internalRate)} (interna AM) − ${icmsRateLabel(inter)} (${ex?ex.label:'interestadual '+uf}) = ${icmsRateLabel(rate)} sobre produto + frete; tabela vigente desde ${table.validFrom.split('-').reverse().join('/')}.`,at:''}};
}
const sameIcms=(a:EstimateLine,b:EstimateLine)=>['value','originState','icmsException','icmsRate','icmsBasis','icmsTableFrom','icmsInternalRate','icmsInterstateRate'].every(k=>(a as Record<string,unknown>)[k]===(b as Record<string,unknown>)[k]);
export function withIcmsLines(lines:EstimateLine[],items:Pick<Item,'quantity'|'subscription'>[],policy:FreightPolicy):EstimateLine[]{
  const icms=policy.icms;
  if(!icms)return lines;
  const at=lines.reduce((m,l)=>l.at>m?l.at:m,'');
  const out=lines.filter(l=>!(l.kind==='icms'&&(l.itemIndex===undefined||!items[l.itemIndex])));
  items.forEach((item,i)=>{
    const k=out.findIndex(l=>l.kind==='icms'&&l.itemIndex===i),current=k<0?undefined:out[k];
    if(estimateIcmsSuspended && current)return;
    const product=out.find(l=>l.kind==='product'&&l.itemIndex===i);
    const manualUf=current?.originStateSource==='manual'&&isUf(current.originState)?current.originState:undefined;
    const uf=manualUf||(current?.purchaseScope==='outside'&&product?.originState==='AM'?undefined:product?.value!=null&&isUf(product.originState)?product.originState:undefined);
    const carry:Partial<EstimateLine>=manualUf?{originState:manualUf,originStateSource:'manual',...(current?.icmsException?{icmsException:current.icmsException}:{})}:{};
    let next:EstimateLine;
    if(policy.digital||item.subscription)next={kind:'icms',itemIndex:i,value:null,origin:'not_applicable',reason:'Assinatura digital: serviço digital, sem DIFAL de mercadoria — ICMS não se aplica.',author:'Sistema',at};
    else if(current?.purchaseScope==='local')return;
    else if(current?.origin==='manual'&&current.icmsRate===undefined&&current.value!==null)return;
    else if(!icms.enabled)next={kind:'icms',itemIndex:i,value:null,origin:'awaiting_accountant',reason:icmsDisabledReason,...carry,author:'Sistema',at};
    else if(!uf)next={kind:'icms',itemIndex:i,value:null,origin:icms.table&&product?.value!=null?'to_check':'pending',reason:icms.table?(product?.value!=null?icmsNoOriginReason:'ICMS aguardando o preço do produto.'):'Tabela de ICMS vigente não cadastrada pelo Master.',author:'Sistema',at};
    else{
      const source=manualUf?'manual':'research',calc=icmsCalc(i,item,out,icms.table,uf,source,manualUf?current?.icmsException:undefined);
      if(!calc.line)next={kind:'icms',itemIndex:i,value:null,origin:/não cadastrada/.test(calc.error!)&&icms.table?'to_check':'pending',reason:calc.error,originState:uf,originStateSource:source,...(manualUf&&current?.icmsException?{icmsException:current.icmsException}:{}),author:'Sistema',at};
      else{
        const computed={...calc.line,author:'Sistema',at};
        // UF manual, aceite e comprovado permanecem enquanto o cálculo é o mesmo.
        if(current&&current.originState===uf&&sameIcms(current,computed)&&(['manual','accepted'].includes(current.origin)||manualUf&&current.origin==='to_check'||current.origin==='not_applicable'&&uf==='AM'))return;
        if(computed.origin==='not_applicable')next=computed;
        else if(manualUf)next={...computed,origin:'to_check',reason:`Recalculado após mudança no produto, no frete ou na tabela de ICMS (UF ${uf} informada${current?.author&&current.author!=='Sistema'?' por '+current.author:''}). `+computed.reason};
        else if(product?.originStateVerified)next={...computed,reason:`Origem ${uf} (${brazilStates[uf]}) comprovada pela página. `+computed.reason};
        else next={...computed,origin:'to_check',reason:`Origem ${uf} identificada pela pesquisa, sem trecho da página que a comprove. `+computed.reason};
      }
    }
    if(current?.purchaseScope==='outside')next.purchaseScope='outside';
    if(current&&JSON.stringify({...current,at:''})===JSON.stringify({...next,at:''}))return;
    if(k<0)out.push(next);else out[k]=next;
  });
  return out;
}
// Envio à Diretoria Geral (ticket 08): só com a chave ligada, todo item (exceto assinatura)
// precisa de ICMS automático, aceito, manual ou não se aplica. Estimativa por item sem linha
// de ICMS do item conta como pendente; o formato antigo (sem linhas) não tem ICMS por item e
// não passa a exigi-lo. A decisão da DG em pedidos já enviados não usa esta regra.
export function estimateIcmsIssues(r:Pick<Purchase,'items'|'estimate'|'form'>,icmsEnabled:boolean):{pending:{itemIndex:number;reason?:string}[];toCheck:{itemIndex:number;reason?:string;value:number}[]}{
  const view=readEstimate(r);
  if(estimateIcmsSuspended||!icmsEnabled||!view||view.format==='legacy'||r.form?.kind==='digital')return {pending:[],toCheck:[]};
  const pending:{itemIndex:number;reason?:string}[]=[],toCheck:{itemIndex:number;reason?:string;value:number}[]=[];
  r.items.forEach((item,i)=>{
    if(item.subscription)return;
    const l=view.lines.find(l=>l.kind==='icms'&&l.itemIndex===i);
    if(!l)pending.push({itemIndex:i,reason:'ICMS ainda não calculado para este item. Calcule pela tabela vigente.'});
    else if(l.origin==='awaiting_accountant')pending.push({itemIndex:i,reason:'ICMS registrado com o cálculo desligado. Calcule pela tabela vigente.'});
    else if(l.origin==='to_check'&&l.value!==null)toCheck.push({itemIndex:i,reason:l.reason,value:l.value});
    else if(l.value===null&&l.origin!=='not_applicable')pending.push({itemIndex:i,reason:l.reason});
  });
  return {pending,toCheck};
}
// ICMS na revisão: UF de origem informada (o Site aplica a tabela vigente; AM = não se aplica)
// ou valor manual com justificativa. Vale para ICMS pendente, a conferir, manual ou de loja do
// AM a corrigir; o ICMS comprovado e o aceito permanecem. Exige a chave ligada.
export type EstimateIcmsEntry={itemIndex:number;purchaseScope:'local'|'outside'}|{itemIndex:number;uf:string;exception?:string}|{itemIndex:number;value:number;sourceName:string};
const icmsEditable=(l:EstimateLine)=>estimateEditableOrigins.includes(l.origin)||l.origin==='not_applicable'&&!!l.originState;
export function fillEstimateIcms(r:Pick<Purchase,'items'|'estimate'|'form'>,entries:EstimateIcmsEntry[],actor:string,now:string,policy:FreightPolicy):{estimate:Estimate;edits:EstimateEdit[]}{
  const e=r.estimate;
  if(!e||!Array.isArray(e.lines))throw new EstimateEditError('O ICMS por item vale para estimativas por item.',409);
  if(!policy.icms?.enabled&&entries.some(entry=>!('purchaseScope' in entry)))throw new EstimateEditError(icmsDisabledReason,409);
  let lines=estimateFromLines(e.lines,r.items,{markupPercent:e.markupPercent,orderDiscount:e.orderDiscount,notes:e.notes,recordedAt:e.recordedAt,method:e.method},policy).lines!;const edits:EstimateEdit[]=[];
  for(const entry of entries){
    const item=r.items[entry.itemIndex];
    if(!item)throw new EstimateEditError('Item inexistente nesta solicitação.');
    const at=lines.findIndex(l=>l.kind==='icms'&&l.itemIndex===entry.itemIndex),previous=lines[at];
    if(!previous||item.subscription||r.form?.kind==='digital'||(!('purchaseScope' in entry)&&!icmsEditable(previous)))throw new EstimateEditError(previous?.origin==='not_applicable'?`ICMS não se aplica a ${item.name}.`:`O ICMS de ${item.name} já foi aceito ou comprovado e permanece.`,409);
    let line:EstimateLine;
    if('purchaseScope' in entry){
      const local=entry.purchaseScope==='local';
      line={kind:'icms',itemIndex:entry.itemIndex,purchaseScope:entry.purchaseScope,value:null,
        origin:local?'not_applicable':policy.icms?.enabled?'pending':'awaiting_accountant',
        ...(local?{originState:'AM',originStateSource:'manual'} as const:{}),
        reason:local?'Compra prevista no Amazonas. DIFAL não se aplica.':'Compra prevista fora do Amazonas.',author:actor,at:now};
    }else if('uf' in entry){
      if(!isUf(entry.uf))throw new EstimateEditError('UF de origem inválida.');
      const calc=icmsCalc(entry.itemIndex,item,lines,policy.icms?.table,entry.uf,'manual',entry.exception||undefined);
      if(!calc.line)throw new EstimateEditError(calc.error!,409);
      line={...calc.line,origin:calc.line.origin==='not_applicable'?'not_applicable':'manual',author:actor,at:now};
    }else line={kind:'icms',itemIndex:entry.itemIndex,value:cents(entry.value),origin:'manual',sourceName:entry.sourceName,reason:'ICMS informado manualmente.',author:actor,at:now};
    lines=[...lines];lines[at]=line;
    edits.push({itemIndex:entry.itemIndex,actor,at:now,previous,line,kind:'icms',action:'fill'});
  }
  return {estimate:estimateFromLines(lines,r.items,{markupPercent:e.markupPercent,orderDiscount:e.orderDiscount,notes:e.notes,recordedAt:e.recordedAt,method:e.method},policy),edits};
}
export function acceptEstimateIcms(r:Pick<Purchase,'items'|'estimate'|'form'>,itemIndex:number,actor:string,now:string,policy:FreightPolicy):{estimate:Estimate;edit:EstimateEdit}{
  const e=r.estimate;
  if(!e||!Array.isArray(e.lines))throw new EstimateEditError('O aceite vale para estimativas por item.',409);
  if(!r.items[itemIndex])throw new EstimateEditError('Item inexistente nesta solicitação.');
  const lines=estimateFromLines(e.lines,r.items,{markupPercent:e.markupPercent,orderDiscount:e.orderDiscount,notes:e.notes,recordedAt:e.recordedAt,method:e.method},policy).lines!,at=lines.findIndex(l=>l.kind==='icms'&&l.itemIndex===itemIndex),previous=lines[at];
  if(!previous||previous.origin!=='to_check'||previous.value===null)throw new EstimateEditError(`${r.items[itemIndex].name} não tem ICMS a conferir para aceitar.`,409);
  const line:EstimateLine={...previous,origin:'accepted',author:actor,at:now};
  lines[at]=line;
  return {estimate:estimateFromLines(lines,r.items,{markupPercent:e.markupPercent,orderDiscount:e.orderDiscount,notes:e.notes,recordedAt:e.recordedAt,method:e.method},policy),edit:{itemIndex,actor,at:now,previous,line,kind:'icms',action:'accept'}};
}
// Recalcula as linhas de ICMS pela chave e pela tabela vigente (usada quando a chave foi
// ligada ou a tabela mudou depois da estimativa). ICMS manual permanece.
export function applyIcmsTable(r:Pick<Purchase,'items'|'estimate'|'form'>,actor:string,now:string,policy:FreightPolicy):{estimate:Estimate;edits:EstimateEdit[]}{
  const e=r.estimate;
  if(!e||!Array.isArray(e.lines))throw new EstimateEditError('O ICMS por item vale para estimativas por item.',409);
  if(!policy.icms?.enabled)throw new EstimateEditError(icmsDisabledReason,409);
  const lines=withIcmsLines(e.lines,r.items,policy).map(l=>l.kind==='icms'&&!e.lines!.includes(l)?{...l,at:now}:l);
  const edits:EstimateEdit[]=lines.filter(l=>l.kind==='icms'&&!e.lines!.includes(l)&&l.itemIndex!==undefined).map(l=>({itemIndex:l.itemIndex!,actor,at:now,previous:e.lines!.find(p=>p.kind==='icms'&&p.itemIndex===l.itemIndex)||{kind:'icms',itemIndex:l.itemIndex,value:null,origin:'pending',at:e.recordedAt},line:l,kind:'icms',action:'icms_table'}));
  if(!edits.length)throw new EstimateEditError('O ICMS já está calculado pela tabela vigente.',409);
  return {estimate:estimateFromLines(lines,r.items,{markupPercent:e.markupPercent,orderDiscount:e.orderDiscount,notes:e.notes,recordedAt:e.recordedAt,method:e.method}),edits};
}
