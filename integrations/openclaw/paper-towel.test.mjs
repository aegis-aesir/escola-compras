import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyEvidence} from './price-evidence.mjs';

const item={name:'Dispenser de papel toalha em rolo',unit:'un'};
function page(title){
 const text=title+' · 1 unidade · R$ 90,00';
 return {title,text,url:'https://loja.test/produto',analysis:{status:'verified',sourceUrl:'https://loja.test/produto',currency:'BRL',priceType:'total',itemMatches:true,unitMatches:true,unit:'un',priceAmount:90,packageQuantity:1,reason:'Anúncio com preço e unidade.',productName:title,productQuote:title,priceQuote:'R$ 90,00',unitQuote:'1 unidade'}};
}
test('a declaração de correspondência do agente não torna outro produto comparável',()=>{
 for(const title of ['Dispenser para papel higiênico rolão','Papel-toalha em bobina 200 m','Dispenser universal']){
   assert.equal(classifyEvidence(item,page(title)).outcome,'pending');
 }
 assert.equal(classifyEvidence(item,page('Dispenser para toalha em bobina')).outcome,'verified');
});
