import {z} from 'zod';
import type {Item,Purchase} from './model';
import type {IntegrationJob} from './integration-model';

export const researchSites = ['infostore.com.br','truedata.com.br','lojasqueiroz.com.br','cocil.com.br','tecmasternet.com','mercadolivre.com.br','amazon.com.br','maps','google','disbralam.com.br','google-shopping'] as const;
export const researchSiteLabels = ['Infostore','Truedata','Queiroz','Cocil','Tecmasternet','Mercado Livre','Amazon','Google Maps','Google Search','Disbral','Google Shopping'];
export const estimateCriteriaSchema=z.object({
 authorizedSites:z.array(z.enum(researchSites)).min(1,'Marque pelo menos um site autorizado.').optional(),
 searchName:z.string().trim().min(2).max(300),
 minimumRequirements:z.string().trim().min(3,'Informe os requisitos mínimos.').max(2000),
 allowSimilar:z.boolean(),brandPolicy:z.enum(['required','reference']),brandModel:z.string().trim().max(300),
}).strict();
export type EstimateCriteria=z.infer<typeof estimateCriteriaSchema>;
export type SavedEstimateCriteria=EstimateCriteria&{revision:string;actor:string;at:string;sourceItem:Item};
type ResearchSite = typeof researchSites[number];
export function suggestedSites(item:Item):ResearchSite[]{
 const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const category=normalize(item.category??'');
 const product=normalize([item.name,item.spec,item.brand,category].filter(Boolean).join(' '));
 if (/\b(tintas?|cartuchos?|toners?)\b/.test(product)&&/epson|impressor|impressao|cartucho|toner/.test(product))return ['tecmasternet.com'];
 if (/papelaria|expediente|material de escritorio/.test(category))return ['disbralam.com.br','mercadolivre.com.br','amazon.com.br'];
 if (/informatica|tecnologia|computador|periferico/.test(category))return ['infostore.com.br','truedata.com.br'];
 if (/limpeza|higiene|descartave/.test(category)||/\bdispenser\b/.test(product))return ['lojasqueiroz.com.br','cocil.com.br','mercadolivre.com.br','amazon.com.br'];
 return ['mercadolivre.com.br','amazon.com.br'];
}
export function defaultEstimateCriteria(item:Item):EstimateCriteria{
 return {authorizedSites:suggestedSites(item),searchName:item.name,minimumRequirements:item.spec||item.name,allowSimilar:false,brandPolicy:item.brand?'required':'reference',brandModel:item.brand||''};
}
export function savedItemCriteria(request:Pick<Purchase,'items'|'estimateCriteria'>,index:number){
 const saved=request.estimateCriteria?.[index];
 return saved&&JSON.stringify(saved.sourceItem)===JSON.stringify(request.items[index])?saved:undefined;
}
export function itemResearchTarget(item:Item,criteria?:EstimateCriteria):Item{
 if(!criteria)return item;
 const brand=criteria.brandPolicy==='required'?criteria.brandModel:undefined;
 return {...item,name:criteria.allowSimilar?criteria.searchName:item.name,brand:criteria.allowSimilar?brand:item.brand,spec:[criteria.allowSimilar?'':item.spec,criteria.minimumRequirements,brand?`Marca/modelo obrigatório: ${brand}`:''].filter(Boolean).join('\n')};
}
export function isCurrentEstimateJob(request:Pick<Purchase,'id'|'items'|'estimateRevision'|'estimateCriteria'>,job:IntegrationJob){
 const index=job.itemIndex??0;
 return job.requestId===request.id&&job.type==='estimate_search'&&(job.estimateRevision||'')===(request.estimateRevision||'')&&JSON.stringify(job.item)===JSON.stringify(request.items[index])&&(job.researchCriteria?.revision||'')===(savedItemCriteria(request,index)?.revision||'');
}
