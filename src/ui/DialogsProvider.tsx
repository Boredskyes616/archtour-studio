import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AlertTriangle, Info, X } from 'lucide-react'
import { IconButton } from './controls'

type DialogKind = 'alert' | 'confirm' | 'prompt'
type DialogRequest = { id:number; kind:DialogKind; title:string; message:string; defaultValue?:string; resolve:(value:string|boolean|void|null)=>void }
type DialogApi = { alert:(message:string,title?:string)=>Promise<void>; confirm:(message:string,title?:string)=>Promise<boolean>; prompt:(message:string,defaultValue?:string,title?:string)=>Promise<string|null> }
const Context=createContext<DialogApi|null>(null)

export function DialogsProvider({children}:{children:ReactNode}){
  const [active,setActive]=useState<DialogRequest|null>(null)
  const queue=useRef<DialogRequest[]>([])
  const activeRef=useRef<DialogRequest|null>(null)
  const sequence=useRef(0)
  const input=useRef<HTMLInputElement>(null)
  const dialog=useRef<HTMLDialogElement>(null)
  const enqueue=useCallback((kind:DialogKind,message:string,title:string,defaultValue?:string)=>new Promise<string|boolean|void|null>(resolve=>{
    const request:DialogRequest={id:++sequence.current,kind,title,message,defaultValue,resolve}
    if(!activeRef.current){activeRef.current=request;setActive(request)}else queue.current.push(request)
  }),[])
  const settle=useCallback((value:string|boolean|void|null)=>{
    const current=activeRef.current
    if(!current)return
    current.resolve(value)
    const next=queue.current.shift()??null
    activeRef.current=next
    setActive(next)
  },[])
  useEffect(()=>{
    const element=dialog.current
    if(!element||!active)return
    if(!element.open)element.showModal()
    if(active.kind==='prompt')input.current?.focus()
  },[active])
  const onSubmit=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault()
    if(active?.kind==='prompt')settle(input.current?.value??'')
    else settle(true)
  }
  const api:DialogApi={
    alert:async(message,title='Notice')=>{await enqueue('alert',message,title)},
    confirm:async(message,title='Confirm action')=>Boolean(await enqueue('confirm',message,title)),
    prompt:async(message,defaultValue='',title='Enter a value')=>{
      const value=await enqueue('prompt',message,title,defaultValue)
      return typeof value==='string'?value:null
    },
  }
  return <Context.Provider value={api}>
    {children}
    {active&&<dialog key={active.id} ref={dialog} className="dialog app-dialog" aria-labelledby="app-dialog-title" onCancel={event=>{event.preventDefault();settle(active.kind==='confirm'?false:active.kind==='prompt'?null:undefined)}} onClose={()=>{}}>
      <form onSubmit={onSubmit}>
        <div className="dialog-head"><strong id="app-dialog-title">{active.title}</strong><IconButton label="Close dialog" onClick={()=>settle(active.kind==='confirm'?false:active.kind==='prompt'?null:undefined)}><X size={14}/></IconButton></div>
        <div className="app-dialog-body">
          <span className="app-dialog-icon">{active.kind==='confirm'?<AlertTriangle size={17}/>:<Info size={17}/>}</span>
          <div className="app-dialog-content"><p>{active.message}</p>{active.kind==='prompt'&&<input ref={input} className="input" defaultValue={active.defaultValue??''} aria-label="Value" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();settle(null)}}}/>}</div>
        </div>
        <div className="app-dialog-actions">
          {active.kind!=='alert'&&<button type="button" className="btn ghost" onClick={()=>settle(active.kind==='confirm'?false:null)}>Cancel</button>}
          <button type="submit" className="btn primary">{active.kind==='alert'?'OK':active.kind==='confirm'?'Confirm':'Save'}</button>
        </div>
      </form>
    </dialog>}
  </Context.Provider>
}
export function useAppDialogs(){
  const value=useContext(Context)
  if(!value)throw new Error('useAppDialogs must be used inside DialogsProvider')
  return value
}
