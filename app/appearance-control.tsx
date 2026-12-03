'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, Monitor, Moon, Palette, Sun, X } from 'lucide-react';
import { themes, accents, appearanceKey, applyAppearance, defaultAppearance, parseAppearance, type Appearance } from './appearance';

const modeOptions=[{id:'system',label:'Sistema',Icon:Monitor},{id:'light',label:'Claro',Icon:Sun},{id:'dark',label:'Escuro',Icon:Moon}] as const;

export default function AppearanceControl() {
  const [preferences,setPreferences]=useState<Appearance>(defaultAppearance);
  const [open,setOpen]=useState(false);
  const [ready,setReady]=useState(false);
  const [saved,setSaved]=useState(true);
  const latest=useRef(preferences);
  const dialog=useRef<HTMLDialogElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);

  useEffect(()=>{
    let current=defaultAppearance;
    try{current=parseAppearance(localStorage.getItem(appearanceKey))}catch{/* In-memory preferences still work. */}
    latest.current=current;applyAppearance(current);
    setPreferences(current);
    setReady(true);
    const media=window.matchMedia('(prefers-color-scheme: dark)');
    const followSystem=()=>{
      if(latest.current.mode==='system')applyAppearance(latest.current);
    };
    const syncTabs=(event:StorageEvent)=>{
      if(event.key!==appearanceKey&&event.key!==null)return;
      const next=parseAppearance(event.newValue);
      latest.current=next;applyAppearance(next);setPreferences(next);setSaved(true);
    };
    media.addEventListener('change',followSystem);
    window.addEventListener('storage',syncTabs);
    return ()=>{media.removeEventListener('change',followSystem);window.removeEventListener('storage',syncTabs)};
  },[]);

  function change(next:Appearance) {
    latest.current=next;applyAppearance(next);setPreferences(next);
    try{localStorage.setItem(appearanceKey,JSON.stringify(next));setSaved(true)}catch{setSaved(false)}
  }
  function show(){dialog.current?.showModal();setOpen(true)}
  function close(){dialog.current?.close();setOpen(false);trigger.current?.focus()}

  return <>
    <button ref={trigger} type="button" className="appearance-trigger" aria-label="Personalizar aparência" aria-haspopup="dialog" aria-expanded={open} disabled={!ready} onClick={show}><Palette size={17}/><span>Aparência</span></button>
    <dialog ref={dialog} className="appearance-dialog" aria-labelledby="appearance-title" onCancel={event=>{event.preventDefault();close()}} onClose={()=>{if(!dialog.current?.open)setOpen(false)}}>
      <div className="modal-head"><h2 id="appearance-title">Sua aparência</h2><button type="button" className="icon-button" aria-label="Fechar aparência" onClick={close}><X size={20}/></button></div>
      <div className="modal-body">
        
        <fieldset className="appearance-fieldset"><legend>Esquema de cores</legend><div className="theme-options">{modeOptions.map(({id,label,Icon})=><label className="theme-option" key={id}><input type="radio" name="appearance-mode" value={id} checked={preferences.mode===id} onChange={()=>change({...preferences,mode:id})}/><span><i aria-hidden="true" className={'mode-mini mini-'+id}><b/><em/></i><Icon size={14}/>{label}</span></label>)}</div><p className="muted appearance-hint">Sistema acompanha o tema do seu dispositivo.</p></fieldset>
        <fieldset className="appearance-fieldset"><legend>Temas</legend>
          <p className="muted">Escolha uma paleta para cada modo.</p>
          <div className="palette-grid">{themes.map(theme=><div className="palette-card" key={theme.id}>
            <div className="palette-pair">{(['light','dark'] as const).map(mode=>{
              const light=mode==='light';
              const label=theme.label+' · modo '+(light?'claro':'escuro');
              const selected=(light?preferences.accent:preferences.darkAccent??preferences.accent)===theme.id;
              return <button type="button" key={mode} aria-label={label} title={label} aria-pressed={selected}
                style={{background:`radial-gradient(at 75% 15%, ${theme.color}, transparent 75%), ${theme[mode]}`}}
                onClick={()=>change({...preferences,accent:light?theme.id:preferences.accent,darkAccent:light?(preferences.darkAccent??preferences.accent):theme.id})}>
                {light?<Sun size={13}/>:<Moon size={13}/>}</button>;
            })}</div><strong>{theme.label}</strong></div>)}</div></fieldset>
        <details><summary>Cores de destaque anteriores</summary>
        <fieldset className="appearance-fieldset"><legend>Cor de destaque</legend><div className="accent-options">{accents.filter(accent=>!('dark' in accent)).map(accent=><label key={accent.id} className="accent-option" title={accent.label}><input type="radio" name="appearance-accent" value={accent.id} checked={preferences.accent===accent.id} onChange={()=>change({...preferences,accent:accent.id,darkAccent:accent.id})}/><span className="accent-content"><span className="accent-swatch" style={{backgroundColor:accent.color}}><Check size={12} aria-hidden="true"/></span><span className="accent-label">{accent.label}</span></span></label>)}</div></fieldset>
        </details><div className="appearance-preview"><span className="school-avatar">CE</span><div><strong>Colégio Estrelas</strong><small>Um visual do seu jeito.</small></div><span className="appearance-preview-dot"/></div>
        <p className="appearance-storage" role="status">{saved?'Preferência salva automaticamente neste navegador.':'A aparência foi aplicada. O navegador não permitiu salvar a preferência.'}</p>
        <div className="form-end"><button type="button" className="button primary" onClick={close}>Concluir <Check size={15}/></button></div>
      </div>
    </dialog>
  </>;
}
