import {z} from 'zod';

const hosts=new Set(['amazon.com.br','www.amazon.com.br','mercadolivre.com.br','www.mercadolivre.com.br','produto.mercadolivre.com.br']);
export const listingUrl=z.string().url().max(2000).refine(value=>{
  if(!URL.canParse(value))return false;
  const u=new URL(value);
  return u.protocol==='https:'&&hosts.has(u.hostname)&&!u.port&&!u.username&&!u.password;
},'Informe o endereço HTTPS do anúncio na Amazon Brasil ou no Mercado Livre.');
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');

export async function verifyProduct(url:string,model:string,readerService?:Fetcher){
  const checkedAt=new Date().toISOString();
  const unresolved=(reason:string)=>({status:'not_confirmed',url,checkedAt,reason});
  try{
    listingUrl.parse(url);
    if(readerService){
      const r=await readerService.fetch('https://reader.internal/model',{method:'POST',body:JSON.stringify({url,model})});
      if(!r.ok)return unresolved('Pesquisador indisponível.');
      const data=z.discriminatedUnion('status',[
        z.object({status:z.literal('confirmed'),model:z.string().max(160),description:z.string().trim().min(1).max(300)}),
        z.object({status:z.literal('not_confirmed'),reason:z.string().max(240)})
      ]).parse(await r.json());
      if(data.status==='not_confirmed')return unresolved(data.reason);
      if(normalize(data.model)!==normalize(model))return unresolved('Modelo divergente.');
      return {...data,url,checkedAt};
    }
    const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(10000)});
    if(!response.ok||!response.headers.get('content-type')?.includes('text/html'))return unresolved('Ficha pública indisponível.');
    const reader=response.body?.getReader();
    if(!reader)return unresolved('Ficha pública vazia.');
    const decoder=new TextDecoder();
    let html='',size=0;
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.length;
      if(size>1500000){await reader.cancel();return unresolved('Ficha excede o limite de leitura.');}
      html+=decoder.decode(value,{stream:true});
    }
    html+=decoder.decode();
    // Somente o produto principal. Listas, recomendações e variantes não são evidência.
    const products=[];
    for(const script of html.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)){
      try{const root=JSON.parse(script[1]);if(root?.['@type']==='Product')products.push(root);}catch{}
    }
    const p=products[0];
    if(products.length!==1||typeof p.name!=='string'||!p.name.trim()||typeof p.model!=='string'||normalize(p.model)!==normalize(model))
      return unresolved('Fonte sem identificação inequívoca do modelo solicitado.');
    return {status:'confirmed',url,checkedAt,description:p.name.slice(0,300),model:p.model.slice(0,160)};
  }catch{return unresolved('Não foi possível verificar a ficha pública.');}
}
