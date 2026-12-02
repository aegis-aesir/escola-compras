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
test('aceita preço inteiro exibido no anúncio sem perder os centavos de outro preço',()=>{
 const offer=page('Dispenser Toalheiro Papel Toalha Bobina Com Alavanca 300m');
 offer.analysis.priceQuote='R$ 336';
 offer.analysis.priceAmount=336;
 offer.text=offer.text.replace('R$ 90,00','R$ 336');
 assert.equal(classifyEvidence(item,offer).outcome,'verified');
 for(const suffix of [',90',' 90','.90',' , 99']){
   assert.equal(classifyEvidence(item,{...offer,text:offer.text+suffix}).outcome,'pending');
 }
});

test('lê os centavos separados no cartão da loja',()=>{
 const offer=page('Dispenser Toalheiro Papel Toalha Bobina Com Alavanca 300m');
 offer.analysis.priceAmount=336.99;
 offer.analysis.priceQuote='R$ 336 , 99';
 offer.text=offer.text.replace('R$ 90,00',offer.analysis.priceQuote)+' · 12x R$ 32,97';
 assert.equal(classifyEvidence(item,offer).unitPrice,336.99);
});
