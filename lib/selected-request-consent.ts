// Private Site key, never shared with the integration. Receipt binds exact signed preview bytes.
const encoder=new TextEncoder();
async function mac(key:string,fields:string[]){
  const cryptoKey=await crypto.subtle.importKey('raw',encoder.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=await crypto.subtle.sign('HMAC',cryptoKey,encoder.encode(JSON.stringify(fields)));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function makeReceipt(key:string,subject:string,signature:string,expires:number){
  return expires+'.'+await mac(key,[subject,signature,String(expires)]);
}
export async function validReceipt(receipt:string|null,key:string,subject:string,signature:string){
  const match=receipt?.match(/^(\d{13})\.([a-f0-9]{64})$/);
  const expires=Number(match?.[1]);
  if(!match||expires<=Date.now()||expires>Date.now()+900000)return false;
  return receipt===await makeReceipt(key,subject,signature,expires);
}
