"use client";
import { useEffect,useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";
type Item={id:string;title:string;dueDate:string|null;status:string;overdue:boolean;lead:{id:string;name:string}};
export function PersonalWorkload(){
 const [rows,setRows]=useState<Item[]>([]),[error,setError]=useState("");
 useEffect(()=>{let generation=0;function refresh(){const current=++generation;setRows([]);setError("");void apiFetch<Item[]>("/collaboration/workload").then(value=>{if(current===generation)setRows(value);}).catch(reason=>{if(current===generation)setError(String(reason.message??reason));});}refresh();window.addEventListener("plpde:operator-changed",refresh);return()=>{generation++;window.removeEventListener("plpde:operator-changed",refresh);};},[]);
 return <Card className="p-4 mb-4 space-y-2"><h2 className="font-heading font-semibold text-lg">My assigned tasks · {rows.filter(row=>row.overdue).length} overdue</h2>{error&&<p role="alert" className="text-danger">{error}</p>}{!rows.length&&<p className="text-sm text-muted">No open tasks for selected operator.</p>}{rows.map(row=><Link className="block border-t border-line pt-2" key={row.id} href={"/leads/"+row.lead.id}><p className="font-medium">{row.title} {row.overdue&&<span className="text-danger">· Overdue</span>}</p><p className="text-xs text-muted">{row.lead.name} · {row.status} · {row.dueDate?.slice(0,10)??"No due date"}</p></Link>)}</Card>;
}
