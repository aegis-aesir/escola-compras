import {type Purchase, money} from './model';
import type {EstimateLine, EstimateView} from './estimate-lines';
import type {IntegrationJob} from './integration-model';
import {isCurrentEstimateJob} from './estimate-criteria';
import {estimateProgress} from './estimate-progress';
import {researchStageLabels, researchCodeLabels, researchStepLabels} from './research-events';

const manaus=(stamp:string)=>new Date(stamp).toLocaleString('pt-BR',{timeZone:'America/Manaus'});
const amount=(value:number|null|undefined)=>value==null?'Não informado':money(value);
const origin:Record<EstimateLine['origin'],string>={
  automatic:'Pesquisado',to_check:'A conferir',accepted:'Conferido pela ADM',manual:'Informado manualmente',
  pending:'Pendente',not_applicable:'Não se aplica',awaiting_accountant:'Aguardando contador',
};

function JobDetails({job,current}:{job:IntegrationJob;current:boolean}){
  const events=job.researchEvents??[];
  return <section className="estimate-job">
    <h5>{current?'Execução atual':'Execução anterior'} · {manaus(job.createdAt)}</h5>
    {!events.length&&<p>Detalhamento por loja indisponível nesta pesquisa.</p>}
    {events.length>0&&<ol>{events.map(event=><li key={event.id}>
      <time dateTime={event.at}>{manaus(event.at)}</time> · tentativa {event.attempt}
      {event.origin==='google_shopping'&&<> · Google Shopping</>}
      {event.store&&<> · {event.store}</>} · {researchStageLabels[event.stage]} · {event.origin==='google_shopping'&&event.code==='empty'?'Consulta concluída sem resultados':researchCodeLabels[event.code]}
      {event.url&&<> · <a href={event.url} target="_blank" rel="noopener noreferrer">Ficha pública ↗</a></>}
      {event.round!=='system'&&<> · {event.round==='similar'?'equivalentes':'produto exato'}</>}
      {event.step&&<> · {researchStepLabels[event.step]}</>}
      {event.query&&<> · “{event.query}”</>}
    </li>)}</ol>}
    <details><summary>Identificação técnica</summary>
      <small>Tarefa {job.id} · Revisão {job.researchCriteria?.revision??job.estimateRevision??job.id}</small>
      {events.map(event=><small key={event.id}>{event.id} · {event.stage}/{event.code}</small>)}
    </details>
  </section>;
}

function Source({line}:{line:EstimateLine}){
  const date=line.researchedOn?.slice(0,10).split('-').reverse().join('/');
  const link=line.sourceUrl&&/^https?:\/\//i.test(line.sourceUrl)?line.sourceUrl:undefined;
  return <p className="estimate-source">{link?<a href={link} target="_blank" rel="noopener noreferrer">{line.sourceName||'Consultar fonte'} ↗</a>:line.sourceName||'Fonte não informada'}
    {' · '}{date||'Data da consulta não informada'} · {origin[line.origin]}</p>;
}

export function EstimateItemSummary({request,estimate,jobs,admin}:{request:Purchase;estimate?:EstimateView;jobs?:IntegrationJob[];admin:boolean}){
  const whole=estimate?.lines.find(l=>l.kind==='freight'&&l.itemIndex===undefined);
  const progress=estimateProgress(request,jobs);
  return <section className="estimate-item-summary" aria-label="Preços e andamento por item">
    {progress.items.map(({item,job,reference,toCheck},index)=>{
      const product=estimate?.lines.find(l=>l.kind==='product'&&l.itemIndex===index);
      const freight=estimate?.lines.find(l=>l.kind==='freight'&&l.itemIndex===index);
      const price=product?product.value:reference?.unitPrice;
      const gross=product?.grossUnitPrice??(price==null?null:price+(product?.unitDiscount??0));
      const discount=product?.lineDiscount??(product?.unitDiscount??0)*item.quantity;
      const waiting=job?.state==='queued'||job?.state==='running';
      const diagnostic=job?.researchEvents?.filter(e=>e.stage!=='execution'&&['blocked','timeout','incompatible','empty','not_shown','failed','unavailable','unconfirmed'].includes(e.code)).at(-1);
      const occurrence=diagnostic&&(diagnostic.store?diagnostic.store+' · ':'')+researchCodeLabels[diagnostic.code];
      const reason=waiting?undefined:price==null?(product?.reason||job?.analysisReason||job?.error||occurrence):product?.origin==='to_check'?product.reason:undefined;
      const direction=(product?.searchRevision||price==null)&&waiting
        ?job?.state==='queued'&&job.attempts>0?'Nova tentativa prevista para '+manaus(job.nextAttemptAt)+'.':'Aguardar a pesquisa do Hermes.'
        :product?.origin==='to_check'||toCheck?'Conferir se a oferta atende aos requisitos.'
        :price==null?request.status==='pending'?'Aguardar o início da pesquisa.':!job&&!estimate?'Resultado ainda indisponível.':'Conferir critérios e fontes ou registrar uma referência.'
        :freight?.origin==='to_check'?'Conferir o frete estimado.':!whole&&!item.subscription&&freight?.value==null&&freight?.origin!=='not_applicable'?'Conferir o frete para a quantidade solicitada.':'';
      const history=admin?(jobs??[]).filter(j=>j.type==='estimate_search'&&j.requestId===request.id&&(j.itemIndex??0)===index&&JSON.stringify(j.item)===JSON.stringify(item)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)):[];
      return <article className="item-form" key={index}>
        <h4>{item.name} · {item.quantity} {item.unit}</h4>
        <dl className="estimate-facts">
          <div><dt>Valor unitário</dt><dd>{amount(gross)}</dd></div>
          {discount>0&&<div><dt>Desconto do item</dt><dd>{money(discount)}</dd></div>}
          <div><dt>Subtotal dos produtos</dt><dd>{price==null?'Não informado':money(price*item.quantity)}</dd></div>
          <div><dt>Frete para {item.quantity} {item.unit}</dt><dd>{item.subscription||whole?.origin==='not_applicable'||freight?.origin==='not_applicable'?'Não se aplica':whole&&whole.value!=null?'Incluído no frete do pedido':amount(freight?.value)}</dd></div>
        </dl>
        {product?.value!=null&&<Source line={product}/>}
        {!product&&reference&&job?.priceEvidence&&<p className="estimate-source">{job.priceEvidence.title} · {job.researchedAt&&manaus(job.researchedAt)} · {toCheck?'A conferir':'Pesquisado'}</p>}
        {freight&&freight.value!=null&&<small>Frete · {origin[freight.origin]}{freight.sourceName&&' · '+freight.sourceName}{freight.researchedOn&&' · '+freight.researchedOn.split('-').reverse().join('/')}</small>}
        {admin&&reason&&<p>{reason}</p>}
        {direction&&<p>{direction}</p>}
        {admin&&<details><summary>Detalhes da pesquisa · {item.name}</summary>
          {history.length?history.map(j=><JobDetails key={j.id} current={isCurrentEstimateJob(request,j)} job={j}/>):<p>Detalhamento por loja indisponível nesta pesquisa.</p>}
        </details>}
      </article>;
    })}
  </section>;
}
