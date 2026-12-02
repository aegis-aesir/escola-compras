'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { money, type Item, type Purchase, type Snapshot } from './model';
import { requestSections, type FieldDef, type FieldSection } from './budget-fields';
import { subscriptionTotal, type BudgetForm, type BudgetKind, type PreliminaryReference, type Subscription } from './budget';

import type {RequestDraftValues} from './request-draft';

export const budgetKindLabels:Record<BudgetKind,string>={monthly:'Orçamento mensal',emergency:'Solicitação emergencial',digital:'Assinaturas digitais'};
export function BudgetField({label,children}:{label:string;children:ReactNode}){return <label className="field"><span>{label}</span>{children}</label>}
export function BudgetFields({sections,values,onChange,readOnly=false,required=true,lockedKeys=[]}:{sections:FieldSection[];values:Record<string,string|number|boolean>;onChange?:(key:string,value:string|number|boolean)=>void;readOnly?:boolean;required?:boolean;lockedKeys?:string[]}){
 const control=(f:FieldDef)=>{const value=values[f.key];if(readOnly)return <div className="budget-read-value">{typeof value==='boolean'?(value?'Sim':'Não'):value!==undefined&&value!==''?String(value):'Não informado'}</div>;const props={id:`budget-${f.key}`,required:required&&f.required,disabled:!onChange||lockedKeys.includes(f.key)};
 if(f.type==='checkbox')return <input {...props} type="checkbox" checked={value===true} onChange={e=>onChange?.(f.key,e.target.checked)}/>;
 if(f.type==='textarea')return <textarea {...props} rows={3} maxLength={5000} value={String(value??'')} onChange={e=>onChange?.(f.key,e.target.value)}/>;
 if(f.type==='select')return <select {...props} value={String(value??'')} onChange={e=>onChange?.(f.key,e.target.value)}><option value="">Selecione…</option>{f.options?.map(o=><option key={o}>{o}</option>)}</select>;
 return <input {...props} type={f.type} min={f.type==='number'?0:undefined} step={f.type==='number'?(f.integer?'1':'0.01'):undefined} max={f.max} maxLength={f.type==='text'?500:undefined} value={typeof value==='boolean'?'':value??''} onChange={e=>onChange?.(f.key,f.type==='number'&&e.target.value!==''?Number(e.target.value):e.target.value)}/>;
 };
 return <>{sections.map(section=><fieldset className="budget-section" key={section.title}><legend>{section.title}</legend><div className="budget-fields">{section.fields.map(f=><div key={f.key} className={f.type==='textarea'?'budget-wide':undefined}><BudgetField label={f.label+(f.required&&!readOnly?' *':'')}>{control(f)}</BudgetField></div>)}</div></fieldset>)}</>;
}
const unitOptions = [
 ['un.', 'Unidade'], ['caixa', 'Caixa'], ['pacote', 'Pacote'], ['resma', 'Resma'],
 ['rolo', 'Rolo'], ['par', 'Par'], ['jogo', 'Jogo'], ['kit', 'Kit'], ['frasco', 'Frasco'],
 ['kg', 'Quilograma (kg)'], ['g', 'Grama (g)'], ['L', 'Litro (L)'], ['mL', 'Mililitro (mL)'],
 ['m', 'Metro (m)'], ['m²', 'Metro quadrado (m²)'], ['hora', 'Hora'], ['diária', 'Diária'],
 ['serviço', 'Serviço'], ['licença', 'Licença'], ['usuário', 'Usuário'],
] as const;

function UnitField({unit, onChange}:{unit:string; onChange:(value:string)=>void}) {
 const [custom, setCustom] = useState(false);
 const other = custom || !unitOptions.some(([value]) => value === unit);
 return <>
  <BudgetField label="Unidade *">
   <select value={other ? '' : unit} onChange={event => {
    const value = event.target.value;
    setCustom(value === '');
    onChange(value);
   }}>
    {unitOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    <option value="">Outra unidade</option>
   </select>
  </BudgetField>
  {other && <BudgetField label="Informe a unidade *"><input required maxLength={30} value={unit} onChange={event => onChange(event.target.value)}/></BudgetField>}
 </>;
}

const blankSubscription=():Subscription=>({plan:'',cycle:'Mensal',start:'',end:'',cycles:1,currency:'BRL',pricePerCycle:0});
const blankItem=(kind:BudgetKind):Item=>({name:'',quantity:1,unit:kind==='digital'?'licença':'un.',spec:'',category:'',...(kind==='digital'?{subscription:blankSubscription()}:{})});
const blankReference=():PreliminaryReference=>({itemIndex:0,supplier:'',currency:'BRL',reference:''});

export default function BudgetRequestForm({data,busy,error,onSave,request,draft,onDraftChange,attachments,submitBlockedReason,submitLabel,resubmission=false,guideSector=false}:{data:Snapshot;busy:boolean;error:string;onSave:(values:unknown)=>void;request?:Purchase;draft?:RequestDraftValues;attachments?:ReactNode;onDraftChange?:(values:RequestDraftValues)=>void;submitBlockedReason?:string;submitLabel?:string;resubmission?:boolean;guideSector?:boolean}){
 const original=request?.form;
 const [kind,setKind]=useState<BudgetKind>(draft?.kind??original?.kind??'monthly');
 const [fields,setFields]=useState<BudgetForm['fields']>({...draft?.fields??original?.fields});
 const [items,setItems]=useState<Item[]>(draft?.items??request?.items.map(i=>({...i,subscription:i.subscription?{...i.subscription}:undefined}))??[blankItem(draft?.kind??'monthly')]);
 const [subscriptionPrices,setSubscriptionPrices]=useState<Record<number,string>>(()=>draft?.subscriptionPrices??Object.fromEntries((request?.items??[]).flatMap((item,index)=>item.subscription?[[index,String(item.subscription.pricePerCycle)]]:[])));
 const [references,setReferences]=useState<PreliminaryReference[]>(draft?.references??original?.references.map(r=>({...r}))??[]);
 const [accepted,setAccepted]=useState(false),[localError,setLocalError]=useState('');
 const [basic,setBasic]=useState({title:draft?.title??request?.title??'',department:draft?.department??request?.department??data.me.department,neededBy:draft?.neededBy??request?.neededBy??'',reason:draft?.reason??request?.reason??''});
 const setField=(key:string,value:string|number|boolean)=>setFields(v=>({...v,[key]:value}));
 const editItem=(index:number,patch:Partial<Item>)=>setItems(current=>current.map((item,i)=>i===index?{...item,...patch}:item));
 const editSubscription=(index:number,patch:Partial<Subscription>)=>editItem(index,{subscription:{...blankSubscription(),...items[index].subscription,...patch}});
 function changeKind(next:BudgetKind){if(guided)setStep(0);setKind(next);setAccepted(false);setItems(current=>current.map(item=>({...item,...(next==='digital'?{subscription:item.subscription??blankSubscription(),unit:item.unit==='un.'?'licença':item.unit}:{})})));}
 function removeItem(index:number){setItems(current=>current.filter((_,i)=>i!==index));setSubscriptionPrices(current=>Object.fromEntries(Object.entries(current).filter(([key])=>Number(key)!==index).map(([key,value])=>[Number(key)>index?Number(key)-1:Number(key),value])));setReferences(current=>current.filter(r=>r.itemIndex!==index).map(r=>({...r,itemIndex:r.itemIndex>index?r.itemIndex-1:r.itemIndex})));}
 const totalCents=items.reduce((sum,item)=>sum+(item.estimatedUnitPrice!==undefined?Math.round(item.quantity*item.estimatedUnitPrice*100):0),0);
 const totals=kind==='digital'?items.map(subscriptionTotal):[];
 const knownCount=kind==='digital'?totals.filter((t,index)=>t.complete&&t.total!==null&&subscriptionPrices[index]!==undefined&&subscriptionPrices[index]!=='').length:items.filter(item=>item.estimatedUnitPrice!==undefined).length;
 const complete=kind==='digital'?totals.every(t=>t.complete):items.every(i=>i.estimatedUnitPrice!==undefined);
 const total=kind==='digital'?totals.reduce((sum,t)=>sum+Math.round((t.total??0)*100),0)/100:totalCents/100;
 const guided=data.me.role==='solicitante'&&guideSector&&!request&&!resubmission;
 const [step,setStep]=useState<number>(()=>draft?.guideStep==='review'?Infinity:draft?.guideStep??0);
 const followUps:Record<string,boolean>={
  requestTypeOther:fields.requestType==='Outro',supplierReason:!!fields.indicatedSupplier,
  planningFailureReason:fields.planningFailure==='Sim',integrationDetails:fields.integrations==='Sim',
  equivalentLicenseReason:fields.equivalentLicense==='Sim',
 };
 const sections=requestSections(kind,2).map(section=>({...section,fields:section.fields.map(field=>{
  const required=Boolean(field.required||followUps[field.key]);
  const groupHint=field.type==='checkbox'&&field.key.startsWith('risk')?' — selecione pelo menos um risco':'';
  return {...field,required,label:required?field.label:field.label+' (opcional)'+groupHint};
 })}));
 const sectorChecks=sections.filter(section=>section.fields.some(field=>field.key==="stockVerified"));
 const beforeItems=sections.filter(section=>!sectorChecks.includes(section));
 const questionsFor=(sections:FieldSection[])=>sections.flatMap(section=>{
  const questions:{section:string;field:FieldDef;checks:FieldDef[]}[]=[];
  for(const field of section.fields){
   if(followUps[field.key]===false)continue;
   const previous=questions[questions.length-1];
   if(field.type==='checkbox'&&previous?.checks.length)previous.checks.push(field);
   else questions.push({section:section.title,field,checks:field.type==='checkbox'?[field]:[]});
  }
  return questions;
 });
 const wording:Record<string,string>={
  responsible:'Quem é responsável por esta solicitação?',role:'Qual é o cargo ou função dessa pessoa?',
  deliveryLocation:'Onde os itens serão usados ou entregues?',purpose:'Para que o setor precisa deles?',
  classification:'A necessidade estava prevista? Ela é recorrente ou pontual?',requestPriority:'Qual é a prioridade?',
  requestType:'De que tipo de solicitação o setor precisa?',stockVerified:'Você já conferiu o estoque ou a disponibilidade?',
  duplicationVerified:'Você verificou se já existe um pedido igual?',quantityVerified:'As quantidades foram conferidas?',
 };
 const prompts=['Qual modelo de solicitação você quer preencher?','Qual é o título da necessidade?','Qual setor está solicitando?','Há uma data específica para atender à necessidade?','Por que o setor precisa fazer esta solicitação?'];
 const initialQuestions=questionsFor(beforeItems);
 const itemQuestions=items.flatMap((item,index)=>{
  const fields=['name','quantity','unit','category','brand','spec'];
  if(kind==='digital'){
   fields.push('plan','cycle','start','end','cycles','currency','pricePerCycle');
   if(item.subscription?.currency!=='BRL'){
    fields.push('exchangeRate');
    if(item.subscription?.exchangeRate!==undefined||item.subscription?.exchangeDate)fields.push('exchangeDate');
   }
  }else fields.push('estimatedUnitPrice');
  return fields.map(field=>({index,field}));
 });
 const steps=[...initialQuestions,...itemQuestions.map(()=>undefined),undefined,...questionsFor(sectorChecks)];
 const itemStep=initialQuestions.length+prompts.length, referenceStep=steps.length+prompts.length, attachmentStep=referenceStep+1, reviewStep=attachmentStep+1;
 const reviewing=!guided||step===Infinity||step>=reviewStep;
 const guideStep=guided?(reviewing?'review':step):draft?.guideStep;
 useEffect(()=>{
  onDraftChange?.({...basic,kind,fields,items,references,subscriptionPrices,guideStep});
 },[basic,kind,fields,items,references,subscriptionPrices,guideStep,onDraftChange]);
 const reviewHeading=useRef<HTMLHeadingElement>(null);
 useLayoutEffect(()=>{
  if(!guided||!reviewing)return;
  const heading=reviewHeading.current;
  if(!heading)return;
  heading.focus({preventScroll:true});
  const frame=requestAnimationFrame(()=>{
   heading.scrollIntoView({block:'nearest',behavior:'instant'});
   heading.closest('form')?.scrollTo({top:0,behavior:'instant'});
  });
  return ()=>cancelAnimationFrame(frame);
 },[guided,reviewing]);
 const itemQuestion=itemQuestions[step-itemStep];
 const itemSummary=step===itemStep+itemQuestions.length;
 const showItemField=(field:string)=>reviewing||itemQuestion?.field===field;
 const question=steps[step-prompts.length];
 const subscription=itemQuestion&&items[itemQuestion.index].subscription;
 const optionalItem=itemQuestion&&(['brand','spec','estimatedUnitPrice'].includes(itemQuestion.field)||
  (itemQuestion.field==='exchangeRate'&&!subscription?.exchangeDate)||
  (itemQuestion.field==='exchangeDate'&&subscription?.exchangeRate===undefined));
 const prompt=prompts[step]??(wording[question?.field.key??'']??question?.field.label??(itemQuestion?`Preencha os dados ${kind==='digital'?'da assinatura':'do item'} ${itemQuestion.index+1}.`:itemSummary?'Deseja adicionar outro item?':step===referenceStep?'Quer incluir referências para os itens?':step===attachmentStep?'Quer anexar orçamentos ou outros documentos?':'Revise a solicitação antes de enviar.'));
 function advance(form:HTMLFormElement){
  if(form.reportValidity())setStep(current=>current+1>=reviewStep?Infinity:current+1);
 }
 return <form className="modal-body budget-form" onSubmit={e=>{e.preventDefault();if(!reviewing){advance(e.currentTarget);return}setLocalError('');if(!accepted){setLocalError('Leia e aceite a declaração antes de enviar.');return}const f=new FormData(e.currentTarget),allowed=new Set(requestSections(kind,2).flatMap(section=>section.fields.map(field=>field.key)));if(request)allowed.add('correctionResponse');const submittedFields=Object.fromEntries(Object.entries(fields).filter(([key])=>allowed.has(key)));onSave({title:String(f.get('title')??''),department:String(f.get('department')??''),priority:String(fields.requestPriority??request?.priority??''),neededBy:String(f.get('neededBy')??''),reason:String(f.get('reason')??''),items:items.map(item=>{const submitted={...item};if(kind!=='digital')delete submitted.subscription;return submitted}),form:{version:2,kind,fields:submittedFields,references:references.map(ref=>({...ref,validUntil:ref.validUntil||undefined})),accepted}})}}>
 {guided&&<header className="note" aria-live="polite"><small>Assistente de solicitação · {budgetKindLabels[kind]} · {reviewing?reviewStep+1:step+1} de {reviewStep+1}</small><h3 ref={reviewHeading} tabIndex={-1}>{reviewing?'Revise a solicitação antes de enviar.':question?.checks.length?question.section:prompt}{!reviewing&&(optionalItem||step===3||step===referenceStep||step===attachmentStep)&&' (opcional)'}</h3>{!reviewing&&step===0&&basic.title&&<button type="button" className="button secondary" onClick={()=>setStep(Infinity)}>Revisar rascunho completo</button>}</header>}
 {(reviewing||step===0)&&<><div className="note">Informe a necessidade do setor. Referências e anexos são opcionais. {resubmission?'A competência da nova rodada será o mês da reapresentação, no horário de Manaus. O protocolo e as rodadas anteriores serão preservados.':'O mês de referência será o mês do primeiro envio, no horário de Manaus; a autoria, a data e o número do pedido serão registrados pelo sistema.'}</div>
 {request?.returnForCorrection&&<div className="note"><b>Complementação solicitada:</b> {request.returnForCorrection.reason}<br/>Prazo: {request.returnForCorrection.due?.split('-').reverse().join('/')||'Não informado'}</div>}
 <BudgetField label="Modelo de solicitação"><select value={kind} disabled={!!request} onChange={e=>changeKind(e.target.value as BudgetKind)}>{Object.entries(budgetKindLabels).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></BudgetField>
 {kind==='emergency'&&<div className="note">Atrasos ou esquecimentos não caracterizam emergência automaticamente. Justifique o risco e a impossibilidade de aguardar o ciclo mensal. A emergência segue a análise e a aprovação da necessidade.</div>}
 </>}
 {(reviewing||(step>0&&step<prompts.length))&&<fieldset className="budget-section"><legend>Identificação da solicitação</legend>
 {(reviewing||step===1)&&<BudgetField label="Título da necessidade *"><input name="title" value={basic.title} onChange={e=>setBasic(v=>({...v,title:e.target.value}))} placeholder="Ex.: Materiais para o mês de dezembro" minLength={3} maxLength={140} required/></BudgetField>}
 {(reviewing||step===2||step===3)&&<div className="budget-fields">{(reviewing||step===2)&&<BudgetField label="Setor *"><select name="department" value={basic.department} onChange={e=>setBasic(v=>({...v,department:e.target.value}))} required>{Array.from(new Set([...(data.me.role==='solicitante'?[data.me.department]:data.settings.departments),...(request?[request.department]:[])])).map(d=><option key={d}>{d}</option>)}</select></BudgetField>}
 {request&&['Normal','Alta','Urgente'].includes(request.priority)&&<div className="field"><span>Prioridade do registro anterior</span><div className="budget-read-value">{request.priority}</div></div>}
 {(reviewing||step===3)&&<BudgetField label="Data necessária (opcional)"><input name="neededBy" type="date" value={basic.neededBy} onChange={e=>setBasic(v=>({...v,neededBy:e.target.value}))}/><small className="muted">Preencha apenas se houver um prazo específico. Sem data, a compra segue o orçamento do mês de referência, após a disponibilização do saldo.</small></BudgetField>}</div>}
 {(reviewing||step===4)&&<BudgetField label="Justificativa da necessidade *"><textarea name="reason" rows={3} minLength={5} maxLength={2000} value={basic.reason} onChange={e=>setBasic(v=>({...v,reason:e.target.value}))} required/></BudgetField>}</fieldset>}
 {reviewing&&<BudgetFields sections={beforeItems} values={fields} onChange={setField}/>}
 {!reviewing&&question&&(question.checks.length?<fieldset className="budget-section"><legend>{question.field.key.startsWith('risk')?'Marque pelo menos um risco':'Marque as confirmações abaixo'}</legend>{question.checks.map(check=><label className="budget-check" key={check.key}><input type="checkbox" checked={fields[check.key]===true} required={check.required||(check===question.field&&check.key.startsWith('risk')&&!question.checks.some(f=>fields[f.key]===true))} onChange={e=>setField(check.key,e.target.checked)}/>{check.label.replace(' — selecione pelo menos um risco','')}{check.required?' *':''}</label>)}</fieldset>:question.field.type==='select'?<fieldset className="budget-section"><legend>{question.section}</legend><div className="notice-actions">{question.field.options?.map(option=><button type="button" key={option} className={'button '+(fields[question.field.key]===option?'primary':'secondary')} aria-pressed={fields[question.field.key]===option} onClick={()=>{setField(question.field.key,option);setStep(step+1)}}>{option}</button>)}</div></fieldset>:<BudgetFields sections={[{title:question.section,fields:[question.field]}]} values={fields} onChange={setField}/>)}
 {(reviewing||itemQuestion||itemSummary)&&<fieldset className="budget-section"><legend>{kind==='digital'?'Assinaturas solicitadas':'Itens solicitados'}</legend>
 {(reviewing||itemSummary)&&<p className="muted">{kind==='digital'?'Informe o preço por licença em cada ciclo. O total da vigência multiplica esse preço pela quantidade de licenças e pelos ciclos.':'O valor informado pelo setor é preliminar e permanece separado da estimativa pesquisada na internet.'}</p>}
 {items.map((item,index)=>!reviewing&&itemQuestion?.index!==index?null:<div className="budget-item" key={index}><div className="section-line"><h3>{kind==='digital'?'Assinatura':'Item'} {index+1}</h3><button type="button" className="icon-button" disabled={busy||items.length===1} aria-label={`Remover item ${index+1}`} onClick={()=>{removeItem(index);if(!reviewing)setStep(itemStep)}}><Trash2 size={16}/></button></div>
 {showItemField('name')&&<BudgetField label={kind==='digital'?'Plataforma / serviço *':'Descrição *'}><input value={item.name} onChange={e=>editItem(index,{name:e.target.value})} required minLength={2} maxLength={160}/></BudgetField>}
 <div className="budget-fields">{showItemField('quantity')&&<BudgetField label={kind==='digital'?'Quantidade de licenças / usuários *':'Quantidade *'}><input type="number" value={item.quantity||''} onChange={e=>editItem(index,{quantity:Number(e.target.value)})} required min="1" max="100000" step="1"/></BudgetField>}{showItemField('unit')&&<UnitField unit={item.unit} onChange={unit=>editItem(index,{unit})}/>}{showItemField('category')&&<BudgetField label="Categoria *"><input value={item.category??''} onChange={e=>editItem(index,{category:e.target.value})} list="supplier-category-options" required minLength={2} maxLength={100}/></BudgetField>}{showItemField('brand')&&<BudgetField label="Marca / padrão necessário (opcional)"><input value={item.brand??''} onChange={e=>editItem(index,{brand:e.target.value})} maxLength={160}/></BudgetField>}</div>
 {showItemField('spec')&&<BudgetField label="Especificações e requisitos (opcional)"><textarea value={item.spec} onChange={e=>editItem(index,{spec:e.target.value})} maxLength={500} rows={2}/></BudgetField>}
 {kind!=='digital'?<>{showItemField('estimatedUnitPrice')&&<BudgetField label="Valor unitário estimado pelo setor (R$) (opcional)"><input value={item.estimatedUnitPrice??''} onChange={e=>editItem(index,{estimatedUnitPrice:e.target.value===''?undefined:Number(e.target.value)})} type="number" min="0" max="10000000" step="0.01"/></BudgetField>}</>:<div className="budget-fields">
 {showItemField('plan')&&<BudgetField label="Plano / licença *"><input value={item.subscription?.plan??''} onChange={e=>editSubscription(index,{plan:e.target.value})} required maxLength={200}/></BudgetField>}
 {showItemField('cycle')&&<BudgetField label="Ciclo de cobrança *"><select value={item.subscription?.cycle??'Mensal'} onChange={e=>editSubscription(index,{cycle:e.target.value as Subscription['cycle']})}>{['Mensal','Anual','Outro'].map(v=><option key={v}>{v}</option>)}</select></BudgetField>}
 {showItemField('start')&&<BudgetField label="Início da vigência *"><input type="date" value={item.subscription?.start??''} onChange={e=>editSubscription(index,{start:e.target.value})} required/></BudgetField>}{showItemField('end')&&<BudgetField label="Fim da vigência *"><input type="date" min={item.subscription?.start} value={item.subscription?.end??''} onChange={e=>editSubscription(index,{end:e.target.value})} required/></BudgetField>}
 {showItemField('cycles')&&<BudgetField label="Quantidade de ciclos na vigência *"><input type="number" min="1" max="1200" step="1" value={item.subscription?.cycles??1} onChange={e=>editSubscription(index,{cycles:Number(e.target.value)})} required/></BudgetField>}
 {showItemField('currency')&&<BudgetField label="Moeda *"><select value={item.subscription?.currency??'BRL'} onChange={e=>editSubscription(index,{currency:e.target.value as Subscription['currency'],exchangeRate:undefined,exchangeDate:undefined})}>{['BRL','USD','EUR','Outra'].map(v=><option key={v}>{v}</option>)}</select></BudgetField>}
 {showItemField('pricePerCycle')&&<BudgetField label="Preço por licença e por ciclo *"><input type="number" min="0" max="10000000" step="0.01" value={subscriptionPrices[index]??''} onChange={e=>{setSubscriptionPrices(current=>({...current,[index]:e.target.value}));editSubscription(index,{pricePerCycle:Number(e.target.value)})}} required/></BudgetField>}
 {item.subscription?.currency!=='BRL'&&<>{showItemField('exchangeRate')&&<BudgetField label={item.subscription?.exchangeDate?"Taxa de conversão *":"Taxa de conversão (opcional)"}><input type="number" min="0.000001" step="0.000001" required={!!item.subscription?.exchangeDate} value={item.subscription?.exchangeRate??''} onChange={e=>editSubscription(index,{exchangeRate:e.target.value===''?undefined:Number(e.target.value)})}/></BudgetField>}{showItemField('exchangeDate')&&<BudgetField label={item.subscription?.exchangeRate!==undefined?"Data / base da conversão *":"Data / base da conversão (opcional)"}><input type="date" required={item.subscription?.exchangeRate!==undefined} value={item.subscription?.exchangeDate??''} onChange={e=>editSubscription(index,{exchangeDate:e.target.value||undefined})}/></BudgetField>}</>}
 {reviewing&&<div className="budget-wide budget-total">Total da vigência: {subscriptionPrices[index]!==undefined&&subscriptionPrices[index]!==''&&totals[index]?.originalTotal!==null?`${totals[index]?.currency} ${totals[index]?.originalTotal?.toLocaleString('pt-BR',{minimumFractionDigits:2})}`:'Incompleto'} · Em reais: {subscriptionPrices[index]!==undefined&&subscriptionPrices[index]!==''&&totals[index]?.complete&&totals[index]?.total!==null?money(totals[index].total!):'Conversão pendente'}</div>}</div>}
 {reviewing&&kind!=='digital'&&<p className="budget-total">Subtotal informado: {item.estimatedUnitPrice!==undefined?money(Math.round(item.quantity*item.estimatedUnitPrice*100)/100):'Valor não informado'}</p>}
 </div>)}{(reviewing||itemSummary)&&<>{itemSummary&&<ul>{items.map((item,i)=><li key={i}>{item.name} · {item.quantity} {item.unit}</li>)}</ul>}<button type="button" className="text-button" disabled={busy||items.length>=50} onClick={()=>setItems(current=>[...current,blankItem(kind)])}><Plus size={16}/>Adicionar {kind==='digital'?'assinatura':'item'}</button>
 <div className="budget-total">{kind==='digital'?`${items.length} assinatura(s) · Total da vigência em reais`:'Total preliminar informado pelo setor'}: <strong>{complete&&(kind!=='digital'||knownCount===items.length)?money(total):'Incompleto'}</strong>{(!complete||(kind==='digital'&&knownCount!==items.length))&&<small>{knownCount>0?`Valores conhecidos: ${money(total)}.`:'Ainda não há valor em reais informado para calcular.'} Há valor ou conversão pendente.</small>}</div></>}</fieldset>}
 {reviewing&&<BudgetFields sections={sectorChecks} values={fields} onChange={setField}/>}
 {(reviewing||step===referenceStep)&&<fieldset className="budget-section"><legend>Referências preliminares do setor (opcionais)</legend><p className="muted">Podem existir alternativas para o mesmo item. Estas referências não criam fornecedor cadastrado ou cotação comercial oficial.</p>
 {references.map((ref,index)=><div className="budget-item" key={index}><div className="section-line"><h3>Referência {index+1}</h3><button type="button" className="icon-button" aria-label={`Remover referência ${index+1}`} onClick={()=>setReferences(current=>current.filter((_,i)=>i!==index))}><Trash2 size={16}/></button></div>
 <div className="budget-fields">{([{key:'itemIndex',label:'Item relacionado',type:'item'},{key:'supplier',label:'Fornecedor / fonte',type:'text'},{key:'condition',label:'Plano / condição',type:'text'},{key:'currency',label:'Moeda',type:'text'},{key:'amount',label:'Valor informado',type:'number'},{key:'deadline',label:'Prazo / entrega',type:'text'},{key:'validUntil',label:'Validade',type:'date'},{key:'reference',label:'Documento, link ou referência',type:'text'}] as const).map(field=><BudgetField label={field.label+(['condition','amount','deadline','validUntil'].includes(field.key)?' (opcional)':' *')} key={field.key}>{field.type==='item'?<select value={ref.itemIndex} onChange={e=>setReferences(current=>current.map((r,i)=>i===index?{...r,itemIndex:Number(e.target.value)}:r))}>{items.map((it,i)=><option value={i} key={i}>{i+1} · {it.name||'Sem descrição'}</option>)}</select>:<input type={field.type} value={ref[field.key]??''} required={['supplier','currency','reference'].includes(field.key)} min={field.type==='number'?0:undefined} step={field.type==='number'?'0.01':undefined} maxLength={2000} onChange={e=>setReferences(current=>current.map((r,i)=>i===index?{...r,[field.key]:field.type==='number'?(e.target.value===''?undefined:Number(e.target.value)):e.target.value}:r))}/>}</BudgetField>)}</div></div>)}
 <button type="button" className="text-button" disabled={busy||references.length>=100} onClick={()=>setReferences(current=>[...current,blankReference()])}><Plus size={16}/>Adicionar referência</button></fieldset>}
 {request&&<BudgetField label="Resposta à solicitação de complementação *"><textarea value={String(fields.correctionResponse??'')} onChange={e=>setField('correctionResponse',e.target.value)} required minLength={5} maxLength={5000}/></BudgetField>}
 {(reviewing||step===attachmentStep)&&attachments}
 {reviewing&&<fieldset className="budget-section"><legend>Declaração e aceite</legend><p className="muted">Declaro que revisei as informações, quantidades, justificativas e verificações deste formulário e assumo a responsabilidade pelas informações prestadas.{kind==='emergency'?' Declaro que a justificativa da emergência descreve a ocorrência, os riscos e a impossibilidade de aguardar o ciclo regular.':''} O aceite será registrado com o usuário autenticado e a data/hora do servidor.</p><label className="budget-check"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)} required/>Li e confirmo a declaração deste envio como {data.me.name}.</label><p className="muted">Este aceite autenticado substitui a assinatura digitada do formulário; não é assinatura digital certificada. Os anexos são opcionais e permanecem vinculados à solicitação.</p></fieldset>}
 {(error||localError)&&<div role="alert" className="alert error">{error||localError}</div>}{submitBlockedReason&&<div className="note" role="status"><b>Envio disponível no próximo ciclo</b><p>{submitBlockedReason}</p><small>Você pode revisar, editar e anexar documentos agora. O sistema continua salvando automaticamente.</small></div>}<div className="form-end">{guided&&step>0&&<button type="button" className="button secondary" disabled={busy} onClick={()=>{setAccepted(false);setStep(reviewing?attachmentStep:step-1)}}>Voltar</button>}{!reviewing?<button type="submit" className="button primary" disabled={busy||(question?.field.type==='select'&&question.field.required&&!fields[question.field.key])}>{step===attachmentStep?'Revisar solicitação':'Continuar'}</button>:<button className="button primary" disabled={busy||!!submitBlockedReason}>{busy?'Salvando…':submitLabel||(request?'Reenviar com complementação':'Enviar para a análise')}</button>}</div>
 </form>;
}
