"use client";
import { useEffect,useState } from "react";
import type { ReactNode,FormEvent } from "react";
import { hostedSessionMode,rememberActor,restoreSession,signIn,signOut } from "@/lib/hosted-session";
import type { SessionActor } from "@/lib/hosted-session";

function HostedGate({children}:{children:ReactNode}){
  const [actor,setActor]=useState<SessionActor|null>(null),[loading,setLoading]=useState(true);
  const [email,setEmail]=useState(""),[password,setPassword]=useState(""),[message,setMessage]=useState("");
  function apply(next:SessionActor|null){rememberActor(next);setActor(next);}
  useEffect(()=>{
    let live=true,generation=0;
    const lost=()=>{generation++;if(live){rememberActor(null);setActor(null);setLoading(false);setMessage("Your session ended. Sign in again.");}};
    function restore(){
      const current=++generation;
      setLoading(true);setActor(null);
      void restoreSession().then(result=>{if(live&&current===generation){const next=result.authenticated?result.actor??null:null;rememberActor(next);setActor(next);}}).catch(()=>{if(live&&current===generation)setMessage("Identity service unavailable. Try again.");}).finally(()=>{if(live&&current===generation)setLoading(false);});
    }
    const changed=(event:StorageEvent)=>{if(event.key==="plpde.operatorId"){if(event.newValue)restore();else lost();}};
    restore();
    window.addEventListener("plpde:session-ended",lost);
    window.addEventListener("plpde:session-changed",restore);
    window.addEventListener("storage",changed);
    return()=>{live=false;generation++;window.removeEventListener("plpde:session-ended",lost);window.removeEventListener("plpde:session-changed",restore);window.removeEventListener("storage",changed);};
  },[]);
  async function submit(event:FormEvent){
    event.preventDefault();setLoading(true);setMessage("");
    try{const result=await signIn(email,password);setPassword("");if(result.authenticated&&result.actor)apply(result.actor);else setMessage(result.message??"Sign-in failed.");}
    catch{setMessage("Identity service unavailable. Try again.");}finally{setLoading(false);}
  }
  async function logout(){
    setLoading(true);
    try{const result=await signOut();apply(null);setMessage(result.providerRevoked?"Signed out.":"Signed out locally; provider revocation was not confirmed.");}
    catch{setMessage("Sign-out could not be confirmed. Try again.");}finally{setLoading(false);}
  }
  if(actor)return <><div className="flex items-center justify-end gap-3 px-4 py-2 text-sm"><span>Signed in · {actor.role}</span><button type="button" disabled={loading} onClick={()=>void logout()}>Sign out</button>{message&&<span role="status">{message}</span>}</div>{children}</>;
  return <main className="mx-auto max-w-md space-y-4 p-8"><h1 className="text-xl font-semibold">Project Leads sign in</h1><form className="space-y-3" onSubmit={event=>void submit(event)}>
    <label className="block">Email<input className="form-input" type="email" autoComplete="username" value={email} onChange={event=>setEmail(event.target.value)} required/></label>
    <label className="block">Password<input className="form-input" type="password" autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)} required/></label>
    <button type="submit" disabled={loading} className="rounded bg-slate-800 px-4 py-2 text-white">{loading?"Checking session…":"Sign in"}</button>
  </form>{message&&<p role="alert">{message}</p>}</main>;
}
export function HostedSessionGate({children}:{children:ReactNode}){
  return hostedSessionMode?<HostedGate>{children}</HostedGate>:children;
}
