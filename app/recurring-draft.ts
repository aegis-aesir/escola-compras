import {budgetMonth} from './budget';
import type {Purchase} from './model';
import type {RequestDraftValues} from './request-draft';

const normalize=(value:string)=>value.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
function itemsKey(request:Purchase){
  return JSON.stringify(request.items.map(i=>JSON.stringify([i.name,i.unit,i.spec||'',i.brand||''].map(normalize))).sort());
}

export function recurringDraftValues(request:Purchase,history:Purchase[]):RequestDraftValues|null{
  const form=request.form;
  if(!form||!request.authorId||!request.items.length)return null;
  const fields=form.fields;
  const classification=fields.classification||fields.nature;
  if(classification){
    if(!['Prevista recorrente','Não prevista recorrente','Recorrente'].includes(String(classification)))return null;
  }else{
    const month=budgetMonth(request),key=itemsKey(request);
    if(!month||!history.some(other=>{
      const previousMonth=budgetMonth(other);
      return other.id!==request.id&&other.status==='received'&&other.department===request.department&&
        other.form?.kind===form.kind&&previousMonth!==null&&previousMonth<month&&itemsKey(other)===key;
    }))return null;
  }
  const retained:RequestDraftValues['fields']={};
  for(const key of ['responsible','role','deliveryLocation','purpose','requestPriority','classification','requestType','requestTypeOther','generalObjective','targetUsers','usage']){
    if(fields[key]!==undefined)retained[key]=fields[key];
  }
  return {
    title:request.title,department:request.department,neededBy:'',reason:request.reason,kind:form.kind,fields:retained,
    items:request.items.map(({name,unit,quantity,spec,brand,category,subscription})=>({
      name,unit,quantity,spec,brand,category,...(subscription?{subscription:{plan:subscription.plan,cycle:subscription.cycle,
        cycles:subscription.cycles,currency:subscription.currency,start:'',end:'',pricePerCycle:0}}:{}),
    })),references:[],subscriptionPrices:{},
  };
}
