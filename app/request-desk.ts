import type {Member,Purchase} from './model';
import {requestMatchesView} from './process-navigation';
import {needsMyAction,requestWork} from './request-work';

// Aba Solicitação unificada com a antiga Mesa de compras (Master e Diretoria Administrativa).
// A Mesa mostrava "Precisa da sua ação" e "Em acompanhamento" sobre os pedidos ativos; a aba
// Solicitação mostrava pendências, adiadas e rejeitadas. Aqui as duas listas convivem sem que
// nenhum pedido se perca: a lista anterior continua disponível no filtro "Pendências, adiadas e
// rejeitadas" e os rejeitados (fora da Mesa) aparecem em "Não aprovadas".
export type DeskGroup='all'|'mine'|'following'|'exceptions';
export const deskGroupLabels:Record<DeskGroup,string>={all:'Todas desta aba',mine:'Precisa da sua ação',following:'Em acompanhamento',exceptions:'Pendências, adiadas e rejeitadas'};
type Me=Pick<Member,'id'|'role'>;

export function usesUnifiedDesk(role:Member['role']){return role==='admin'||role==='administrativo';}

export const recentFirst=(a:Purchase,b:Purchase)=>b.updatedAt.localeCompare(a.updatedAt)||b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id);

export function deskLists(requests:Purchase[],me:Me){
  const live=requests.filter(r=>!r.archived&&requestWork(r).owner!=='closed').sort(recentFirst);
  const exceptions=requests.filter(r=>requestMatchesView(r,'requests',me.role)).sort(recentFirst);
  const liveIds=new Set(live.map(r=>r.id));
  const notApproved=exceptions.filter(r=>!liveIds.has(r.id));
  return {
    personal:live.filter(r=>needsMyAction(r,me)),
    following:live.filter(r=>!needsMyAction(r,me)),
    notApproved,
    exceptions,
    all:[...live,...notApproved].sort(recentFirst),
  };
}

export function deskRows(requests:Purchase[],me:Me,group:DeskGroup):Purchase[]{
  const lists=deskLists(requests,me);
  return group==='mine'?lists.personal:group==='following'?lists.following:group==='exceptions'?lists.exceptions:lists.all;
}
