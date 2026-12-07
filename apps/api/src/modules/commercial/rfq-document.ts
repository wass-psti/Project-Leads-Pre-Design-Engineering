import { BadRequestException, ServiceUnavailableException } from "@nestjs/common";
type RequestLine={id:string;description:string;quantity:{toString():string};unit:string;note:string|null};

// Neutralize spreadsheet formulas at export; the database retains verbatim context notes.
function cell(value:string){
  const safe=/^[\s]*[=+\-@]/.test(value)?"'"+value:value;
  return '"'+safe.replace(/"/g,'""')+'"';
}
export function rfqDocument(rfq:{rfqNo:string;lines:RequestLine[]}){
  const rows=[["RFQ line ID","Description","Quantity","Unit","Context note","Quoted unit price","Currency","Lead time days","Supplier note"],...rfq.lines.map(line=>[line.id,line.description,line.quantity.toString(),line.unit,line.note??"","","","",""])];
  return {filename:rfq.rfqNo+".csv",content:rows.map(row=>row.map(cell).join(",")).join("\r\n")+"\r\n",contentType:"text/csv"};
}
export async function deliverSyntheticRfq(email:string,rfq:{rfqNo:string;replyDueDate:Date|null;lines:RequestLine[]}){
  // No real mail provider, relay, production credentials or user-controlled endpoint.
  if(process.env.CI!=="true"||process.env.RFQ_TEST_MAIL_URL!=="http://127.0.0.1:8025")throw new ServiceUnavailableException("RFQ email delivery is not configured for this disposable environment.");
  if(!/^[^\s@]+@(?:[a-z0-9-]+\.)*example\.test$/i.test(email))throw new BadRequestException("Use a synthetic example.test supplier email.");
  const file=rfqDocument(rfq);
  let response:Response;
  try{
    response=await fetch("http://127.0.0.1:8025/api/v1/send",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({From:{Name:"PLPDE test procurement",Email:"procurement@example.test"},To:[{Email:email}],Subject:rfq.rfqNo,Text:"Please complete the attached spreadsheet. Reply due: "+(rfq.replyDueDate?.toISOString().slice(0,10)??"Not specified")+".",Attachments:[{Filename:file.filename,ContentType:file.contentType,Content:Buffer.from(file.content).toString("base64")}]}),signal:AbortSignal.timeout(5000),redirect:"error"});
  }catch{throw new ServiceUnavailableException("Disposable RFQ mailbox could not be reached.");}
  if(!response.ok)throw new ServiceUnavailableException("Disposable RFQ mailbox rejected the message.");
  return file.filename;
}
