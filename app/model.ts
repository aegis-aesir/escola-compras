import {personalizeQuotationTemplate} from '../integrations/openclaw/quotation-template.mjs';
import type {RequestDraft,RequestDraftValues} from './request-draft';
import { z } from 'zod';
import type {SavedEstimateCriteria} from './estimate-criteria';
import type {EstimateLine} from './estimate-lines';
import type {IcmsTable} from './estimate-icms';
import type { IntegrationSnapshot } from './integration-model';
import {subscriptionSchema,budgetAmountSchema, type BudgetForm, type ManagementData} from './budget';
import type { BudgetRecord } from './budget-month';
import {quoteMetadataSchema} from './quote-comparison';
export const sectors = ['Pedagógico', 'Secretaria', 'Administrativo', 'Financeiro', 'Manutenção', 'Limpeza', 'Cozinha', 'Tecnologia'];
export const stages = {correction:'Com pendência',deferred:'Adiado',estimating:'Estimativa automática em andamento',admin_review:'Análise administrativa',general_review:'Aprovação da necessidade · DG',quoting:'Cotação local · Manaus',national:'Busca nacional',execution:'Execução administrativa',ordered:'Pedido realizado',received:'Recebido',rejected:'Não aprovado',pending:'Aguardando análise',approved:'Compra aprovada (fluxo anterior)'};
export const displayStages = {...stages, conference_complete:'Conferida pela ADM', quantity_review:'Revisar quantidades', estimate_done:'Estimativa executada'};
export type Stage = keyof typeof stages;
export const categorySchema=z.string().trim().min(2).max(100).refine(v=>!/[;,]/.test(v),'Informe uma categoria por item.');
export const itemSchema = z.object({name:z.string().trim().min(2).max(160),quantity:z.number().int("Informe uma quantidade inteira").positive().max(100000),unit:z.string().trim().min(1).max(30),spec:z.string().trim().max(500),category:categorySchema.optional(),brand:z.string().trim().max(160).optional(),estimatedUnitPrice:budgetAmountSchema.optional(),subscription:subscriptionSchema.optional()});
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Data inválida');
export const requestSchema = z.object({title:z.string().trim().min(3).max(140),department:z.string().trim().min(2).max(80),priority:z.enum(['Normal','Alta','Urgente','Essencial','Importante','Adiável','Emergencial']),neededBy:z.union([date,z.literal('')]).default(''),reason:z.string().trim().min(5).max(2000),items:z.array(itemSchema).min(1).max(50)});
export const supplierSchema = z.object({name:z.string().trim().min(2).max(150),category:z.string().trim().min(2).max(100),phone:z.string().regex(/^\+?[1-9]\d{9,14}$/,'Use o número com DDI e DDD, sem espaços'),contact:z.string().trim().max(100),scope:z.enum(['local','national']).default('local'),taxId:z.string().trim().max(30).optional(),email:z.string().trim().max(150).refine(v=>!v||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),'E-mail inválido').optional()});
const webUrl=z.string().url().max(2000).refine(v=>/^https?:\/\//i.test(v),'Use uma fonte HTTP ou HTTPS.');
export const estimateSchema=z.object({references:z.array(z.object({unitPrice:z.number().positive().max(10000000),sourceUrl:webUrl,sourceName:z.string().trim().min(2).max(150),researchedOn:date})).min(1).max(50),freight:z.number().nonnegative().max(1000000),freightKnown:z.boolean().optional(),notes:z.string().trim().min(5).max(2000)});
// Preenchimento por item na revisão da estimativa (E1, ticket 03): preço manual com fonte e link.
export const estimateItemSchema=z.object({unitDiscount:z.number().nonnegative().max(10000000).optional(),itemIndex:z.number().int().min(0).max(49),unitPrice:z.number().positive().max(10000000),sourceName:z.string().trim().min(2).max(150),localSource:z.boolean().optional(),sourceUrl:z.union([webUrl,z.literal('')]).default(''),researchedOn:date})
  .refine(entry=>entry.localSource||entry.sourceUrl,{path:['sourceUrl'],message:'Informe o link ou marque a consulta em loja local.'});
export const estimateItemsSchema=z.array(estimateItemSchema).min(1).max(50).refine(e=>new Set(e.map(x=>x.itemIndex)).size===e.length,'Informe cada item uma única vez.');
// action ausente: preço informado (ticket 03). research: nova busca pedida; research_result: resultado dela (ticket 04); accept: valor a conferir aceito (ticket 05).
// kind freight: linha de frete do item (ticket 06); freight_percent: frete recalculado pelo percentual.
// kind icms: linha de ICMS do item (ticket 08); icms_table: ICMS recalculado pela tabela vigente.
export type EstimateEdit={itemIndex:number;actor:string;at:string;previous:EstimateLine;line:EstimateLine;kind?:'product'|'freight'|'icms';action?:'fill'|'research'|'research_result'|'accept'|'freight_percent'|'icms_table'};
// Frete manual na revisão (ticket 06): valor da linha (zero aceito), com fonte ou justificativa.
export const estimateFreightItemsSchema=z.array(z.object({itemIndex:z.number().int().min(0).max(49),value:z.number().nonnegative().max(1000000),sourceName:z.string().trim().min(2,'Informe a fonte ou a justificativa do frete.').max(150),sourceUrl:webUrl.optional()})).min(1).max(50).refine(e=>new Set(e.map(x=>x.itemIndex)).size===e.length,'Informe cada item uma única vez.');
// ICMS na revisão (ticket 08): UF de origem do item (o Site aplica a tabela vigente, com
// exceção opcional) ou valor manual com justificativa.
export const estimateIcmsItemsSchema=z.array(z.union([
  z.object({itemIndex:z.number().int().min(0).max(49),purchaseScope:z.enum(['local','outside'])}),
  z.object({itemIndex:z.number().int().min(0).max(49),uf:z.string().regex(/^[A-Z]{2}$/,'Informe a UF de origem.'),exception:z.string().trim().max(80).optional()}),
  z.object({itemIndex:z.number().int().min(0).max(49),value:z.number().nonnegative().max(1000000),sourceName:z.string().trim().min(2,'Informe a fonte ou a justificativa do ICMS.').max(150)}),
])).min(1).max(50).refine(e=>new Set(e.map(x=>x.itemIndex)).size===e.length,'Informe cada item uma única vez.');
export const commercialSchema=z.object({researchedOn:date.optional(),responsible:z.string().trim().max(100).optional(),taxId:z.string().trim().max(30).optional(),email:z.string().trim().max(150).optional(),freightIncluded:z.enum(['Sim','Não','N/A']).optional(),warranty:z.string().trim().max(500).optional(),invoice:z.enum(['Sim','Não','N/A']).optional(),immediateAvailability:z.enum(['Sim','Não','N/A']).optional(),registration:z.enum(['Sim','Não','N/A']).optional(),notes:z.string().trim().max(2000).optional(),documentRef:z.string().trim().max(2000).optional(),priceRating:z.enum(['Favorável','Regular','Desfavorável']).optional(),qualityRating:z.enum(['Favorável','Regular','Desfavorável']).optional(),deliveryRating:z.enum(['Favorável','Regular','Desfavorável']).optional(),paymentRating:z.enum(['Favorável','Regular','Desfavorável']).optional(),warrantyRating:z.enum(['Favorável','Regular','Desfavorável']).optional(),historyRating:z.enum(['Favorável','Regular','Desfavorável']).optional()});
export const quoteSchema = z.object({supplierId:z.string().uuid(),prices:z.array(budgetAmountSchema).min(1).max(50),freight:z.number().nonnegative().max(1000000),deliveryDays:z.number().int().nonnegative().max(365),conditions:z.string().trim().min(2).max(1000),validUntil:date,otherExpenses:z.number().nonnegative().max(1000000).optional(),commercial:commercialSchema.optional(),...quoteMetadataSchema.shape});
export type Item = z.infer<typeof itemSchema>;
export type Supplier = z.infer<typeof supplierSchema> & {id:string;version:number;removed?:{at:string;by:string;reason:string};discovery?:{sourceUrl:string;researchedAt:string;reviewedAt:string;reviewedBy:string;jobId:string}};
export type Quote = z.infer<typeof quoteSchema> & {id:string;supplierName:string;createdAt:string;total:number|null;originalTotal?:number;comparisonReady?:boolean;archived?:{actor:string;at:string;reason:string};archiveHistory?:{action:'archive'|'restore';actor:string;at:string;reason:string}[]};
// lines: formato por item (app/estimate-lines.ts). Registros antigos não têm lines e são lidos por readEstimate.
export type Estimate=z.infer<typeof estimateSchema>&{total:number;recordedAt:string;method:'manual'|'automatic';freightKnown?:boolean;lines?:EstimateLine[]};
export type GeneralReturn={reason:string;actor:string;at:string};
export type GeneralReturnHistory=GeneralReturn&{previousAdminReview?:string;response?:string;resolvedBy?:string;resolvedAt?:string};
export type Purchase = z.infer<typeof requestSchema> & {estimateExecuted?:boolean;conferenceComplete?:boolean;pendingClarification?:boolean;quantityReviewNeeded?:boolean;deferredEdit?:{values:RequestDraftValues;actor:string;updatedAt:string};roundSubmittedAt?:string;roundHistory?:{at:string;actor:string;reason:string;month:string;previous:Omit<Purchase,'roundHistory'>}[];deferredDraftHistory?:RequestDraft[];estimateCriteria?:Record<string,SavedEstimateCriteria>;estimateEditHistory?:EstimateEdit[];estimateCriteriaHistory?:{itemIndex:number;actor:string;at:string;criteria:SavedEstimateCriteria;previous?:SavedEstimateCriteria;previousEstimate?:Estimate}[];reanalysisHistory?:{actor:string;at:string;reason:string;previous:Omit<Purchase,'reanalysisHistory'|'correctionHistory'|'reopeningHistory'>}[];archived?:{actor:string;at:string;reason:string};archiveHistory?:{action:'archive'|'restore';actor:string;at:string;reason:string}[];quoteHistory?:Quote[];reportingQuotes?:Pick<Quote,'validUntil'|'comparisonReady'|'comparable'|'total'|'archived'>[];reopeningHistory?:{at:string;actor:string;reason:string;previous:{decision?:string;needDecision?:{reason:string;actor:string;at:string};adminReview?:string;management?:ManagementData;estimate?:Estimate}}[];effectiveReferenceMonth?:string;estimateRevision?:string;form?:BudgetForm;management?:ManagementData;formDeclared?:{actor:string;at:string};returnForCorrection?:{reason:string;due:string;at:string;actor:string};correctionHistory?:{at:string;actor:string;reason:string;previous:unknown}[];generalReturn?:GeneralReturn;generalReturnHistory?:GeneralReturnHistory[];deferred?:{reason:string;at:string;actor:string;due?:string;draftId?:string;availableMonth?:string};reusedFrom?:{requestId:string;code:string;deferredAt:string};needDecision?:{quantities?:Record<string,number>;choice:'approve'|'partial'|'provisional'|'defer'|'reject';itemIndexes:number[];reason:string;conditions?:string;due?:string;actor:string;at:string};originalScope?:{items:Item[];form?:BudgetForm;estimate?:Estimate};id:string;code:string;authorId:string;authorName:string;status:Stage;quotes:Quote[];selectedQuoteId?:string;decision?:string;createdAt:string;updatedAt:string;version:number;estimate?:Estimate;adminReview?:string;generalApproval?:{actor:string;at:string;reason:string};localStartedAt?:string;localDeadline?:string;localAttempts?:{supplierId:string;supplierName:string;at:string;note:string;integrationJobId?:string}[];nationalReason?:string;executionNotes?:{at:string;actor:string;note:string}[]};
export type Member = {id:string;email:string;username?:string;name:string;role:'solicitante'|'administrativo'|'geral'|'admin'|'financeiro';department:string;version:number;active?:boolean;mustChangePassword?:boolean};
// freightPercent: configuração da estimativa pelo Master (E1, ticket 06), com histórico. schoolCep é
// legado (ticket 06): preservado nos dados e no histórico, sem uso; o CEP comercial é constante
// do sistema (app/school-destination.ts, ticket 07).
// icmsEnabled/icmsTables (ticket 08): chave do cálculo do ICMS (padrão desligada) e tabelas de
// alíquotas por vigência, somente pelo Master; as mudanças entram no mesmo histórico.
export type EstimateSettingsValue={schoolCep?:string;freightPercent?:number;icmsEnabled?:boolean;icmsTable?:IcmsTable};
export type EstimateSettingsChange={actor:string;at:string;previous:EstimateSettingsValue;next:EstimateSettingsValue};
export type Settings = {name:string;legalName:string;minQuotes:number;departments:string[];holidays?:string[];schoolCep?:string;freightPercent?:number;icmsEnabled?:boolean;icmsTables?:IcmsTable[];estimateSettingsHistory?:EstimateSettingsChange[]};
export const estimateSettingsSchema=z.object({freightPercent:z.number().min(0,'O percentual não pode ser negativo.').max(100,'O percentual deve ser de no máximo 100%.').refine(v=>Math.abs(v*100-Math.round(v*100))<1e-6,'Use até duas casas decimais.').optional()});
export type Activity = {id:string;entity:string;actor:string;action:string;at:string};
export type Snapshot = {budgetRecords?:BudgetRecord[];requests:Purchase[];suppliers:Supplier[];members:Member[];settings:Settings;activity:Activity[];integrations?:IntegrationSnapshot;me:{id:string;name:string;email:string;username?:string;role:Member['role'];department:string}};
export const money = (n:number)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n);
export const quoteTotal = (items:Item[], prices:number[],freight:number)=>Math.round((items.reduce((sum,item,i)=>sum+item.quantity*(prices[i]??0),0)+freight)*100)/100;
export function requestTimingLabel(r:Purchase){
 if(r.neededBy)return r.neededBy.split('-').reverse().join('/');
 const month=r.management?.referenceMonth||r.effectiveReferenceMonth||r.form?.fields.referenceMonth;
 return typeof month==='string'&&/^\d{4}-\d{2}$/.test(month)?'Após disponibilização do saldo · '+month.slice(5)+'/'+month.slice(0,4):'Sem data específica';
}
export function quotationMessageTemplate(r:Purchase){return `Olá, {{contato}}. Tudo bem?\nPode confirmar pra mim:\n${r.items.map(i=>`${i.quantity} ${i.unit.replace(/\.$/,'')} de ${i.name.replace(/\.$/,'')}.${i.spec?`\n${i.spec}`:''}${i.subscription?`\nPlano/licença: ${i.subscription.plan}; ciclo: ${i.subscription.cycle}; vigência: ${i.subscription.start} a ${i.subscription.end}; ${i.subscription.cycles} ciclo(s).`:''}`).join('\n')}\n\nRef.: ${r.code}`;}

export function quotationMessage(r:Purchase,s:Supplier){return personalizeQuotationTemplate(quotationMessageTemplate(r),s.contact||s.name);}
