import type {Purchase} from './model';
import type {EstimateView} from './estimate-lines';

// Unknown freight on a historical order-level estimate applies once to the order.
export function estimateCoverage(request:Pick<Purchase,'items'|'form'>,estimate:EstimateView){
  const prices=estimate.lines.filter(line=>line.kind==='product'&&line.value!=null);
  const freight=estimate.lines.filter(line=>line.kind==='freight');
  const orderFreight=freight.find(line=>line.itemIndex===undefined);
  const missingFreight=request.form?.kind!=='digital'&&(orderFreight
    ? orderFreight.value==null&&orderFreight.origin!=='not_applicable'
    : request.items.some((item,i)=>!item.subscription&&!freight.some(line=>line.itemIndex===i&&(line.value!=null||line.origin==='not_applicable'))));
  return {
    known:prices.length,
    partial:prices.length<request.items.length||missingFreight,
    hasAmount:prices.length>0||freight.some(line=>line.value!=null&&line.origin!=='not_applicable'),
    hasFreight:freight.some(line=>line.value!=null&&line.origin!=='not_applicable'),
    missingFreight,
  };
}
