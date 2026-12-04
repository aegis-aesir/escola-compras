'use client';
import {useRef,useState} from 'react';
import {money,type Purchase} from './model';
import {estimateLinesTotal,markupAmount,estimateIcmsSuspended,estimateEditableOrigins,estimateFreight,estimateIcms,freightPercentLabel,type EstimateLine,type EstimateView,type IcmsPolicy} from './estimate-lines';
import {brazilStates,icmsTableLabel,ufs} from './estimate-icms';
import {estimateCoverage} from './estimate-coverage';
import {defaultEstimateCriteria,savedItemCriteria} from './estimate-criteria';
import {schoolFreightDestinationLabel} from './school-destination';

// Revisão da estimativa por item (E1, ticket 03): origem de cada valor, preenchimento só dos
// itens sem preço automático e histórico de quem preencheu.
const when=(at:string)=>new Date(at).toLocaleString('pt-BR',{timeZone:'America/Manaus'});
const day=(d?:string)=>d?.split('-').reverse().join('/');
export function originLabel(l:EstimateLine){
  const by=l.author&&l.author!=='Sistema'?' · '+l.author+' · '+when(l.at):'';
  return {automatic:'Automático',to_check:'A conferir',accepted:'Aceito'+by,manual:'Manual'+by,not_applicable:'Não se aplica',awaiting_accountant:'Aguardando contador',pending:'Pendência'}[l.origin];
}

export function EstimateSources({request:r,estimate}:{request:Purchase;estimate:EstimateView}){
  return <>{estimate.lines.filter(l=>l.kind==='product'&&l.value!==null).map(l=>{const i=l.itemIndex!;return <div className={l.origin==='to_check'?'source-row estimate-to-check':'source-row'} key={i}><strong>{r.items[i]?.name}: {money(l.value!)} / {r.items[i]?.unit}</strong>{l.sourceUrl?<a href={l.sourceUrl} target="_blank" rel="noopener noreferrer">{l.sourceName} ↗</a>:<span>{l.sourceName}</span>}{l.localSource&&<small>Consulta em loja local</small>}<small>Origem: {originLabel(l)} · Consulta em {day(l.researchedOn)}</small>{(l.origin==='to_check'||l.origin==='accepted')&&l.reason&&<small>{l.reason}</small>}</div>})}</>;
}

function EstimateSourceFields({line,index}:{line:EstimateLine;index:number}){
  const [local,setLocal]=useState(line.localSource===true);
  return <>
    <label><input type="checkbox" name={'localSource'+index} checked={local} onChange={e=>setLocal(e.target.checked)}/> Consulta em loja local, sem link</label>
    {!local&&<label className="field"><span>Link da fonte</span><input type="url" name={'url'+index} required placeholder="https://…" defaultValue={line.sourceUrl}/></label>}
  </>;
}

export function EstimateItemFill({request:r,estimate,busy,send,freightPercent,icms,onDirtyChange}:{request:Purchase;estimate:EstimateView;busy:boolean;send:(action:string,extra?:object)=>Promise<boolean>;freightPercent?:number;icms?:IcmsPolicy;onDirtyChange:(dirty:boolean)=>void}){
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Manaus'}).format(new Date());
  const editable=estimate.lines.filter(l=>l.kind==='product');
  const history=(r.estimateEditHistory||[]).filter(h=>h.at>=estimate.recordedAt);
  const itemsBlock=useRef<HTMLDivElement>(null);
  const [edited,setEdited]=useState<Set<number|string>>(new Set());
  function mark(key:number|string){setEdited(current=>new Set([...current,key]));onDirtyChange(true)}
  function saved(){setEdited(new Set());onDirtyChange(false)}
  function readEntry(form:HTMLFormElement){
    const f=new FormData(form), i=Number(form.dataset.itemIndex);
    return {
      itemIndex:i, unitPrice:Number(f.get('price'+i)), lineDiscount:Number(f.get('discount'+i)),
      ...(f.get('freight')?{freight:Number(f.get('freight'))}:{}),
      sourceName:String(f.get('name'+i)||''), localSource:f.has('localSource'+i),
      sourceUrl:String(f.get('url'+i)||''), researchedOn:String(f.get('date'+i)||'')
    };
  }
  const generalDiscount=useRef<HTMLInputElement>(null);
  const markup=useRef<HTMLInputElement>(null);
  async function saveAll(){
    if(!markup.current?.reportValidity())return;
    if(!generalDiscount.current?.reportValidity())return;
    const forms=Array.from(itemsBlock.current?.querySelectorAll('form')??[]).filter(form=>edited.has(Number(form.dataset.itemIndex)));
    if(!edited.size||forms.some(form=>!form.reportValidity()))return;
    if(await send('estimate_item',{changedValuesOnly:true,entries:forms.map(readEntry),markupPercent:Number(markup.current.value),orderDiscount:Number(generalDiscount.current.value)}))saved();
  }
  const form=(l:EstimateLine)=>{const i=l.itemIndex!,item=r.items[i],freight=estimate.lines.find(row=>row.kind==='freight'&&row.itemIndex===i);return <form key={i+':'+l.at+':'+freight?.at} className="decision-box" data-item-index={i} onChange={()=>mark(i)} onSubmit={async e=>{e.preventDefault();if([...edited].some(key=>key!==i))return;if(await send('estimate_item',{changedValuesOnly:true,entries:[readEntry(e.currentTarget)]}))saved()}}>
    <h4>{item.name} · {item.quantity} {item.unit}</h4>
    <div className="budget-fields"><label className="field"><span>Valor unitário (R$)</span><input name={'price'+i} required type="number" min="0.01" step="0.01" defaultValue={l.value==null?undefined:l.grossUnitPrice??Math.round((l.value+(l.unitDiscount??0))*100)/100}/></label>
    <label className="field"><span>Desconto sobre o total deste item (R$)</span><input type="number" min="0" step="0.01" name={'discount'+i} defaultValue={l.lineDiscount??Math.round((l.unitDiscount??0)*item.quantity*100)/100}/></label>
    {r.form?.kind!=='digital'&&freight?.origin!=='not_applicable'&&<label className="field"><span>Frete para {item.quantity} {item.unit} (R$)</span><input name="freight" required={freight?.value!=null} type="number" min="0" step="0.01" defaultValue={freight?.value??''} placeholder="Não informado"/></label>}</div>
    <details open={!l.sourceName||(!l.sourceUrl&&!l.localSource)}><summary>Fonte e data da consulta</summary><label className="field"><span>Loja ou fonte</span><input name={'name'+i} required minLength={2} defaultValue={l.sourceName}/></label>
    <EstimateSourceFields key={r.id} line={l} index={i}/>
    <label className="field"><span>Data da consulta</span><input type="date" name={'date'+i} required max={today} defaultValue={l.researchedOn||today}/></label>
    </details><button className="button primary" disabled={busy||!edited.has(i)||[...edited].some(key=>key!==i)}>Salvar valores do item</button>
    {l.origin==='to_check'&&l.value!=null&&<button type="button" disabled={busy||edited.size>0} className="button secondary" onClick={()=>void send('accept_estimate_item',{itemIndex:i})}>Aceitar preço conferido</button>}
    {freight?.origin==='to_check'&&freight.value!=null&&<button type="button" disabled={busy||edited.size>0} className="button secondary" onClick={()=>void send('accept_estimate_item',{itemIndex:i,kind:'freight'})}>Aceitar frete conferido</button>}</form>};
  // Ticket 04: refazer só a busca do item, com o critério salvo ou o padrão do pedido.
  const redo=(i:number)=>{const saved=savedItemCriteria(r,i);const criteria=saved?{authorizedSites:saved.authorizedSites??defaultEstimateCriteria(r.items[i]).authorizedSites,searchName:saved.searchName,minimumRequirements:saved.minimumRequirements,allowSimilar:saved.allowSimilar,brandPolicy:saved.brandPolicy,brandModel:saved.brandModel}:defaultEstimateCriteria(r.items[i]);return send('research_item',{itemIndex:i,criteria})};
  const value=(l:EstimateLine)=>l.searchRevision?'busca em andamento':l.origin==='not_applicable'?'não se aplica':l.origin==='awaiting_accountant'?'aguardando contador':l.value===null?'pendência':money(l.value);
  const label=(h:NonNullable<Purchase['estimateEditHistory']>[number])=>h.kind==='icms'?(h.action==='accept'?'ICMS a conferir aceito':h.action==='icms_table'?'ICMS calculado pela tabela vigente':h.line.originState&&h.line.originStateSource==='manual'?'origem '+h.line.originState+' informada':'ICMS informado · '+h.line.sourceName):h.kind==='freight'?(h.action==='accept'?'frete a conferir aceito':h.action==='freight_percent'?'frete calculado pelo percentual':h.action==='research_result'?'frete da loja na nova busca':'frete informado · '+h.line.sourceName):h.action==='research'?'nova busca solicitada':h.action==='research_result'?'resultado da nova busca':h.action==='accept'?'valor a conferir aceito':h.line.sourceName;
  const products=estimate.lines.filter(l=>l.kind==='product');
  return <section className="note" aria-label="Revisão da estimativa por item"><h3>Valores por item</h3><p className="muted">Confira os valores da pesquisa e ajuste o que precisar antes de enviar à Diretoria Geral.</p>
    <div ref={itemsBlock}>{editable.map(form)}</div>
    <div className="budget-fields"><label className="field"><span>Desconto geral da compra (R$, opcional)</span><input key={r.id} ref={generalDiscount} onChange={()=>mark('order')} type="number" min="0" step="0.01" defaultValue={estimate.orderDiscount??0}/><small>Para desconto adicional da loja sobre o pedido inteiro. Grave em Salvar todos os itens.</small></label><label className="field"><span>Acréscimo sobre o total (%, opcional)</span><input ref={markup} onChange={()=>mark('order')} type="number" min="0" step="0.01" defaultValue={estimate.markupPercent??0}/><small>Aplicado depois dos descontos, incluindo o frete.</small></label></div>
    {editable.length>0&&<button type="button" className="button primary" disabled={busy||!edited.size} onClick={()=>void saveAll()}>Salvar todos os itens</button>}
    <fieldset disabled={edited.size>0||busy}>{typeof freightPercent==='number'&&r.form?.kind!=='digital'&&<button type="button" className="text-button" disabled={busy} onClick={()=>void send('estimate_freight_percent')}>Recalcular fretes pelo percentual</button>}
    <EstimateIcmsFill request={r} estimate={estimate} busy={busy} send={send} icms={icms}/>
    <div className="actions">{products.map(l=>{const i=l.itemIndex!;return <button type="button" key={i} className="button secondary" disabled={busy||!!l.searchRevision} onClick={()=>void redo(i)}>{l.searchRevision?'Busca em andamento: '+r.items[i]?.name:'Refazer busca de '+r.items[i]?.name}</button>})}</div>
    </fieldset>
    {history.length>0&&<details><summary>Histórico do preenchimento ({history.length})</summary>{history.map((h,k)=><div className="source-row" key={k}><strong>{h.kind==='freight'?'Frete de ':h.kind==='icms'?'ICMS de ':''}{r.items[h.itemIndex]?.name}: {value(h.previous)} → {value(h.line)}</strong><small>{h.actor} · {when(h.at)} · {label(h)}</small></div>)}</details>}
  </section>;
}

function EstimateIcmsFill({request:r,estimate,busy,send,icms}:{request:Purchase;estimate:EstimateView;busy:boolean;send:(action:string,extra?:object)=>Promise<boolean>;icms?:IcmsPolicy}){
  if(r.form?.kind==='digital')return null;
  const lines=r.items.map((_,i)=>estimate.lines.find(l=>l.kind==='icms'&&l.itemIndex===i));
  const scopeFields=r.items.map((item,i)=>item.subscription?null:<label key={i} className="field"><span>Compra prevista · {item.name}</span><select disabled={busy} value={lines[i]?.purchaseScope||(lines[i]?.originStateSource==='manual'?(lines[i]?.originState==='AM'?'local':'outside'):'')} onChange={e=>void send('estimate_icms',{entries:[{itemIndex:i,purchaseScope:e.target.value}]})}><option value="" disabled>Selecione a origem</option><option value="local">Local · Manaus ou outra cidade do AM</option><option value="outside">Fora do Amazonas</option></select></label>);
  if(estimateIcmsSuspended)return <div><h4>Origem da compra</h4>{scopeFields}</div>;
  if(!icms?.enabled)return <div aria-label="ICMS estimado por item"><h4>Origem da compra e ICMS estimado</h4>{scopeFields}{lines.some(l=>l?.origin!=='not_applicable')&&<p className="muted">Aguardando contador: o cálculo do ICMS para compras de outro estado está desligado.</p>}</div>;
  const table=icms.table;
  const recalc=r.items.some((item,i)=>{const l=lines[i];return !item.subscription&&(!l||l.origin==='awaiting_accountant'||l.origin==='pending'||!!table&&l.icmsTableFrom!==undefined&&l.icmsTableFrom!==table.validFrom&&!(l.origin==='manual'&&l.icmsRate===undefined))});
  const forms=(i:number,l?:EstimateLine)=><>
    <form className="decision-box" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);const exception=String(f.get('icmsException'+i)||'');await send('estimate_icms',{entries:[{itemIndex:i,uf:String(f.get('icmsUf'+i)||''),...(exception?{exception}:{})}]})}}>
      <label className="field"><span>UF de origem da loja</span><select name={'icmsUf'+i} required defaultValue={l?.originState||''}><option value="">Selecione…</option>{ufs.map(u=><option key={u} value={u}>{u} — {brazilStates[u]}</option>)}</select></label>
      {!!table?.exceptions?.length&&<label className="field"><span>Exceção (opcional)</span><select name={'icmsException'+i} defaultValue={l?.icmsException||''}><option value="">Sem exceção</option>{table.exceptions.map(x=><option key={x.label} value={x.label}>{x.label} ({x.rate}%)</option>)}</select></label>}
      <button className="button primary" disabled={busy||!table}>Calcular ICMS pela UF de origem</button></form>
    <details><summary>Informar valor do ICMS manualmente</summary><form className="decision-box" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);await send('estimate_icms',{entries:[{itemIndex:i,value:Number(f.get('icms'+i)),sourceName:String(f.get('icmsSource'+i)||'')}]})}}>
      <label className="field"><span>ICMS estimado do item (R$)</span><input name={'icms'+i} required type="number" min="0" step="0.01" defaultValue={l?.origin==='manual'&&l.icmsRate===undefined?l.value??undefined:undefined}/></label>
      <label className="field"><span>Fonte ou justificativa do ICMS</span><input name={'icmsSource'+i} required minLength={2} defaultValue={l?.origin==='manual'&&l.icmsRate===undefined?l.sourceName:undefined}/></label>
      <button className="button primary" disabled={busy}>Salvar ICMS deste item</button></form></details></>;
  return <div aria-label="ICMS estimado por item"><h4>ICMS estimado</h4>{scopeFields}<p className="muted">Diferença de alíquota (DIFAL) nas compras de outro estado: alíquota interna do AM menos a interestadual da UF de origem, sobre produto + frete do item. Loja do Amazonas: não se aplica. Referência de custo, não apuração fiscal. {table?'Tabela do Master: '+icmsTableLabel(table)+'.':'Tabela de ICMS vigente ainda não cadastrada pelo Master.'}</p>
    {recalc&&table&&<div className="actions"><button type="button" className="button secondary" disabled={busy} onClick={()=>void send('estimate_icms_table')}>Calcular ICMS pela tabela vigente</button></div>}
    {r.items.map((item,i)=>{const l=lines[i];
      if(item.subscription||!l||l.origin==='awaiting_accountant'||l.origin==='accepted')return null;
      if(l.origin==='not_applicable')return l.originState?<details key={i}><summary>Corrigir origem de {item.name} (loja do Amazonas)</summary>{forms(i,l)}</details>:null;
      if(l.origin==='automatic')return <div key={i} className="source-row" role="group" aria-label={'ICMS de '+item.name}><strong>ICMS: {item.name} — {money(l.value!)}</strong>{l.reason&&<small>{l.reason}</small>}</div>;
      if(l.origin==='to_check'&&l.value!==null)return <div key={i} className="decision-box estimate-to-check" role="group" aria-label={'ICMS a conferir de '+item.name}><h5>ICMS a conferir: {item.name} — {money(l.value)}</h5>{l.reason&&<p>{l.reason}</p>}<div className="actions"><button type="button" className="button primary" disabled={busy} onClick={()=>void send('accept_estimate_item',{itemIndex:i,kind:'icms'})}>Aceitar ICMS de {item.name}</button></div><details><summary>Substituir ICMS</summary>{forms(i,l)}</details></div>;
      if(l.origin==='manual')return <details key={i}><summary>Corrigir ICMS manual de {item.name}</summary>{forms(i,l)}</details>;
      return <div key={i}><h5>Informar origem ou ICMS de {item.name}</h5><small>{l.reason}</small>{forms(i,l)}</div>})}
  </div>;
}

// Composição da estimativa (tickets 06 e 08): produtos, frete, ICMS e total geral em colunas e
// linhas separadas, para a Diretoria Administrativa e a Diretoria Geral. Cada parcela entra uma vez.
export function EstimateComposition({request:r,estimate}:{request:Purchase;estimate:EstimateView}){
  const coverage=estimateCoverage(r,estimate);
  const freightOf=(i:number)=>estimate.lines.find(l=>l.kind==='freight'&&l.itemIndex===i);
  const whole=estimate.lines.find(l=>l.kind==='freight'&&l.itemIndex===undefined);
  const freight=estimateFreight(estimate),icms=estimateIcms(estimate),products=Math.round((estimateLinesTotal(estimate.lines,r.items)-freight-icms)*100)/100;
  const cell=(l?:EstimateLine)=>!l?'Não informado':l.origin==='not_applicable'?'Não se aplica':l.origin==='awaiting_accountant'?'Aguardando contador':l.value===null?(l.origin==='to_check'?'A conferir':'Pendente'):money(l.value);
  return <div className="table-scroll"><table className="budget-table estimate-composition"><caption>Composição da estimativa</caption><thead><tr><th>Item</th><th>Subtotal dos produtos</th><th>Frete estimado</th><th>Origem do frete</th></tr></thead><tbody>
    {r.items.map((item,i)=>{const p=estimate.lines.find(l=>l.kind==='product'&&l.itemIndex===i),f=freightOf(i);return <tr key={i}><td>{item.name} · {item.quantity} {item.unit}</td><td>{p?.value!=null?<><strong>{money(Math.round(p.value*item.quantity*100)/100)}</strong><br/>{item.quantity} × {money(p.grossUnitPrice??(p.value+(p.unitDiscount??0)))} por {item.unit}{!!p.lineDiscount&&<small>Desconto do item · {money(p.lineDiscount)}</small>}{!!p.unitDiscount&&<small>Desconto aplicado por unidade · {money(p.unitDiscount)}</small>}</>:'Pendente'}</td><td>{whole?'—':cell(f)}</td><td>{whole||!f?'—':originLabel(f)}</td></tr>})}
  </tbody><tfoot><tr><th>Produtos</th><td>{coverage.known?money(products):'Não informado'}</td><td></td><td></td></tr><tr><th>Frete estimado</th><td></td><td>{whole?cell(whole):coverage.hasFreight?money(freight):r.form?.kind==='digital'?'Não se aplica':'Não informado'}</td><td>{whole?originLabel(whole):''}</td></tr>{!!estimate.orderDiscount&&<tr><th>Desconto geral</th><td>− {money(estimate.orderDiscount)}</td><td colSpan={2}/></tr>}{!!estimate.markupPercent&&<tr><th>Acréscimo ({estimate.markupPercent}%)</th><td>{money(markupAmount(products+freight+icms-(estimate.orderDiscount??0),estimate.markupPercent))}</td><td colSpan={2}/></tr>}<tr><th>{coverage.partial?'Total parcial':'Total geral'}</th><td colSpan={3}><strong>{coverage.hasAmount?money(estimate.total):'Não informado'}</strong></td></tr></tfoot></table></div>;
}
