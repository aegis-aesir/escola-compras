import { readdir, readFile, rename, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { bridgeConfig, callSite, executeJob } from './client.mjs';
import {runContactSync} from './contact-sync.mjs';
import {hasMessageSelection} from './selected-message.mjs';

export function startBridgeHeartbeat(config, {
  site = body => callSite(config, body),
  intervalMs = 30000,
} = {}) {
  let timer;
  let stopped = false;
  let failed = false;
  async function report() {
    try {
      await site({op: 'monitor_heartbeat'});
      failed = false;
    } catch {
      if (!failed) console.error('Sinal de atividade da ponte indisponível.');
      failed = true;
    }
    if (!stopped) timer = setTimeout(report, intervalMs);
  }
  void report();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export async function runOnce(config,options={}) {
  const site=options.site||((body)=>callSite(config,body));
  const execute=options.execute||((job)=>executeJob(config,job));
  const stateDir=options.stateDir||process.env.ESTRELAS_STATE_DIR;
  if(!stateDir||!path.isAbsolute(stateDir))throw new Error('Configure ESTRELAS_STATE_DIR como pasta absoluta e privada.');
  await mkdir(stateDir,{recursive:true});
  // Replay acknowledgements, never the underlying message. A crash after a send
  // and before this journal is written leaves a server-side uncertain lease.
  for(const name of (await readdir(stateDir)).filter(n=>/^[a-f0-9]{64}\.result\.json$/.test(n))) {
    const file=path.join(stateDir,name);
    const result=JSON.parse(await readFile(file,'utf8'));
    try{await site({op:'result',result});await rename(file,file+'.done')}
    catch(e){if([400,409,413].includes(e.status))await rename(file,file+'.review');else throw new Error('Resultado pendente de confirmação no Site. Confira a tarefa antes de continuar.');}
  }
  const inbox=options.inboxDir||process.env.ESTRELAS_INBOX_DIR;
  if(inbox) {
    if(!path.isAbsolute(inbox))throw new Error('ESTRELAS_INBOX_DIR deve ser absoluta.');
    await mkdir(inbox,{recursive:true});
    let selectedCount=0;
    for(const name of (await readdir(inbox)).filter(n=>/^[a-f0-9]{64}\.json$/.test(n))) {
      const file=path.join(inbox,name);let message;
      try {message=JSON.parse(await readFile(file,'utf8'))}catch{continue}
      if(!hasMessageSelection(message))continue; // Preserve old backlog, never opt it in.
      if(selectedCount++>=50)break;
      try{await site({op:'inbox',message});await rename(file,file+'.done')}
      catch(e){if([400,409].includes(e.status))await rename(file,file+'.review');else throw e}
    }
  }
  // A missing/old contacts source must never stop inbox processing or research.
  let contacts;
  if(config.contactsSync===true) {
    try{contacts=await (options.syncContacts||runContactSync)(config,{site});}
    catch{contacts={error:'A sincronização de contatos não foi concluída; confira a agenda.'};}
  }
  const {job}=await site({op:'poll',canSend:config.canSend,researchProtocol:'criteria-v1',...(config.hermesResearch?{estimateProtocol:'hermes-item-v1'}:{}),...(config.testSendGrant?{testSendGrant:config.testSendGrant}:{})});
  if(!job)return {processed:0,...(contacts?{contacts}:{})};
  const result=await execute(job);
  const file=path.join(stateDir,createHash('sha256').update(job.id+job.leaseToken).digest('hex')+'.result.json');
  const temporary=file+'.'+randomUUID()+'.tmp';
  await writeFile(temporary,JSON.stringify(result),{flag:'wx',mode:0o600});
  await rename(temporary,file);
  await site({op:'result',result});
  await rename(file,file+'.done');
  return {processed:1,...(contacts?{contacts}:{})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) {
  const loop=process.argv.includes('--loop');
  let stopHeartbeat;
  try {
    const config=bridgeConfig();
    if(loop)stopHeartbeat=startBridgeHeartbeat(config);
    do {
      try{const result=await runOnce(config);console.log(`Ciclo concluído: ${result.processed} tarefa(s). Envio ${config.canSend?'habilitado na ponte':'desativado na ponte'}.`)}
      catch{console.error('Ciclo não concluído. Confira configurações e tarefas no painel; detalhes privados não são registrados.');if(!loop)process.exitCode=1}
      if(loop)await new Promise(resolve=>setTimeout(resolve,60000));
    }while(loop);
  }catch{console.error('Ponte não configurada. Consulte INTEGRACOES.md.');process.exitCode=1}
  finally{stopHeartbeat?.()}
}
