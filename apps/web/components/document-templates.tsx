"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";
export function DocumentTemplates({leadId}:{leadId:string}){
 const [error,setError]=useState("");
 async function download(kind:string){setError("");try{const file=await apiFetch<{filename:string;mimeType:string;contentBase64:string}>("/leads/"+leadId+"/templates/"+kind);const bytes=Uint8Array.from(atob(file.contentBase64),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([bytes],{type:file.mimeType}));const link=document.createElement("a");link.href=url;link.download=file.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(reason){setError(String((reason as Error).message??reason));}}
 return <Card className="p-4 space-y-2"><h2 className="font-semibold">Document templates</h2>{error&&<p role="alert" className="text-danger">{error}</p>}<p className="text-sm text-muted">Editable templates use current lead data. For quotation documents use the certified Quotes workspace.</p><div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={()=>void download("scope")}>Download scope template</Button><Button variant="secondary" onClick={()=>void download("site-visit")}>Download site visit report</Button></div></Card>;
}
