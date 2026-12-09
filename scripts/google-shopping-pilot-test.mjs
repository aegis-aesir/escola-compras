import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cp, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, join} from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'ceea-shopping-'));
try {
  // Production installs the operational launcher alongside the OpenClaw modules.
  await cp('integrations/openclaw', dir, {recursive:true});
  const bridge = join(dir,'ponte-operacional.mjs');
  await cp('integrations/hermes/transporte/ponte-operacional.mjs', bridge);
  const executor = join(dir,'pesquisador-fixture');
  const script = resolve('integrations/hermes/shopping_fixture_executor.py');
  await writeFile(executor, `#!/bin/sh\nexec /usr/bin/python3 -I -B "${script}"\n`, {mode:0o700});
  const item = {name:'Tinta Glasu branco neve semibrilho 18 L',unit:'lata',quantity:1};
  function pilot(revision, researchTrace = 'shopping-v1') {
    const task = {id:'fixture-shopping', leaseToken:'fixture', requestId:'fixture-shopping',
      type:'estimate_search', estimateProtocol:'hermes-item-v1', researchTrace, item,
      researchCriteria:{searchName:item.name,minimumRequirements:'branco neve; semibrilho; 18 L',
        brandModel:'Glasu',brandPolicy:'required',allowSimilar:false,authorizedSites:['cocil.com.br','google-shopping'],revision},
      freightSimulation:{cep:'69086-665',quantity:1}};
    assert.doesNotMatch(JSON.stringify(task), /https?:|389|R\$/);
    const child = spawnSync(process.execPath,[bridge,'--check',executor],{
      input:JSON.stringify(task),encoding:'utf8',timeout:15000});
    assert.equal(child.status,0,child.stderr);
    return JSON.parse(child.stdout);
  }
  const accepted = pilot('fixture-products');
  assert.equal(accepted.outcome,'success');
  assert.equal(accepted.offers.length,1);
  const [offer] = accepted.offers;
  assert.equal(offer.analysis.priceAmount,389.90);
  assert.equal(offer.analysis.freight.status,'not_shown');
  assert.equal(offer.analysis.freight.amount,undefined);
  assert.ok(offer.consultedAt);
  assert.equal(accepted.candidates.length,0);
  assert.ok(accepted.researchEvents.some(e=>e.origin==='google_shopping'&&e.code==='verified'&&e.url===offer.url&&e.store==='cocil.com.br'));
  for (const [path, code] of [['3-6l','different_volume'],['marfim','incompatible'],['gelo','incompatible'],['parcela','unconfirmed_total']]) {
    assert.ok(accepted.researchEvents.some(e=>e.origin==='google_shopping'&&e.url?.includes(path)&&e.code===code),
      `descarte registrado para ${path}`);
  }
  assert.doesNotMatch(JSON.stringify(accepted),/SECRET|tracking|R\$ 0,01/);
  const direct = pilot('fixture-preserve-direct');
  assert.equal(direct.offers[0].analysis.priceAmount,420);
  assert.ok(direct.researchEvents.some(e=>e.origin==='google_shopping'&&e.code==='unavailable'));
  const unavailable = pilot('fixture-unavailable');
  const empty = pilot('fixture-empty');
  assert.deepEqual(unavailable.researchEvents.filter(e=>e.origin).map(e=>e.code),['unavailable']);
  assert.deepEqual(empty.researchEvents.filter(e=>e.origin).map(e=>e.code),['empty']);
  assert.ok(pilot('fixture-products','query-v1').researchEvents.every(e=>!e.origin));
  console.log('PASS fixture pesquisador + ponte --check: R$ 389,90, frete ausente, descarte 3,6 L/cores/parcelas, origem e URL, catálogo e indisponibilidade.');
} finally {
  await rm(dir,{recursive:true,force:true});
}
