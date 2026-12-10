import { randomUUID } from 'node:crypto';

export function pilotJob() {
  const id = randomUUID();
  const item = { name: 'Mouse USB Logitech M90', spec: 'Com fio, conector USB-A', quantity: 1, unit: 'unidade' };
  return {
    id, requestId: id, leaseToken: 'piloto-local', type: 'estimate_search', itemIndex: 0,
    query: item.name, estimateProtocol: 'hermes-item-v1', item, researchItem: item,
    researchCriteria: {
      revision: id, searchName: item.name, minimumRequirements: item.spec,
      brandModel: 'Logitech M90', brandPolicy: 'required', allowSimilar: false,
      authorizedSites: ['infostore.com.br', 'truedata.com.br', 'amazon.com.br', 'mercadolivre.com.br', 'google'],
    },
    freightSimulation: { cep: '69086-665', city: 'Manaus', state: 'AM', quantity: 1 },
  };
}

export function pilotEvidence(page, job, price, freight) {
  const hostname = new URL(page.url).hostname;
  const source = job.researchCriteria.authorizedSites.find(site =>
    hostname === site || hostname.endsWith('.' + site),
  );
  const verified = price.outcome === 'verified' && price.unitPrice > 0 && Boolean(source);
  return {
    source,
    variant: verified ? job.item.name + ' · ' + job.item.spec : undefined,
    price: verified ? 'verified' : price.outcome === 'verified' ? 'source_unconfirmed' : price.outcome,
    unitPriceBrl: verified ? price.unitPrice : undefined,
    freight: freight?.outcome ?? 'unknown',
    freightBrl: freight?.outcome === 'verified' ? freight.value : undefined,
  };
}

export function summarizePilot(result, response, evidence = []) {
  const confirmed = response?.executor === 'pesquisador' && response?.host === 'hermes-agents';
  const diagnostics = new Set(['grant_missing', 'browser_unavailable']);
  const stages = new Set(['execution', 'search', 'open', 'validation', 'price', 'freight']);
  const codes = new Set(['started', 'found', 'empty', 'unavailable', 'blocked', 'timeout',
    'incompatible', 'unconfirmed', 'not_shown', 'verified', 'failed', 'completed', 'browser_unavailable']);
  return {
    executor: confirmed ? 'pesquisador' : 'não confirmado',
    host: confirmed ? 'hermes-agents' : 'não confirmado',
    outcome: result.outcome === 'success' ? 'success' : 'error',
    diagnostic: diagnostics.has(response?.diagnostic) ? response.diagnostic : undefined,
    offers: result.offers?.length ?? 0,
    candidates: result.candidates?.length ?? 0,
    sources: result.sources?.length ?? 0,
    evidence,
    events: [...new Set((result.researchEvents ?? (confirmed && Array.isArray(response.researchEvents) ? response.researchEvents : []))
      .filter(event => event && stages.has(event.stage) && codes.has(event.code))
      .map(event => event.stage + ':' + event.code))],
    passed: confirmed && result.outcome === 'success' && evidence.some(offer => offer.price === 'verified'),
  };
}
