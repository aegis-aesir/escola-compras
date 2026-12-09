import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';
import { bridgeConfig, executeJob } from './client.mjs';
import { runOnce, startBridgeHeartbeat } from './runner.mjs';

const estimateJobs = new Set(['estimate_search', 'local_supplier_search', 'national_search']);
const operations = new Set(['search', 'extract', 'analyze', 'estimate_item']);
const runHelper = promisify(execFile);
const check = process.argv[2] === '--check';
const helper = check && process.argv[3] ? process.argv[3] : '/opt/ceea-hermes/solicitar.py';

function callOperational(_transport, request) {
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

const config = {
  ...(check ? {} : bridgeConfig({
    ESTRELAS_SITE_URL: process.env.ESTRELAS_SITE_URL,
    INTEGRATION_SECRET: process.env.INTEGRATION_SECRET,
    ESTRELAS_SITES_SERVICE_TOKEN: process.env.ESTRELAS_SITES_SERVICE_TOKEN,
  })),
  hermesResearch: {},
  contactsSync: false,
};

const offlineFetch = () => { throw new Error('Conexões com o Site estão desativadas no modo de checagem.'); };
const execute = job => {
  if (!estimateJobs.has(job.type)) throw new Error('Tarefa fora do escopo da estimativa.');
  return executeJob(config, job, check ? offlineFetch : fetch, undefined, callOperational);
};

if (check) {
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
