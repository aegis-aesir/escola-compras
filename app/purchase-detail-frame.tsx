'use client';
import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {ArrowLeft} from 'lucide-react';

export default function PurchaseDetailFrame({code,onClose,children}:{code:string;onClose:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useLayoutEffect(()=>{
   const node=ref.current!;
   const layout=window.matchMedia('(min-width: 1400px)');
   const display=()=>{
     if(node.open)node.close();
     if(layout.matches)node.show();else node.showModal();
     node.querySelector('button')?.focus({preventScroll:true});
   };
   display();layout.addEventListener('change',display);
   return ()=>{layout.removeEventListener('change',display);node.close()};
 },[]);
 return <dialog className="purchase-detail-frame" aria-label={'Solicitação '+code} ref={ref}
   onCancel={e=>{e.preventDefault();onClose()}}
   onKeyDown={e=>{if(e.key==='Escape'&&!ref.current?.matches(':modal')){e.preventDefault();onClose()}}}>
   <div className="modal-head"><button className="text-button" onClick={onClose}><ArrowLeft size={17}/> Voltar à lista</button><b>{code}</b></div>
   {children}
 </dialog>;
}
