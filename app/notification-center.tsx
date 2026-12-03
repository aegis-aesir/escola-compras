'use client';
import {useEffect,useRef,useState} from 'react';
import {Archive,Bell,X} from 'lucide-react';
import type {PurchaseNotice} from '../lib/purchase-notifications';

export default function NotificationCenter({onOpen}:{onOpen:(item:PurchaseNotice)=>Promise<void>}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [feed,setFeed]=useState<{items:PurchaseNotice[];unread:number}>({items:[],unread:0});
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false);
  const [archived,setArchived]=useState(false);
  const visible=feed.items.filter(item=>Boolean(item.isRead)===archived);
  const sequence=useRef(0);
  async function reload(){
    const token=++sequence.current;
    try{
      const response=await fetch('/api/notifications',{cache:'no-store'});
      if(!response.ok)throw new Error();
      const next=await response.json() as typeof feed;
      if(token===sequence.current){setFeed(next);setError('');setLoaded(true)}
    }catch{if(token===sequence.current)setError('Falha ao atualizar os avisos.')}
  }
  useEffect(()=>{
    const check=()=>{if(!document.hidden)void reload()};
    check();const timer=window.setInterval(check,30000);
    document.addEventListener('visibilitychange',check);
    return ()=>{sequence.current++;clearInterval(timer);document.removeEventListener('visibilitychange',check)};
  },[]);
  async function readNotice(item:PurchaseNotice,openRequest:boolean){
    setBusy(true);
    try{
      if(openRequest){await onOpen(item);dialog.current?.close()}
      if(item.isRead)return;
      const response=await fetch('/api/notifications',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:item.id})});
      if(!response.ok)throw new Error();
      await reload();
    }catch{setError('Falha ao abrir o pedido ou registrar a leitura. Tente novamente.')}
    finally{setBusy(false)}
  }
  return <><button type="button" className="icon-button notice-bell" aria-label={`Notificações, ${feed.unread} não lidas`} onClick={()=>{setArchived(false);dialog.current?.showModal();void reload()}}>
    <Bell size={19}/>{feed.unread>0&&<b>{feed.unread>99?'99+':feed.unread}</b>}
  </button><dialog className="notice-dialog" ref={dialog} aria-label="Notificações">
    <div className="modal-head"><h2>Notificações</h2><button type="button" className="icon-button" aria-label="Fechar notificações" onClick={()=>dialog.current?.close()}><X size={20}/></button></div>
    <div className="modal-body">{error&&<p role="alert">{error}</p>}
    <div className="notice-filters" role="group" aria-label="Exibir notificações">
      <button type="button" aria-pressed={!archived} onClick={()=>setArchived(false)}>Não lidas ({feed.unread})</button>
      <button type="button" aria-pressed={archived} onClick={()=>setArchived(true)}>Arquivadas</button>
    </div>
    {!visible.length&&!error&&<p role="status">{!loaded?'Carregando notificações…':archived?'Nenhuma notificação arquivada.':'Nenhuma notificação não lida.'}</p>}
    {visible.map(item=><article key={item.id} className="purchase-notice">
      <small>{item.isRead?'Lida':'Não lida'} · {new Date(item.at).toLocaleString('pt-BR',{timeZone:'America/Manaus'})}</small>
      <h3>{item.kind==='recurring'?'Rascunho para o próximo ciclo':item.kind==='estimate'?'Resultado da pesquisa':item.kind==='reply'?'Setor respondeu':'Complementação solicitada'} · {item.title}</h3>
      <p>{item.action}</p><div className="notice-actions"><button className="button secondary" type="button" disabled={busy} onClick={()=>void readNotice(item,true)}>{item.kind==='recurring'?'Ver rascunhos':item.kind==='estimate'?'Ver estimativa':'Abrir solicitação'}</button>
      {!item.isRead&&<button className="button secondary" type="button" disabled={busy} onClick={()=>void readNotice(item,false)}><Archive size={16} aria-hidden="true"/>Marcar como lida e arquivar</button>}</div>
    </article>)}</div>
  </dialog></>;
}
