export type MarketOffer={url:string;title:string;price:number;local:boolean;excluded?:string};

function median(sorted:number[]){
  const middle=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}

export function summarizeMarket(offers:MarketOffer[]){
  const byStore=new Map<string,MarketOffer>();
  for(const offer of offers){
    const store=new URL(offer.url).hostname.replace(/^www\./,'');
    if(!byStore.has(store))byStore.set(store,{...offer});
  }
  const all=[...byStore.values()];
  const local=all.some(o=>o.local);
  for(const o of all)if(local&&!o.local)o.excluded='Sem comprovação de loja em Manaus';
  const comparable=all.filter(o=>!o.excluded).sort((a,b)=>a.price-b.price);
  if(comparable.length>=3){
    const prices=comparable.map(o=>o.price),center=median(prices);
    const deviation=median(prices.map(p=>Math.abs(p-center)).sort((a,b)=>a-b));
    for(const o of comparable)if(Math.abs(o.price-center)>Math.max(3.5*1.4826*deviation,center*0.5))o.excluded='Preço atípico';
  }
  const used=comparable.filter(o=>!o.excluded);
  if(!used.length)return;
  return {offers:all,value:Math.round(median(used.map(o=>o.price))*100)/100};
}
