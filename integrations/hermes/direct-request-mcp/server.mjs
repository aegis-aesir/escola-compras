import {execFile} from 'node:child_process';
import {readFile,stat} from 'node:fs/promises';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';

const origin=new URL(process.env.CEEA_DIRECT_ORIGIN);
const production=origin.href==='https://ceea.colegioestrelas.com/';
if(!production && !(origin.hostname==='127.0.0.1'&&origin.protocol==='http:'&&origin.href===origin.origin+'/'))throw Error('Destino inválido.');
async function finishListing(id){
 const post=async(action,data)=>fetch(new URL('/mcp/'+action+'/'+id,origin),{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)});
 const claim=await post('claim',{});if(!claim.ok)throw Error('Falha ao verificar tarefa.');
 const task=await claim.json();if(!task.token)return;
 let evidence;
 try{
  const stdout=await new Promise((resolve,reject)=>{
   const proc=execFile('/opt/ceea-direct/verificar-modelo',[],{timeout:90000,maxBuffer:8192,env:{PATH:'/usr/bin:/bin'}},(err,out)=>err?reject(err):resolve(out));
   proc.stdin.on('error',()=>{});proc.stdin.end(JSON.stringify({url:task.url,model:task.model}));
  });
  evidence=JSON.parse(stdout);
 }catch{evidence={status:'not_confirmed',diagnostic:'source_unavailable'};}
 if(!(await post('finish',{token:task.token,evidence})).ok)throw Error('Resultado da verificação recusado.');
}
const file=process.env.CEEA_DIRECT_TOKEN_FILE;
const info=await stat(file);
if(!info.isFile()||info.uid!==process.getuid()||(info.mode&0o077)!==0)throw Error('Credencial privada necessária.');
const token=(await readFile(file,'utf8')).trim();
if(token.length<32)throw Error('Credencial inválida.');
const server=new McpServer({name:'ceea-compras-operacional',version:'0.1.0'});
for(const [name,description] of [
  ['preparar','Preparar a prévia da entrada individual preenchida pelo operador no Compras.'],
  ['registrar','Registrar a prévia confirmada pelo operador e reler o protocolo.'],
  ['consultar','Consultar um registro próprio pelo identificador.'],
]){
  server.registerTool(name,{description,inputSchema:z.object({id:z.string().uuid(),...(name==='consultar'?{previa:z.literal(true).optional()}:{})}).strict()},async({id,previa})=>{
    const response=await fetch(new URL('/mcp/'+name+'/'+id+(previa?'?previa=1':''),origin),{method:name==='consultar'?'GET':'POST',
      redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+token}});
    if(!response.ok)return {isError:true,content:[{type:'text',text:'Operação recusada ou indisponível ('+response.status+').'}]};
    let result=await response.json();
    if(production&&name==='registrar'&&result.status==='estimating'){
      await finishListing(id);
      const check=await fetch(new URL('/mcp/consultar/'+id,origin),{redirect:'error',headers:{Authorization:'Bearer '+token}});
      if(!check.ok)throw Error('Falha na releitura.');
      result=await check.json();
    }
    return {content:[{type:'text',text:JSON.stringify(result)}]};
  });
}
await server.connect(new StdioServerTransport());
