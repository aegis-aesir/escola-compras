import {money,type Item} from './model';
import type {EstimateView} from './estimate-lines';

export function EstimateMarketRange({estimate,items}:{estimate:EstimateView;items:Item[]}){
  const products=estimate.lines.filter(l=>l.kind==='product');
  let low=estimate.total,high=estimate.total;
  let enough=products.length===items.length;
  for(const product of products){
    const prices=product.marketOffers?.filter(o=>!o.excluded).map(o=>o.price);
    const quantity=items[product.itemIndex!]?.quantity;
    if(!prices||prices.length<2||product.value===null||!quantity){enough=false;continue;}
    low+=(Math.min(...prices)-product.value)*quantity;
    high+=(Math.max(...prices)-product.value)*quantity;
  }
  return <>
    <span>{enough?'Faixa estimada do pedido: '+money(low)+' a '+money(high):'Faixa indisponível: são necessárias duas ofertas comparáveis por item.'}</span>
    {enough&&<small>A faixa considera o frete já incluído na estimativa.</small>}
    {products.map(product => {
      const offers = product.marketOffers?.filter(offer => !offer.excluded);
      const item = items[product.itemIndex!];
      if (!item || !offers?.length) return null;
      return <section key={product.itemIndex}>
        <b>{item.name}</b>
        <small>Preços considerados por {item.unit}</small>
        <ul>{offers.map(offer => <li key={offer.url}><a href={offer.url} target="_blank" rel="noopener noreferrer">{offer.store || offer.title}</a> · {money(offer.price)}</li>)}</ul>
        {product.value != null && <strong>Referência por {item.unit} · {money(product.value)}</strong>}
      </section>;
    })}
    {products.some(p=>p.marketOffers?.length)&&<details><summary>Ofertas usadas, a conferir e excluídas</summary>{products.filter(p=>p.marketOffers?.length).map(p=><section key={p.itemIndex}><b>{items[p.itemIndex!]?.name}</b><small>{p.researchedOn}</small>{p.marketOffers!.map(o=><p key={o.url}><a href={o.url} target="_blank" rel="noopener noreferrer">{o.title}</a> · {o.priceQuote||money(o.price)+' por unidade'} · {o.excluded|| (o.local?'Loja em Manaus':'Localidade não comprovada')}{o.consultedAt&&<small>{o.store} · {new Date(o.consultedAt).toLocaleDateString('pt-BR',{timeZone:'America/Manaus'})} · Frete para a quantidade solicitada: {o.freightAmount==null?'não informado':money(o.freightAmount)} · Prazo: {o.deliveryQuote||'não informado'}</small>}</p>)}</section>)}</details>}
  </>;
}
