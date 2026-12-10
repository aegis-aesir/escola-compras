import {requestSchema, type Settings} from '../app/model';
import {parseBudgetForm} from '../app/budget';
import {FlowError} from '../app/workflow';

type Author = {id:string; name:string; role:string; department:string};

/** Common construction of a submitted purchase, including the sector's declaration. */
export function submittedPurchase(raw:unknown, actor:Author, settings:Pick<Settings,'departments'>, id:string, now:string) {
  const input=requestSchema.parse(raw);
  const form=parseBudgetForm((raw as {form:unknown}).form,input.items,{at:now});
  if(!settings.departments.includes(input.department))throw new FlowError('Selecione um setor cadastrado.');
  if(actor.role==='solicitante'&&input.department!==actor.department)throw new FlowError('Você só pode solicitar para seu setor.',403);
  return {...input,priority:form.kind==='emergency'?'Emergencial':form.fields.requestPriority,
    form,formDeclared:{actor:actor.name,at:now},code:'CE-'+id.slice(0,8).toUpperCase(),
    authorId:actor.id,authorName:actor.name,status:'pending',quotes:[],createdAt:now,updatedAt:now};
}
