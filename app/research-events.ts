import {z} from 'zod';
import {researchSites} from './estimate-criteria';
import {isShoppingMerchantLink,shoppingCodes,shoppingOrigin,shoppingSite} from '../integrations/openclaw/shopping-trace.mjs';

export const researchStageLabels={
  execution:'Execução',search:'Busca',open:'Abertura do anúncio',
  validation:'Validação dos requisitos',price:'Leitura do preço',freight:'Consulta do frete',
} as const;
export const researchCodeLabels={
  started:'Iniciada',found:'Dados encontrados',empty:'A loja informou que não há resultados',
  unavailable:'Consulta indisponível',blocked:'Acesso bloqueado pela loja',timeout:'Tempo de execução esgotado',
  incompatible:'Produto incompatível com os requisitos',unconfirmed:'Sem comprovação suficiente',
  not_shown:'Não informado na página consultada',verified:'Comprovado',failed:'Falha interna',
  completed:'Resultado recebido',unsafe_destination:'Destino recusado pela validação do link',
  unauthorized:'Nenhuma loja autorizada para abrir os resultados',duplicate:'Ficha já consultada na busca direta',
  different_volume:'Volume diferente do exigido ou sem confirmação na ficha',
  unconfirmed_total:'Preço total em BRL do produto principal sem comprovação',
  unconfirmed_packaging:'Unidade ou quantidade da embalagem sem comprovação',
} as const;
export const researchStepLabels={initial:'consulta inicial',reformulated:'consulta reformulada',category:'navegação por categoria/filtro'} as const;
const stage=z.enum(['execution','search','open','validation','price','freight']);
const code=z.enum(['started','found','empty','unavailable','blocked','timeout','incompatible','unconfirmed','not_shown','verified','failed','completed','unsafe_destination','unauthorized','duplicate','different_volume','unconfirmed_total','unconfirmed_packaging']);
// Shopping may include a canonical merchant path. Diagnostics carry no free text or provider payload.
export const researchObservationSchema=z.object({
  at:z.string().datetime(),round:z.enum(['exact','similar','system']),store:z.enum(researchSites).optional(),
  stage,code,origin:z.literal(shoppingOrigin).optional(),url:z.string().max(2000).optional(),
  // Store-search query, already reduced to words of the administrative criteria (no URL, operator or page text).
  query:z.string().trim().min(1).max(120).regex(/^[\p{L}\p{N}]+(?:[ ,.]+[\p{L}\p{N}]+)*$/u).optional(),
  step:z.enum(['initial','reformulated','category']).optional(),
}).strict().refine(e=>!shoppingCodes.includes(e.code)||e.origin===shoppingOrigin, 'Código de diagnóstico exclusivo do Google Shopping.')
.refine(e=>!e.url||(e.origin===shoppingOrigin&&e.code!=='unsafe_destination'&&isShoppingMerchantLink(e.url,e.store)),
  'Link de diagnóstico fora da loja autorizada.');
export type ResearchObservation=z.infer<typeof researchObservationSchema>;
export type ResearchEvent=ResearchObservation&{id:string;attempt:number};

const criteriaWords=(criteria?:{searchName?:string;brandModel?:string;minimumRequirements?:string;authorizedSites?:readonly string[]})=>
  new Set([criteria?.searchName,criteria?.brandModel,criteria?.minimumRequirements]
    .flatMap(text=>String(text??'').match(/[\p{L}\p{N},.]+/gu)??[]).map(word=>word.toLocaleLowerCase('pt-BR')));

/** Keeps a search query only when every word comes from the job criteria; otherwise drops the query. */
export function sanitizeResearchObservation(event:ResearchObservation,criteria?:Parameters<typeof criteriaWords>[0]):ResearchObservation|undefined{
  if(event.origin===shoppingOrigin&&!criteria?.authorizedSites?.includes(shoppingSite))return undefined;
  const {query,step,...rest}=event;
  if(event.stage!=='search')return rest;
  const words=criteriaWords(criteria);
  const keep=query&&(query.match(/[\p{L}\p{N},.]+/gu)??[]).every(word=>words.has(word.toLocaleLowerCase('pt-BR')));
  return {...rest,...(keep?{query}:{}),...(step?{step}:{})};
}
