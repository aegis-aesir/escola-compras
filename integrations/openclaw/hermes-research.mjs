import { execFile } from 'node:child_process';
import { isIPv4 } from 'node:net';
import {isShoppingMerchantLink,shoppingCodes,shoppingOrigin,shoppingSite,shoppingTrace} from './shopping-trace.mjs';

const keyDir = '/home/agente/.ssh/ceea-hermes';
const operations = new Set(['search', 'extract', 'analyze', 'estimate_item']);

export function hermesResearchConfig(env) {
  const backend = env.ESTRELAS_RESEARCH_BACKEND || 'openclaw';
  if (backend === 'openclaw') return undefined;
  if (backend !== 'hermes') throw new Error('Provedor de pesquisa inválido.');
  if (env.ESTRELAS_BROWSER_RESEARCH === 'true' || env.ESTRELAS_BROWSER_CHECKOUT_FREIGHT === 'true') {
    throw new Error('O navegador autenticado requer a rota OpenClaw.');
  }
  const host = env.ESTRELAS_HERMES_SSH_HOST || '';
  if (!isIPv4(host) || !/^10\.|^192\.168\.|^172\.(1[6-9]|2[0-9]|3[01])\./.test(host)) {
    throw new Error('Configure um endereço IPv4 privado para o Hermes.');
  }
  return { host };
}

export function callHermesResearch({ host }, request) {
  if (!operations.has(request.op)) throw new Error('Operação Hermes fora do escopo da pesquisa.');
  const input = JSON.stringify(request) + '\n';
  if (Buffer.byteLength(input) > 24000) throw new Error('Entrada excessiva para a pesquisa Hermes.');
  const args = [
    '-T', '-F', '/dev/null', '-p', '22', '-i', keyDir + '/pesquisa-ed25519',
    '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none', '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=yes', '-o', 'HostKeyAlgorithms=ssh-ed25519',
    '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'UserKnownHostsFile=' + keyDir + '/known_hosts',
    '-o', 'ClearAllForwardings=yes', '-o', 'ConnectTimeout=5',
    'compras-pesquisa@' + host, 'pesquisa-publica',
  ];
  return new Promise((resolve, reject) => {
    const child = execFile('/usr/bin/ssh', args, {
      timeout: request.op === 'estimate_item' ? 540000 : request.op === 'search' ? 45000 : 160000,
      maxBuffer: 256 * 1024,
      env: { PATH: '/usr/bin:/bin', HOME: '/home/agente' },
    }, (error, stdout) => {
      if (error) return reject(new Error('Operação de pesquisa indisponível no Hermes.'));
      try {
        const response = JSON.parse(stdout);
        if (!response || typeof response !== 'object' || Array.isArray(response)) throw new Error();
        resolve(response);
      } catch {
        reject(new Error('Resposta de pesquisa inválida no Hermes.'));
      }
    });
    child.stdin.on('error', () => reject(new Error('Não foi possível enviar a pesquisa ao Hermes.')));
    child.stdin.end(input);
  });
}

export function hermesTool(body, job) {
  if (body.tool === 'web_search') return { op: 'search', query: body.args.query, count: body.args.count, ...(job?.type === 'estimate_search' ? productContext(job) : {}) };
  if (body.tool === 'web_fetch') return { op: 'extract', url: body.args.url };
  throw new Error('Ferramenta indisponível na rota Hermes.');
}

function productContext(job) {
  const criteria = job.researchCriteria;
  return {
    item: job.item,
    ...(job.researchItem ? { researchItem: job.researchItem } : {}),
    ...(criteria ? { researchCriteria: {
      ...(criteria.authorizedSites ? {authorizedSites: criteria.authorizedSites} : {}),
      searchName: criteria.searchName, minimumRequirements: criteria.minimumRequirements,
      allowSimilar: criteria.allowSimilar, brandModel: criteria.brandModel, brandPolicy: criteria.brandPolicy,
    } } : {}),
  };
}

export function hermesAnalysis(job, pages) {
  return {
    op: 'analyze',
    ...productContext(job),
    ...(job.freightSimulation ? { freightSimulation: job.freightSimulation } : {}),
    pages: pages.map(page => ({ ...page, text: page.text.slice(0, 3500), truncated: page.truncated || page.text.length > 3500 })),
  };
}

function validOffer(page, candidate) {
  if (!page || typeof page.url !== 'string' || page.url.length > 2000 || !URL.canParse(page.url)) return false;
  const url = new URL(page.url);
  const a = page.analysis;
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      typeof page.title !== 'string' || !page.title.trim() || page.title.length > 300 ||
      typeof page.text !== 'string' || page.text.length > 12000 ||
      !page.consultedAt || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(page.consultedAt) ||
      !Number.isFinite(Date.parse(page.consultedAt)) || a?.sourceUrl !== page.url ||
      a.currency !== 'BRL' || a.priceType !== 'total' || !Number.isFinite(a.priceAmount) ||
      a.priceAmount <= 0 || a.priceAmount > 10000000) return false;
  return candidate ? a.status === 'needs_review' && a.reviewCandidate === true : ['verified', 'to_check'].includes(a.status);
}

// Do not pass through exception messages, article text, URLs, or other provider fields.
// A query is kept only as words that already exist in the administrative criteria.
function criteriaWords(criteria) {
  return new Set([criteria?.searchName, criteria?.brandModel, criteria?.minimumRequirements]
    .flatMap(text => String(text ?? '').match(/[\p{L}\p{N},.]+/gu) ?? []).map(word => word.toLocaleLowerCase('pt-BR')));
}
function traceQuery(query, words) {
  if (typeof query !== 'string') return undefined;
  const kept = (query.match(/[\p{L}\p{N},.]+/gu) ?? []).filter(word => words.has(word.toLocaleLowerCase('pt-BR')));
  const text = kept.join(' ').slice(0, 120).replace(/^[ ,.]+|[ ,.]+$/g, '');
  return text || undefined;
}
// Query and step travel only to a Site that announced researchTrace 'query-v1' (strict schema in older Sites).
function traceEvents(events, sites, criteria, protocol) {
  if (!Array.isArray(events)) return [];
  const withShopping = protocol === shoppingTrace && sites.includes(shoppingSite);
  const withQuery = protocol === 'query-v1' || protocol === shoppingTrace;
  const words = withQuery ? criteriaWords(criteria) : new Set();
  const stages = new Set(['execution','search','open','validation','price','freight']);
  const codes = new Set(['started','found','empty','unavailable','blocked','timeout','incompatible','unconfirmed','not_shown','verified','failed','completed']);
  return events.slice(0,200).flatMap(event => {
    const fromShopping = event?.origin === shoppingOrigin;
    if (!event || (event.origin !== undefined && (!fromShopping || !withShopping)) ||
        !stages.has(event.stage) || !(codes.has(event.code) || (fromShopping && shoppingCodes.includes(event.code))) ||
        !['exact','similar'].includes(event.round) || typeof event.at!=='string' ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(event.at) ||
        !Number.isFinite(Date.parse(event.at)) || (event.store!==undefined && !sites.includes(event.store))) return [];
    const query = event.stage === 'search' ? traceQuery(event.query, words) : undefined;
    const step = withQuery && event.stage === 'search' && ['initial','reformulated','category'].includes(event.step) ? event.step : undefined;
    const url = fromShopping && event.code !== 'unsafe_destination' && isShoppingMerchantLink(event.url,event.store) ? event.url : undefined;
    return [{...(fromShopping?{origin:shoppingOrigin}:{}),...(url?{url}:{}),stage:event.stage,code:event.code,round:event.round,at:event.at,...(event.store?{store:event.store}:{}),
      ...(query?{query}:{}),...(step?{step}:{})}];
  });
}

export async function transportEstimate(config, job, run) {
  const key = {
    requestId: job.requestId, jobId: job.id, itemIndex: job.itemIndex ?? 0,
    ...(job.researchAttempt ? {attempt:job.researchAttempt} : {}),
    revision: job.researchCriteria?.revision ?? job.estimateRevision ?? job.id,
  };
  const response = await run(config, { op: 'estimate_item', key, ...productContext(job), sectorSources: job.sectorSources, freightSimulation: job.freightSimulation });
  if (!response?.key || Object.entries(key).some(([field,value]) => response.key[field] !== value) ||
      !Array.isArray(response.offers) || !Array.isArray(response.candidates) ||
      typeof response.analysisReason !== 'string' || !response.analysisReason.trim() || response.analysisReason.length > 800) {
    throw new Error('Resposta Hermes incompatível.');
  }
  const researchEvents=traceEvents(response.researchEvents,job.researchCriteria?.authorizedSites??[],job.researchCriteria,job.researchTrace);
  if(response.retryableFailure===true){
    if(response.offers.length || response.candidates.length)throw new Error('Resposta Hermes incompatível.');
    return {jobId:job.id,leaseToken:job.leaseToken,outcome:'error',researchEvents,
      analysisReason:'A pesquisa não pôde ser concluída nesta execução.'};
  }
  const pages = [...response.offers, ...response.candidates];
  if (pages.length > 5 || !response.offers.every(p => validOffer(p, false)) ||
      !response.candidates.every(p => validOffer(p, true)) || new Set(pages.map(p => p.url)).size !== pages.length) {
    throw new Error('Oferta Hermes inválida.');
  }
  return {
    jobId: job.id, leaseToken: job.leaseToken, outcome: 'success', researchEvents,
    offers: response.offers, candidates: response.candidates, analysisReason: response.analysisReason,
    sources: pages.map(({url,title}) => ({url,title,description:''})),
  };
}
