import assert from 'node:assert/strict';
import {build} from 'esbuild';
await build({entryPoints:['app/request-work.ts'],outfile:'outputs/request-work-test.mjs',bundle:true,platform:'node',format:'esm'});
const {requestWork,needsMyAction}=await import('../outputs/request-work-test.mjs');
const me=role=>({role,id:'autor'});
const sample={department:'TI',authorId:'autor',status:'general_review'};
for(const role of ['admin','geral'])assert.ok(needsMyAction(sample,me(role)));
for(const role of ['financeiro','administrativo','solicitante'])assert.ok(!needsMyAction(sample,me(role)));
for(const role of ['admin','administrativo','geral','solicitante','financeiro']){
 const r={...sample,status:'estimating'};
 assert.equal(requestWork(r).owner,'automatic');
 assert.equal(needsMyAction(r,me(role)),false);
}
assert.equal(requestWork({...sample,status:'correction',returnForCorrection:{due:'2026-12-10'}}).deadline,'2026-12-10');
assert.equal(needsMyAction({...sample,status:'correction'},{id:'outro',role:'solicitante'}),false);
assert.equal(requestWork({...sample,status:'admin_review',generalReturn:{reason:'Esclarecer'}}).owner,'adm');
assert.equal(requestWork({...sample,status:'admin_review',estimateExecuted:true}).section,'estimates');
assert.equal(requestWork({...sample,status:'admin_review',estimate:{method:'manual'}}).section,'estimates');
assert.equal(requestWork({...sample,neededBy:'2026-12-10'}).deadline,undefined);
assert.equal(needsMyAction({...sample,archived:{}},me('admin')),false);
console.log('PASS: responsáveis, pendências, prazos e etapas de pedidos atuais e legados.');
