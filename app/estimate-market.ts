import {categoryKey,isHygieneDispenser} from './supplier-discovery';
import type {Item} from './model';
import type {EstimateCriteria} from './estimate-criteria';

export function basicDispenser(item:Item,criteria?:EstimateCriteria){
  if(!isHygieneDispenser(item.name))return false;
  const request=categoryKey([item.name,item.spec,item.brand,criteria?.searchName,criteria?.minimumRequirements,criteria?.brandModel].filter(Boolean).join(' '));
  return !automaticDispenser(request);
}
function automaticDispenser(text:string){
  return /\b(?:automatic[oa]s?|automatic|sensor(?:es)?|touchless|sem contato|infravermelho|acionamento eletronico)\b/.test(text.replace(/\b(?:nao automatic[oa]|sem sensor|sem acionamento automatico)\b/g,''));
}
export function incompatibleDispenser(basic:boolean,e:{url:string;title:string;analysis?:{productName?:string;productQuote?:string}}){
  const identity=[e.title,new URL(e.url).pathname.replace(/[-_]/g,' '),e.analysis?.productName,e.analysis?.productQuote].join(' ');
  return basic&&automaticDispenser(categoryKey(identity));
}
export type MarketOffer={url:string;title:string;price:number;local:boolean;excluded?:string};

function median(sorted:number[]){
  const middle=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}

export function summarizeMarket(offers:MarketOffer[]){
  const byStore=new Map<string,MarketOffer>();
  for(const offer of offers){
    const store=new URL(offer.url).hostname.replace(/^www\./,'');
    if(!byStore.has(store)||byStore.get(store)?.excluded&&!offer.excluded)byStore.set(store,{...offer});
  }
  const all=[...byStore.values()];
  const local=all.some(o=>o.local&&!o.excluded);
  for(const o of all)if(local&&!o.local&&!o.excluded)o.excluded='Sem comprovação de loja em Manaus';
  const comparable=all.filter(o=>!o.excluded).sort((a,b)=>a.price-b.price);
  if(comparable.length>=3){
    const prices=comparable.map(o=>o.price),center=median(prices);
    const deviation=median(prices.map(p=>Math.abs(p-center)).sort((a,b)=>a-b));
    for(const o of comparable)if(Math.abs(o.price-center)>Math.max(3.5*1.4826*deviation,center*0.5))o.excluded='Preço atípico';
  }
  const used=comparable.filter(o=>!o.excluded);
  if(!used.length)return all.length?{offers:all,value:null}:undefined;
  return {offers:all,value:Math.round(median(used.map(o=>o.price))*100)/100};
}
