"use client";
import { useEffect,useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";
type Entry={id:string;leadId:string;leadName:string;leadNo:string;type:string;title:string;text:string};
export default function KnowledgePage(){
 const [query,setQuery]=useState(""),[rows,setRows]=useState<Entry[]>([]),[error,setError]=useState("");
 useEffect(()=>{let active=true;void apiFetch<Entry[]>("/collaboration/knowledge?q="+encodeURIComponent(query)).then(value=>{if(active){setRows(value);setError("");}}).catch(reason=>{if(active)setError(String(reason.message??reason));});return()=>{active=false;};},[query]);
 return <AppShell><div className="space-y-4"><h1 className="font-heading text-2xl font-semibold">Knowledge base</h1><p className="text-sm text-muted">Resolved engineering items, completed site findings and discussion posts labeled Lesson:, Solution: or Supplier tip: from closed leads. Source records remain unchanged.</p><label><span className="field-label">Search knowledge</span><input className="form-input" value={query} onChange={event=>setQuery(event.target.value)}/></label>{error&&<p role="alert" className="text-danger">{error}</p>}{!rows.length&&<p className="text-sm text-muted">No matching knowledge entries.</p>}{rows.map(row=><Card className="p-4 space-y-2" key={row.id}><p className="text-xs text-muted">{row.type} · {row.leadNo}</p><h2 className="font-semibold">{row.title}</h2><p className="whitespace-pre-wrap text-sm">{row.text}</p><Link className="text-sm text-accent" href={"/leads/"+row.leadId}>{row.leadName}</Link></Card>)}</div></AppShell>;
}
