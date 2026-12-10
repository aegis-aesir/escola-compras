import {receiveSelectedRequest} from './selected-request-receiver';

export const selectedRequestPath='/api/integrations/selected-request';
export function selectedRequestEndpoint(request:Request,env:Cloudflare.Env) {
  const {DB:db,SELECTED_REQUEST_ENABLED:enabled,SELECTED_REQUEST_TOKEN:token,
    SELECTED_REQUEST_CONFIRM_KEY:confirmKey,SELECTED_REQUEST_SUBJECT:subject,
    SELECTED_REQUEST_CONSENT_KEY:consentKey,SELECTED_REQUEST_PHONE:phone,SELECTED_REQUEST_DEPARTMENT:department}=env;
  if(enabled!=='true'||!db||!token||!confirmKey||!consentKey||consentKey.length<32||[token,confirmKey].includes(consentKey)||!subject?.trim()||!department?.trim()||
    !/^\+[1-9]\d{9,14}$/.test(phone??'')||phone==='+559292017107'){
    return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});
  }
  const path=new URL(request.url).pathname.slice(selectedRequestPath.length);
  return receiveSelectedRequest(request,path,{db,token,confirmKey,identity:{subject,phone:phone!,consentKey},
    actor:{id:'integration:operacional:'+subject,name:'Operacional',role:'solicitante',department}});
}
