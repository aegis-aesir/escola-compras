import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pilotJob, summarizePilot } from './piloto.mjs';

test('a tarefa fictícia exige os critérios do item e descobre suas próprias fontes', () => {
  const job = pilotJob();
  assert.equal(job.estimateProtocol, 'hermes-item-v1');
  assert.equal(job.researchCriteria.allowSimilar, false);
  assert.ok(job.researchCriteria.authorizedSites.length > 0);
  assert.doesNotMatch(JSON.stringify(job), /https?:|priceAmount/);
});

test('o resumo confirma o perfil com evidência do executor e omite dados brutos', () => {
  const result = {
    outcome: 'success', sources: [{ url: 'https://example.org/oferta?private=token' }],
    offers: [{ text: 'conteúdo privado', analysis: {} }],
    researchEvents: [{ stage: 'freight', code: 'not_shown', round: 'exact' }],
  };
  const response = { executor: 'pesquisador', host: 'hermes-agents' };
  const evidence = [{ price: 'verified', freight: 'unknown' }];
  const report = summarizePilot(result, response, evidence);
  assert.equal(report.executor, 'pesquisador');
  assert.equal(report.host, 'hermes-agents');
  assert.equal(report.offers, 1);
  assert.equal(report.events[0], 'freight:not_shown');
  assert.doesNotMatch(JSON.stringify(report), /example|private|conteúdo/);
  assert.equal(report.passed, true);
  assert.equal(summarizePilot(result, { ...response, executor: 'operacional' }, evidence).passed, false);
  assert.equal(summarizePilot({ ...result, offers: [] }, response).passed, false);
});
