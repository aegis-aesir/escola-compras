import { execFile } from 'node:child_process';
import { isIPv4 } from 'node:net';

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

export async function transportEstimate(config, job, run) {
  const key = {
    requestId: job.requestId, jobId: job.id, itemIndex: job.itemIndex ?? 0,
    revision: job.researchCriteria?.revision ?? job.estimateRevision ?? job.id,
  };
  const response = await run(config, { op: 'estimate_item', key, ...productContext(job), sectorSources: job.sectorSources, freightSimulation: job.freightSimulation });
  if (!response?.key || Object.entries(key).some(([field,value]) => response.key[field] !== value) ||
      !Array.isArray(response.offers) || !Array.isArray(response.candidates) ||
      typeof response.analysisReason !== 'string' || !response.analysisReason.trim() || response.analysisReason.length > 800) {
    throw new Error('Resposta Hermes incompatível.');
  }
  const pages = [...response.offers, ...response.candidates];
  if (pages.length > 5 || !response.offers.every(p => validOffer(p, false)) ||
      !response.candidates.every(p => validOffer(p, true)) || new Set(pages.map(p => p.url)).size !== pages.length) {
    throw new Error('Oferta Hermes inválida.');
  }
  return {
    jobId: job.id, leaseToken: job.leaseToken, outcome: 'success',
    offers: response.offers, candidates: response.candidates, analysisReason: response.analysisReason,
    sources: pages.map(({url,title}) => ({url,title,description:''})),
  };
}
