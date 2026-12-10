import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';
import { bridgeConfig, executeJob } from './client.mjs';
import { runOnce, startBridgeHeartbeat } from './runner.mjs';

const estimateJobs = new Set(['estimate_search', 'local_supplier_search', 'national_search']);
const operations = new Set(['search', 'extract', 'analyze', 'estimate_item']);
const runHelper = promisify(execFile);

function callOperational(_transport, request, helper = '/opt/ceea-hermes/solicitar.py') {
  if (!operations.has(request.op)) throw new Error('Operação fora do escopo da estimativa.');
  const input = JSON.stringify(request) + '\n';
  if (Buffer.byteLength(input) > 24000) throw new Error('Entrada excessiva para a estimativa.');
  const execution = runHelper(helper, [], {
    timeout: request.op === 'estimate_item' ? 555000 : request.op === 'search' ? 45000 : 160000,
    maxBuffer: 256 * 1024,
    env: { PATH: '/usr/bin:/bin' },
  });
  execution.child.stdin.on('error', () => execution.child.kill());
  execution.child.stdin.end(input);
  return execution.then(({ stdout }) => JSON.parse(stdout));
}

const mode = process.argv[2];
const pilot = mode === '--pilot' || mode === '--pilot-active';
const config = pilot ? { hermesResearch: {} } : {
  ...bridgeConfig({
    ESTRELAS_SITE_URL: process.env.ESTRELAS_SITE_URL,
    INTEGRATION_SECRET: process.env.INTEGRATION_SECRET,
    ESTRELAS_SITES_SERVICE_TOKEN: process.env.ESTRELAS_SITES_SERVICE_TOKEN,
  }),
  hermesResearch: {},
  contactsSync: false,
};

const execute = (job, research = callOperational) => {
  if (!estimateJobs.has(job.type)) throw new Error('Tarefa fora do escopo da estimativa.');
  return executeJob(config, job, fetch, undefined, research);
};

if (pilot) {
  const { pilotJob, pilotEvidence, summarizePilot } = await import('./piloto.mjs');
  const { classifyEvidence, classifyFreight } = await import('./price-evidence.mjs');
  const job = pilotJob();
  let response;
  const result = await execute(job, async (transport, request) => {
    try {
      const candidate = mode === '--pilot' ? '/opt/ceea-hermes/solicitar-remoto.py' : undefined;
      response = await callOperational(transport, request, candidate);
      return response;
    } catch (error) {
      try { response = JSON.parse(error.stdout); } catch { /* Sem diagnóstico do executor. */ }
      throw error;
    }
  });
  const evidence = (result.offers ?? []).map(page => pilotEvidence(
    page, job, classifyEvidence(job.item, page), classifyFreight(job.item, page, job.freightSimulation),
  ));
  const report = summarizePilot(result, response, evidence);
  process.stdout.write(JSON.stringify(report) + '\n');
  process.exitCode = report.passed ? 0 : 1;
} else if (mode === '--check') {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const job = JSON.parse(input);
  const result = await execute(job);
  process.stdout.write(JSON.stringify(result) + '\n');
} else {
  const stopHeartbeat = startBridgeHeartbeat(config);
  try {
    for (;;) {
      try {
        const { processed } = await runOnce(config, { execute });
        console.log(`Ciclo do Operacional concluído: ${processed} tarefa(s) de pesquisa.`);
      } catch {
        console.error('Ciclo de estimativas não concluído.');
      }
      await wait(60000);
    }
  } finally {
    stopHeartbeat();
  }
}
