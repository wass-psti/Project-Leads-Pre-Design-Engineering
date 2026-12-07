import { BadRequestException,Injectable,NotFoundException } from "@nestjs/common";
import { Document,HeadingLevel,Packer,Paragraph } from "docx";
import { DatabaseService } from "../../database/database.module.js";
import { resolveActor } from "../lead-management/shared.js";
@Injectable()
export class KnowledgeService{
 constructor(private readonly database:DatabaseService){}
 async list(query?:string,actorId?:string){
  const db=this.database.prisma;await resolveActor(db,actorId);
  const leads=await db.lead.findMany({where:{archivedAt:null,stage:{key:{in:["lost","handed_over"]}}},select:{id:true,name:true,leadNo:true,designObjectives:true,scopeIn:true,stage:{select:{key:true}},posts:{where:{archivedAt:null,kind:{not:"SYSTEM"}},select:{id:true,body:true,createdAt:true}},engineeringItems:{where:{archivedAt:null,status:{in:["RESOLVED","CLOSED"]}},select:{id:true,title:true,description:true}},siteVisits:{where:{archivedAt:null,status:"COMPLETED",findings:{not:null}},select:{id:true,findings:true}}}});
  const entries=leads.flatMap(lead=>[
   ...lead.posts.filter(post=>/^(lesson|solution|supplier tip)\s*:/i.test(post.body.trim())).map(post=>({id:post.id,leadId:lead.id,leadName:lead.name,leadNo:lead.leadNo,type:"Lesson / solution",title:post.body.split("\n")[0]!.slice(0,240),text:post.body})),
   ...lead.engineeringItems.map(row=>({id:row.id,leadId:lead.id,leadName:lead.name,leadNo:lead.leadNo,type:"Resolved engineering item",title:row.title,text:row.description??""})),
   ...lead.siteVisits.map(row=>({id:row.id,leadId:lead.id,leadName:lead.name,leadNo:lead.leadNo,type:"Site findings",title:"Completed site visit",text:row.findings??""}))
  ]);
  const needle=query?.normalize("NFC").toLocaleLowerCase().trim()??"";
  return entries.filter(row=>!needle||[row.title,row.text,row.leadName,row.leadNo].join(" ").normalize("NFC").toLocaleLowerCase().includes(needle));
 }
 async template(leadId:string,kind:string,actorId?:string){
  const db=this.database.prisma;await resolveActor(db,actorId);
  const lead=await db.lead.findFirst({where:{id:leadId,archivedAt:null},select:{name:true,leadNo:true,designObjectives:true,scopeIn:true,scopeOut:true,standards:true,client:{select:{name:true}},siteVisits:{where:{archivedAt:null},orderBy:{scheduledAt:"desc"},select:{scheduledAt:true,status:true,findings:true,checklist:true}}}});
  if(!lead)throw new NotFoundException("Lead not found.");
  if(!["scope","site-visit"].includes(kind))throw new BadRequestException("Select scope or site-visit report.");
  const title=kind==="scope"?"Engineering scope":"Site visit report";
  const fields:Record<string,string|null|undefined>=kind==="scope"?{"Design objectives":lead.designObjectives,"Included scope":lead.scopeIn,"Excluded scope":lead.scopeOut,"Standards":lead.standards}:{"Scheduled time (PHT)":lead.siteVisits[0]?.scheduledAt.toLocaleString("en-PH",{timeZone:"Asia/Manila"}),"Status":lead.siteVisits[0]?.status,"Findings":lead.siteVisits[0]?.findings,"Next actions":""};
  const children=[new Paragraph({text:title,heading:HeadingLevel.TITLE}),new Paragraph(lead.leadNo+" · "+lead.name),new Paragraph(lead.client?.name??"Client not specified")];
  for(const [heading,text] of Object.entries(fields)){children.push(new Paragraph({text:heading,heading:HeadingLevel.HEADING_1}),new Paragraph(text??""));}
  const bytes=await Packer.toBuffer(new Document({sections:[{children}]}));
  return {filename:lead.leadNo+"-"+kind+".docx",mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",contentBase64:bytes.toString("base64")};
 }
}
