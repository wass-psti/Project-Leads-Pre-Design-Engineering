import { Injectable,NotFoundException } from "@nestjs/common";
import { DatabaseService } from "../../database/database.module.js";
import { resolveActor } from "../lead-management/shared.js";
type Event={id:string;title:string;type:string;start:string;end:string|null;allDay:boolean;status:string|null};
const esc=(value:string)=>value.replace(/\\/g,"\\\\").replace(/\r?\n/g,"\\n").replace(/;/g,"\\;").replace(/,/g,"\\,");
const iso=(date:Date)=>date.toISOString();
const date=(value:string)=>value.slice(0,10).replaceAll("-","");
const utc=(value:string)=>new Date(value).toISOString().replace(/[-:]|\.\d{3}/g,"");
function fold(line:string){
 const lines:string[]=[];let part="";
 for(const char of line){if(Buffer.byteLength(part+char)>75){lines.push(part);part=" "+char;}else part+=char;}
 lines.push(part);return lines.join("\r\n");
}
export function calendarFile(events:Event[],now=new Date()){
 const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//PLPDE//Lead Calendar//EN","CALSCALE:GREGORIAN"];
 for(const event of events){
  lines.push("BEGIN:VEVENT","UID:"+event.id+"@plpde.local","DTSTAMP:"+utc(iso(now)),"SUMMARY:"+esc(event.title),"CATEGORIES:"+esc(event.type));
  if(event.allDay){lines.push("DTSTART;VALUE=DATE:"+date(event.start));const exclusive=new Date((event.end??event.start).slice(0,10)+"T00:00:00Z");exclusive.setUTCDate(exclusive.getUTCDate()+1);lines.push("DTEND;VALUE=DATE:"+date(iso(exclusive)));}
  else {lines.push("DTSTART:"+utc(event.start));if(event.end&&event.end>event.start)lines.push("DTEND:"+utc(event.end));}
  if(event.status==="CANCELLED")lines.push("STATUS:CANCELLED");
  lines.push("END:VEVENT");
 }
 return lines.concat("END:VCALENDAR").map(fold).join("\r\n")+"\r\n";
}
@Injectable()
export class TimelineService{
 constructor(private readonly database:DatabaseService){}
 async list(leadId:string,actorId?:string){
  const db=this.database.prisma;await resolveActor(db,actorId);
  const lead=await db.lead.findFirst({where:{id:leadId,archivedAt:null},select:{id:true,name:true,timelineStart:true,timelineEnd:true}});if(!lead)throw new NotFoundException("Lead not found.");
  const [tasks,visits,tenders,followUps,manual]=await Promise.all([
   db.task.findMany({where:{leadId,archivedAt:null},select:{id:true,title:true,startDate:true,dueDate:true,status:true,dependsOnTaskId:true,parentTaskId:true}}),
   db.siteVisit.findMany({where:{leadId,archivedAt:null},select:{id:true,scheduledAt:true,status:true}}),
   db.preBidSubmission.findMany({where:{leadId,archivedAt:null,deadline:{not:null}},select:{id:true,deadline:true,status:true}}),
   db.quoteFollowUp.findMany({where:{leadId,archivedAt:null},select:{id:true,scheduledAt:true,status:true,quote:{select:{quoteNo:true,revision:true}}}}),
   db.calendarEvent.findMany({where:{leadId,archivedAt:null}})
  ]);
  const events:Event[]=[
   ...tasks.filter(row=>row.startDate||row.dueDate).map(row=>({id:"task-"+row.id,title:row.title,type:"TASK",start:iso(row.startDate??row.dueDate!),end:row.dueDate?iso(row.dueDate):null,allDay:true,status:row.status})),
   ...visits.map(row=>({id:"visit-"+row.id,title:"Site visit",type:"SITE_VISIT",start:iso(row.scheduledAt),end:null,allDay:false,status:row.status})),
   ...tenders.map(row=>({id:"tender-"+row.id,title:"Tender deadline",type:"PRE_BID",start:iso(row.deadline!),end:null,allDay:false,status:row.status})),
   ...followUps.map(row=>({id:"follow-"+row.id,title:"Follow-up "+row.quote.quoteNo+"-R"+row.quote.revision,type:"QUOTE_FOLLOW_UP",start:iso(row.scheduledAt),end:null,allDay:false,status:row.status})),
   ...manual.map(row=>({id:"calendar-"+row.id,title:row.title,type:row.type,start:iso(row.startAt),end:row.endAt?iso(row.endAt):null,allDay:false,status:null}))
  ];
  // Source records remain authoritative. Avoid duplicating a matching legacy manual event.
  const unique=events.filter((event,index)=>!event.id.startsWith("calendar-")||!events.slice(0,index).some(other=>other.type===event.type&&other.start===event.start&&other.title===event.title));
  return {lead,tasks,events:unique.sort((a,b)=>a.start.localeCompare(b.start))};
 }
 async export(leadId:string,actorId?:string){const {events}=await this.list(leadId,actorId);return {filename:"lead-"+leadId+".ics",content:calendarFile(events)};}
}
