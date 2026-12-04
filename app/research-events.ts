import {z} from 'zod';
import {researchSites} from './estimate-criteria';

export const researchStageLabels={
  execution:'Execução',search:'Busca',open:'Abertura do anúncio',
  validation:'Validação dos requisitos',price:'Leitura do preço',freight:'Consulta do frete',
} as const;
export const researchCodeLabels={
  started:'Iniciada',found:'Dados encontrados',empty:'A loja informou que não há resultados',
  unavailable:'Consulta indisponível',blocked:'Acesso bloqueado pela loja',timeout:'Tempo de execução esgotado',
  incompatible:'Produto incompatível com os requisitos',unconfirmed:'Sem comprovação suficiente',
  not_shown:'Não informado na página consultada',verified:'Comprovado',failed:'Falha interna',
  completed:'Resultado recebido',
} as const;
const stage=z.enum(['execution','search','open','validation','price','freight']);
const code=z.enum(['started','found','empty','unavailable','blocked','timeout','incompatible','unconfirmed','not_shown','verified','failed','completed']);
// Wire diagnostics have no free text, URL, external identifiers or copies of provider responses.
export const researchObservationSchema=z.object({
  at:z.string().datetime(),round:z.enum(['exact','similar','system']),store:z.enum(researchSites).optional(),
  stage,code,
}).strict();
export type ResearchObservation=z.infer<typeof researchObservationSchema>;
export type ResearchEvent=ResearchObservation&{id:string;attempt:number};
