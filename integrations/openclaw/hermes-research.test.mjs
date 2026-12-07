import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bridgeConfig, executeJob } from './client.mjs';

const baseEnv = { ESTRELAS_SITE_URL: 'http://localhost', ESTRELAS_LOCAL_TEST: 'true', INTEGRATION_SECRET: 'x'.repeat(32) };
const on = { ESTRELAS_RESEARCH_BACKEND: 'hermes', ESTRELAS_HERMES_SSH_HOST: '10.0.1.27' };
const item = { name: 'Papel A4', quantity: 2, unit: 'resma' };
const job = { id: 'fixture', type: 'estimate_search', item, query: 'papel', leaseToken: 'fixture-lease', freightSimulation: { cep: '69086-665', quantity: 2 } };
const url = 'https://example.test/papel';
const text = 'Papel A4. Uma resma de 500 folhas. R$ 29,90.';
const analysis = { status: 'verified', sourceUrl: url, productName: 'Papel A4', productQuote: 'Papel A4.', priceAmount: 29.9, currency: 'BRL', priceType: 'total', priceQuote: 'R$ 29,90.', packageQuantity: 1, unit: 'resma', unitQuote: 'Uma resma de 500 folhas.', itemMatches: true, unitMatches: true, reason: 'Produto e quantidade correspondem ao pedido.' };

test('Hermes recebe somente pesquisa, leitura e análise; o validador continua conferindo o preço literal', async () => {
  const config = bridgeConfig({ ...baseEnv, ...on });
  const gateway = () => assert.fail('gateway antigo não deveria receber a pesquisa');
  const calls = [];
  const run = async (_transport, body) => {
    calls.push(body);
    if (body.op === 'search') return { results: [{ url, title: 'Papel' }] };
    if (body.op === 'extract') return { title: 'Papel', text, truncated: false };
    return analysis;
  };
  const answer = await executeJob(config, job, gateway, undefined, run);
  assert.equal(answer.outcome, 'success');
  assert.equal(answer.priceEvidence.analysis.priceAmount, 29.9);
  assert.deepEqual(calls.map(x => x.op), ['search', 'extract', 'analyze']);
  assert.deepEqual(calls[0].item, item);
  assert.deepEqual(calls[2].item, item);
  assert.deepEqual(calls[2].freightSimulation, job.freightSimulation);
  const forged = await executeJob(config, job, gateway, undefined, async (...params) =>
    params[1].op === 'analyze' ? { ...analysis, priceAmount: 1 } : run(...params));
  assert.equal(forged.priceEvidence, undefined);
});

test('erro no Hermes não usa OpenClaw implicitamente; voltar a seleção restaura a rota', async () => {
  const gateway = async () => Response.json({ ok: true, result: { details: { results: [{ url }] } } });
  const failure = () => { throw new Error('offline'); };
  const request = { ...job, type: 'national_search' };
  assert.equal((await executeJob(bridgeConfig({ ...baseEnv, ...on }), request, gateway, undefined, failure)).outcome, 'error');
  assert.equal((await executeJob({ ...bridgeConfig(baseEnv), gatewayToken: 'fixture' }, request, gateway, undefined, failure)).outcome, 'success');
});

test('combinação incompatível e host não privado são recusados; envio segue bloqueado', async () => {
  assert.throws(() => bridgeConfig({ ...baseEnv, ...on, ESTRELAS_BROWSER_RESEARCH: 'true' }), /navegador/);
  assert.throws(() => bridgeConfig({ ...baseEnv, ...on, ESTRELAS_HERMES_SSH_HOST: '8.8.8.8' }), /privado/);
  await assert.rejects(executeJob(bridgeConfig({ ...baseEnv, ...on }), { ...job, type: 'whatsapp_quote' }, () => assert.fail(), undefined, () => assert.fail()), /bloqueado/);
});

test('busca alternativa conserva o preço e a fonte compatível após rejeitar a primeira rodada', async () => {
  const badUrl='https://outra.test/papel';
  const run=async (_transport,body)=>{
    if(body.op==='search'){
      const alternative=body.query.includes('fabricante distribuidor');
      return {results:[{url:alternative?url:badUrl,title:'Papel'}]};
    }
    if(body.op==='extract')return {title:'Papel',text};
    return body.pages[0].url===url?analysis:{status:'needs_review',reason:'O anúncio corresponde a outro formato de papel.'};
  };
  const answer=await executeJob(bridgeConfig({...baseEnv,...on}),{...job,marketSearch:'papel Manaus'},undefined,undefined,run);
  assert.deepEqual(answer.offers.map(o=>o.analysis.priceAmount),[29.9]);
  assert.equal(answer.sources[0].url,url);
});

test('verificação do Google vira pendência com motivo e encerra as buscas', async () => {
  const reason='O Google solicitou verificação de tráfego no navegador do Hermes.';
  let calls=0;
  const run=async()=>{calls++;return {results:[],browserIssue:reason}};
  const result=await executeJob(bridgeConfig({...baseEnv,...on}),{...job,marketSearch:'Lojas Queiroz'},undefined,undefined,run);
  assert.equal(calls,1);
  assert.equal(result.analysisReason,reason);
  assert.deepEqual(result.sources,[]);
});

test('preço com requisito em aberto segue com a condição de pagamento fora das ofertas comparáveis', async()=>{
  const candidateUrl='https://www.amazon.com.br/dp/B000000001';
  const title='Dispenser para papel toalha em bobina';
  const quote='R$ 142,40 à vista no Pix';
  const run=async (_config,request)=>{
    if(request.op==='search')return {results:[{url:candidateUrl,title}]};
    if(request.op==='extract')return {title,text:title+' · '+quote};
    return {status:'needs_review',sourceUrl:candidateUrl,reviewCandidate:true,productQuote:title,priceQuote:quote,
      priceType:'total',currency:'BRL',priceAmount:142.4,reason:'Capacidade de 300 m a conferir.'};
  };
  const result=await executeJob(bridgeConfig({...baseEnv,...on}),{...job,item:{name:title,unit:'un',quantity:1},marketSearch:'Lojas Queiroz'},undefined,undefined,run);
  assert.deepEqual(result.offers,[]);
  assert.equal(result.candidates.length,1);
  assert.equal(result.candidates[0].analysis.priceQuote,quote);
  assert.match(result.candidates[0].analysis.reason,/300 m/);
});

test('pesquisa por item transporta uma operação e recusa resultado de outra revisão', async () => {
  const config = bridgeConfig({ ...baseEnv, ...on });
  const request = { ...job, requestId: 'pedido', itemIndex: 1, researchCriteria: { revision: 'v2', allowSimilar: true }, estimateProtocol: 'hermes-item-v1' };
  const page = { url, title: 'Papel A4', text, analysis, consultedAt: '2026-12-03T10:00:00Z' };
  const run = async (_transport, body) => {
    assert.equal(body.op, 'estimate_item');
    assert.deepEqual(body.key, { requestId:'pedido', jobId:'fixture', itemIndex:1, revision:'v2' });
    assert.equal(body.query, undefined);
    assert.equal(body.leaseToken, undefined);
    assert.deepEqual(body.item, item);
    assert.deepEqual(body.freightSimulation, job.freightSimulation);
    return { key: body.key, offers:[page], candidates:[], analysisReason:'Pesquisa concluída.' };
  };
  const execute = transport => executeJob(config, request, () => assert.fail(), undefined, transport);
  assert.deepEqual((await execute(run)).offers, [page]);
  assert.equal((await execute(async (...args) => ({ ...await run(...args), key: { revision:'anterior' } }))).outcome, 'error');
  assert.equal((await execute(async (...args) => ({ ...await run(...args), offers: [{ ...page, analysis:{} }] }))).outcome, 'error');
});

test('telemetria conserva apenas códigos reconhecidos e vincula o retorno à tentativa', async () => {
  const config=bridgeConfig({...baseEnv,...on});
  const task={...job,requestId:'teste',itemIndex:0,researchAttempt:2,estimateProtocol:'hermes-item-v1',
    researchCriteria:{revision:'v1',authorizedSites:['amazon.com.br']}};
  const event={at:'2026-12-04T12:00:00Z',round:'exact',store:'amazon.com.br',stage:'open',code:'blocked'};
  const run=async (_transport,body)=>{
    assert.equal(body.key.attempt,2);
    return {key:body.key,retryableFailure:true,offers:[],candidates:[],analysisReason:'Motivo interno.',
      researchEvents:[{...event,raw:'PRIVATE TEST'},{...event,store:'cocil.com.br'},{...event,stage:'private'}]};
  };
  const exec=callback=>executeJob(config,task,()=>assert.fail(),undefined,callback);
  const result=await exec(run);
  assert.equal(result.outcome,'error');assert.deepEqual(result.researchEvents,[event]);
  const stale=await exec(async(...args)=>{const r=await run(...args);return {...r,key:{...r.key,attempt:1}}});
  assert.equal(stale.researchEvents,undefined);
});

test('consulta da busca só viaja ao Site que anunciou query-v1 e só com palavras dos critérios', async () => {
  const config=bridgeConfig({...baseEnv,...on});
  const criteria={revision:'v1',authorizedSites:['cocil.com.br'],searchName:'tinta glasu semibrilho branco neve 18L',minimumRequirements:'lata 18 L'};
  const task={...job,requestId:'teste',itemIndex:0,researchAttempt:1,estimateProtocol:'hermes-item-v1',researchCriteria:criteria};
  const base={at:'2026-12-05T12:00:00Z',round:'exact',store:'cocil.com.br',stage:'search',code:'found'};
  const run=async (_t,body)=>({key:body.key,offers:[],candidates:[],analysisReason:'Nenhuma oferta comprovada.',
    researchEvents:[{...base,step:'reformulated',query:'tinta glasu https://evil.example/?token=SECRET neve 18L'},
      {...base,step:'invented',query:'glasu'},{...base,stage:'open',query:'tinta',step:'initial'}]});
  const exec=t=>executeJob(config,t,()=>assert.fail(),undefined,run);
  const traced=await exec({...task,researchTrace:'query-v1'});
  assert.deepEqual(traced.researchEvents,[{...base,step:'reformulated',query:'tinta glasu neve 18L'},{...base,query:'glasu'},{...base,stage:'open'}]);
  assert.doesNotMatch(JSON.stringify(traced),/SECRET|evil/);
  const legacy=await exec(task);
  assert.deepEqual(legacy.researchEvents,[base,base,{...base,stage:'open'}]);
});
