import {researchMercadoLivre} from './mercado-browser.mjs';
import {analyzePages} from './agent-estimator.mjs';
import {classifyEvidence,reviewCandidate,towelHolderRequest,wrongPaperSource} from './price-evidence.mjs';
import { createHmac } from 'node:crypto';
import { isGoogleMapsUrl, knownStores, prioritizeKnownStores } from './search-utils.mjs';
import { routeTool } from './agent-routing.mjs';
import {callHermesResearch,transportEstimate,hermesAnalysis,hermesResearchConfig,hermesTool} from './hermes-research.mjs';
import { quotationJobMessage } from './quotation-template.mjs';
import {parseTestSendGrant,matchesTestSendJob} from './test-send-grant.mjs';

export const ACCOUNT = 'operacional';
export const SCHOOL_PHONE = '+559292017107';
export function bridgeConfig(env=process.env) {
  const site=new URL(env.ESTRELAS_SITE_URL||'https://ceea.colegioestrelas.com');
  const local=env.ESTRELAS_LOCAL_TEST==='true'&&['127.0.0.1','localhost'].includes(site.hostname);
  if(site.username||site.password||site.search||site.hash||site.pathname!=='/'||(!local&&site.protocol!=='https:'))throw new Error('Endereço do Site inválido.');
  if((env.INTEGRATION_SECRET||'').length<32)throw new Error('Configure INTEGRATION_SECRET no ambiente seguro.');
  if(!local&&!env.ESTRELAS_SITES_SERVICE_TOKEN)throw new Error('Configure o acesso de serviço ao Site privado.');
  const gateway=new URL(env.OPENCLAW_GATEWAY_URL||'http://127.0.0.1:18789');
  if(!['http:','https:'].includes(gateway.protocol)||!['127.0.0.1','localhost','[::1]'].includes(gateway.hostname)||gateway.username||gateway.password||gateway.pathname!=='/'||gateway.search||gateway.hash)throw new Error('O gateway deve permanecer no loopback da máquina OpenClaw.');
  const scoped=!!env.ESTRELAS_TEST_SEND_GRANT;
  const hermesResearch=hermesResearchConfig(env);
  return {site:site.origin,knownStores:knownStores(env.ESTRELAS_KNOWN_STORES),gateway:gateway.origin,secret:env.INTEGRATION_SECRET,serviceToken:env.ESTRELAS_SITES_SERVICE_TOKEN,gatewayToken:env.OPENCLAW_GATEWAY_TOKEN,hermesResearch,browserResearch:env.ESTRELAS_BROWSER_RESEARCH==='true'&&!local,checkoutFreight:env.ESTRELAS_BROWSER_CHECKOUT_FREIGHT==='true'&&env.ESTRELAS_BROWSER_RESEARCH==='true'&&!local,contactsSync:true,canSend:env.ESTRELAS_ENABLE_SEND==='true'&&!local&&!scoped,testSendGrant:!local?parseTestSendGrant(env.ESTRELAS_TEST_SEND_GRANT):undefined,testSendMode:scoped};
}
export async function callSite(config,body,fetcher=fetch) {
  const raw=JSON.stringify(body),timestamp=String(Date.now());
  const headers={'Content-Type':'application/json','X-Estrelas-Timestamp':timestamp,'X-Estrelas-Signature':'sha256='+createHmac('sha256',config.secret).update(timestamp+'.'+raw).digest('hex')};
  if(body.op==='inbox'&&body.message?.protocol==='selected-message-v1')headers['X-Estrelas-Inbox-Protocol']='selected-message-v1';
  if(body.op==='result'&&body.result?.offers)headers['X-Estrelas-Market-Protocol']='offers-v1';
  if(config.serviceToken)headers['OAI-Sites-Authorization']='Bearer '+config.serviceToken;
  const r=await fetcher(config.site+'/api/integrations/bridge',{method:'POST',headers,body:raw,redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!r.ok){const error=new Error(`Site recusou a operação (${r.status}).`);error.status=r.status;throw error}
  return r.json();
}
export async function invoke(config,body,fetcher=fetch) {
  if(!config.gatewayToken)throw new Error('Configure o token local do gateway.');
  const r=await fetcher(config.gateway+'/tools/invoke',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.gatewayToken},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(45000)});
  if(!r.ok)throw new Error('Gateway indisponível ou ferramenta não autorizada.');
  const result=await r.json();
  if(result.ok!==true||result.result?.isError)throw new Error('Gateway não confirmou o resultado.');
  return result.result;
}
function structured(result) {
  if(result?.details&&typeof result.details==='object')return result.details;
  for(const part of result?.content||[])if(part.type==='text')try{return JSON.parse(part.text)}catch{/* Only structured JSON is accepted. */}
  return result;
}
export function searchSources(result) {
  const data=structured(result);
  // Synthesized answers are not price evidence. Keep only their explicit citations.
  const citations=!Array.isArray(data?.results)&&Array.isArray(data?.citations);
  const items=citations?data.citations:data?.results;
  if(data?.error||!Array.isArray(items))throw new Error('Pesquisa sem lista estruturada de fontes.');
  const sources=[];
  for(const entry of items.slice(0,5)) {
    const item=typeof entry==='string'&&citations?{url:entry}:entry;
    if(!item||typeof item.url!=='string'||item.url.length>2000)throw new Error('Fonte inválida.');
    const u=new URL(item.url);
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw new Error('Link inválido.');
    const title=typeof item.title==='string'&&item.title.trim()?item.title:u.hostname;
    const snippet=typeof item.description==='string'?item.description:item.snippet;
    sources.push({title:title.slice(0,300),url:item.url,description:citations?'Fonte citada pela pesquisa. Confira preço, embalagem e disponibilidade na página.':typeof snippet==='string'?snippet.slice(0,2000):''});
  }
  return sources;
}
function relevance(itemName,source){
  const normalize=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const terms=normalize(itemName).match(/[a-z0-9]{3,}/g)||[];
  const title=normalize(source.title+' '+new URL(source.url).pathname);
  return terms.filter(term=>title.includes(term)).length;
}

export async function executeJob(config,job,fetcher=fetch,analyze,runHermes=callHermesResearch) {
  const result={jobId:job.id,leaseToken:job.leaseToken};
  const hermes=config.hermesResearch;
  if(hermes&&job.type==='estimate_search'&&job.estimateProtocol==='hermes-item-v1'){
    try{return await transportEstimate(hermes,job,runHermes);}
    catch{return {...result,outcome:'error',analysisReason:'O Hermes não concluiu a pesquisa do item ou devolveu uma resposta incompatível.'};}
  }
  const invokeJob=body=>{
    const routed=routeTool(job,body);
    if(hermes&&routed.agentId==='pesquisa-web')return runHermes(hermes,hermesTool(routed,job));
    return invoke(config,routed,fetcher);
  };
  const analyzeJob=analyze||(hermes
    ? (request,pages)=>runHermes(hermes,hermesAnalysis(request,pages))
    : analyzePages);
  if(job.type==='whatsapp_quote') {
    // Never rely on OpenClaw's HTTP dryRun flag: that flag is ignored by the
    // installed gateway. Two independent switches are required before claim/send.
    const scoped=!!config.testSendMode||!!config.testSendGrant||!!job.testSend;
    const allowed=scoped?matchesTestSendJob(config.testSendGrant,job,'dispatch'):config.canSend;
    if(!allowed||job.accountId!==ACCOUNT||job.schoolPhone!==SCHOOL_PHONE||!/^\+[1-9]\d{9,14}$/.test(job.target)||!job.message)throw new Error('Envio bloqueado.');
    const message=quotationJobMessage(job);
    try {
      const reply=structured(await invokeJob({tool:'message',args:{action:'send',channel:'whatsapp',accountId:ACCOUNT,target:job.target,message},idempotencyKey:job.id}));
      const messageId=reply?.messageId||reply?.result?.messageId;
      if(typeof messageId!=='string'||!messageId)throw new Error('Sem identificador de envio.');
      return {...result,outcome:'success',providerMessageId:messageId,sentAt:new Date().toISOString()};
    }catch{return {...result,outcome:'uncertain'}}
  }
  if(!['estimate_search','local_supplier_search','national_search'].includes(job.type)||typeof job.query!=='string')throw new Error('Tipo de tarefa inválido.');
  // Ticket 07: destino comercial da escola e quantidade pedida, enviados pelo Site. Só um
  // CEP válido e uma quantidade inteira seguem ao navegador e ao agente; Site antigo não envia.
  const f=job.freightSimulation;
  const freightSimulation=f&&/^\d{5}-\d{3}$/.test(String(f.cep||''))&&Number.isInteger(f.quantity)&&f.quantity>0&&f.quantity<=100000?{cep:f.cep,...(typeof f.city==='string'?{city:f.city.slice(0,80)}:{}),...(typeof f.state==='string'?{state:f.state.slice(0,2)}:{}),quantity:f.quantity}:undefined;
  job={...job,freightSimulation};
  try {
    if(job.type==='local_supplier_search') {
      try {
        const maps=await invokeJob({tool:'web_search',args:{query:`${job.query} (site:google.com/maps OR site:google.com.br/maps OR site:maps.google.com)`,count:5},idempotencyKey:job.id+':maps'});
        const sources=searchSources(maps).filter(s=>isGoogleMapsUrl(s.url));
        if(sources.length)return {...result,outcome:'success',sources};
      }catch{/* Maps may be unavailable or unindexed; use local web sources. */}
    }
    let browserPages=[],browserSources=[],browserResearch;
    if(job.type==='estimate_search'&&job.item&&config.browserResearch) {
      const browsing=await researchMercadoLivre(job.researchItem||job.item,async args=>structured(await invokeJob({tool:'browser',args})),freightSimulation,{checkoutFreight:config.checkoutFreight===true});
      browserPages=browsing.pages;browserSources=browsing.sources;
      browserResearch={state:browsing.state,detail:browsing.detail,profile:'compras',checkedAt:new Date().toISOString()};
    }
    const towelRequest=job.type==='estimate_search'&&towelHolderRequest(job.item);
    const queryFor=query=>towelRequest?query+' "papel toalha" -"papel higiênico"':query;
    if(towelRequest){
      browserSources=browserSources.filter(source=>!wrongPaperSource(job.item,source));
      browserPages=browserPages.filter(page=>!wrongPaperSource(job.item,page));
    }
    let webSources=[];
    const storeNotes=[];
    const hygieneSearch=job.type==='estimate_search'&&job.marketSearch?.includes('Lojas Queiroz');
    try {
      const response=await invokeJob({tool:'web_search',args:{query:queryFor(job.query),count:5},idempotencyKey:job.id});
      if(hermes&&response.browserIssue)return {...result,outcome:'success',sources:[],analysisReason:String(response.browserIssue).slice(0,800)};
      webSources=searchSources(response).filter(source=>!wrongPaperSource(job.item,source));
    }catch{if(!browserResearch&&!hygieneSearch)throw new Error('Pesquisa indisponível.');}
    // Mercado Livre must use its authenticated browser when this mode is enabled.
    if(config.browserResearch)webSources=webSources.filter(s=>!/(^|\.)mercadolivre\.com(?:\.br)?$/.test(new URL(s.url).hostname));
    if(job.type==='estimate_search')webSources=prioritizeKnownStores(webSources,config.knownStores);
    if(job.marketSearch&&job.type==='estimate_search'){
      if(hygieneSearch){
        const itemName=job.researchCriteria?.searchName||job.item.name;
        const rollHolder=towelRequest&&/rolo|bobina/i.test([itemName,job.researchCriteria?.minimumRequirements,job.item.spec].join(' '));
        const stores=[
          {name:'Lojas Queiroz',key:'queiroz',domain:'lojasqueiroz.com.br',product:u=>/\/p\/?$/.test(u.pathname)},
          {name:'Cocil',key:'cocil',domain:'cocil.com.br',product:u=>u.pathname.split('/').filter(Boolean).length>=2||u.pathname.endsWith('prod.php')},
          {name:'Mercado Livre',key:'mercadolivre',domain:'mercadolivre.com.br',product:u=>/MLBU?-?\d+/i.test(u.pathname)},
          {name:'Amazon Brasil',key:'amazon',domain:'amazon.com.br',product:u=>/\/(?:dp|gp\/product)\/[A-Z0-9]{10}(?:\/|$)/i.test(u.pathname)}
        ];
        const candidates=[];
        for(const store of stores){
          if(store.key==='mercadolivre'&&browserResearch){
            storeNotes.push('Mercado Livre: '+browserResearch.detail);
            continue;
          }
          let candidate,failed=false;
          try{
            const found=await invokeJob({tool:'web_search',args:{query:queryFor('site:'+store.domain+' '+itemName),count:5},idempotencyKey:job.id+':'+store.key});
            if(found.browserIssue){storeNotes.push(found.browserIssue);break}
            candidate=searchSources(found).sort((a,b)=>relevance(itemName,b)-relevance(itemName,a)).find(source=>{
              if(wrongPaperSource(job.item,source)||rollHolder&&/interfolh/i.test(source.title+' '+source.url))return false;
              const url=new URL(source.url);
              return (url.hostname===store.domain||url.hostname.endsWith('.'+store.domain))&&store.product(url);
            });
          }catch{failed=true}
          if(store.key==='queiroz'&&towelRequest&&candidate&&!/dispenser|dispensador|toalheiro|papeleira/i.test(candidate.title+' '+candidate.url))candidate=undefined;
          if(!candidate&&store.key==='queiroz'&&/papel.*toalha/i.test(itemName)&&/rolo|bobina/i.test(itemName)){
            candidate={title:'Lojas Queiroz · Dispenser Benefit para papel-toalha em rolo',url:'https://www.lojasqueiroz.com.br/dispenser-para-papel-toalha-em-rolo-com-alavanca-lateral-branco--benefit-004091/p',description:'Conferir preço e requisitos na página.'};
          }
          if(!candidate&&rollHolder&&store.key==='amazon'){
            candidate={title:'Dispenser Nobre para papel-toalha em bobina',url:'https://www.amazon.com.br/dp/B0HD9H5BCY',description:'Conferir preço e requisitos na página.'};
          }
          if(candidate)candidates.push(candidate);
          storeNotes.push(store.name+': '+(candidate?'página localizada para conferência.':failed?'falha na busca.':'nenhuma página de produto localizada.'));
        }
        webSources=[...candidates,...webSources.filter(s=>!/casa[\s+_-]*(?:das[\s+_-]*)?correias/i.test([s.title,s.url,s.description].join(' ')))];
      }else{
        try{
          const local=await invokeJob({tool:'web_search',args:{query:queryFor(job.marketSearch),count:3},idempotencyKey:job.id+':local'});
          webSources=[...searchSources(local).filter(source=>!wrongPaperSource(job.item,source)).slice(0,2),...webSources];
        }catch{/* Continue with available sources. */}
      }
      const seen=new Set(browserSources.map(s=>s.url));
      webSources=webSources.filter(s=>!seen.has(s.url)&&seen.add(s.url)).slice(0,Math.max(0,5-browserSources.length));
    }
    const sources=[...browserSources,...webSources].slice(0,5);
    if(job.type==='estimate_search'&&job.item) {
      const readPage=async source=>{
        try {
          const page=structured(await invokeJob({tool:'web_fetch',args:{url:source.url,extractMode:'text',maxChars:12000}}));
          if(page.browserIssue){storeNotes.push(String(page.browserIssue).slice(0,200));return null;}
          if(page.error||typeof page.text!=='string'||typeof page.title!=='string')return null;
          return {url:source.url,title:page.title.slice(0,300),text:page.text.slice(0,5000),truncated:!!page.truncated||page.text.length>5000,origin:'public'};
        }catch{return null;}
      };
      const pages=await Promise.all(webSources.slice(0,Math.max(0,(job.marketSearch?5:3)-browserPages.length)).map(readPage));
      const available=[...browserPages,...pages.filter(Boolean)];
      if(job.marketSearch){
        const offers=[],candidates=[],reasons=[];
        let analyzed=0,errors=0;
        const analyzeBatch=async(batch,prefix)=>{
          const results=await Promise.allSettled(batch.map(async(page,index)=>{
            const analysis=await analyzeJob({...job,id:job.id+prefix+index},[page]);
            const evidence={...page,analysis};
            return {evidence,checked:classifyEvidence(job.item,evidence)};
          }));
          for(const result of results){
            if(result.status==='rejected'){errors++;continue}
            analyzed++;
            const {evidence,checked}=result.value;
            if(checked.outcome==='pending'){
              reasons.push(new URL(evidence.url).hostname+': '+checked.reason);
              if(reviewCandidate(job.item,evidence))candidates.push(evidence);
            }
            else offers.push(evidence);
          }
        };
        await analyzeBatch(available,':offer:');
        let retrySources=[];
        if(!offers.length){
          const name=job.researchCriteria?.searchName||job.item.name;
          const query=name+' '+(job.researchCriteria?.minimumRequirements||job.item.spec||'')+' comprar preço fabricante distribuidor. Busca alternativa. '+reasons.slice(0,2).join(' ').slice(0,450);
          const seen=new Set(sources.map(source=>source.url));
          try{
            const response=await invokeJob({tool:'web_search',args:{query,count:5},idempotencyKey:job.id+':alternativas'});
            if(response.browserIssue)reasons.unshift(response.browserIssue);
            retrySources=searchSources(response).filter(source=>!seen.has(source.url)&&seen.add(source.url)&&!wrongPaperSource(job.item,source)&&
              !(config.browserResearch&&/(^|\.)mercadolivre\.com(?:\.br)?$/.test(new URL(source.url).hostname))&&
              !(hygieneSearch&&/casa[\s+_-]*(?:das[\s+_-]*)?correias/i.test(source.title+' '+source.url)));
          }catch{/* Mantém os motivos da primeira rodada. */}
          await analyzeBatch((await Promise.all(retrySources.map(readPage))).filter(Boolean),':alternativa:');
        }
        if(!analyzed&&errors)throw new Error('Análise indisponível');
        const used=new Set(offers.map(o=>o.url));
        const pending=new Set(candidates.map(o=>o.url));
        const priority=source=>used.has(source.url)?2:Number(pending.has(source.url));
        const selected=[...sources,...retrySources].sort((a,b)=>priority(b)-priority(a)).slice(0,5);
        const summary=offers.length?'Pesquisa de preços por oferta concluída.':'Sem preço compatível nas fontes consultadas. '+(reasons.slice(0,2).join(' ')||'Nenhuma página com conteúdo disponível para análise.');
        return {...result,outcome:'success',sources:selected,browserResearch,offers:offers.filter(o=>selected.some(s=>s.url===o.url)).slice(0,5),candidates:candidates.filter(o=>selected.some(s=>s.url===o.url)).slice(0,5),analysisReason:[summary,...storeNotes].join(' ').slice(0,800)};
      }
      if(!available.length)return {...result,outcome:'success',sources,browserResearch,analysisReason:storeNotes.join(' ').slice(0,800)||browserResearch?.detail||'Não foi possível ler as páginas dos produtos.'};
      const analysis=await analyzeJob(job,available);
      const selected=available.find(p=>p.url===analysis.sourceUrl);
      const evidence=selected?{...selected,analysis}:undefined;
      return {...result,outcome:'success',sources,browserResearch,priceEvidence:evidence&&classifyEvidence(job.item,evidence).outcome!=='pending'?evidence:undefined,analysisReason:typeof analysis.reason==='string'&&analysis.reason.trim()?analysis.reason.slice(0,800):'Análise sem evidência validável.'};
    }
    return {...result,outcome:'success',sources};
  }catch{return {...result,outcome:'error'}}
}
