import { execFile } from "node:child_process";
import { unzipSync,strFromU8 } from "fflate";

const textLimit=200000;
const xmlLimit=2*1024*1024;
function decode(value:string){
 return value.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi,entity=>{
  const named:Record<string,string>={"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'"};
  if(named[entity])return named[entity];
  const hex=entity.startsWith("&#x"),code=parseInt(entity.slice(hex?3:2,-1),hex?16:10);
  return Number.isInteger(code)&&code>=0&&code<=0x10ffff&&!(code>=0xd800&&code<=0xdfff)?String.fromCodePoint(code):" ";
 });
}
function officeText(bytes:Buffer,mimeType:string){
 const word=mimeType.includes("wordprocessingml");
 let budget=xmlLimit;
 const files=unzipSync(new Uint8Array(bytes),{filter:entry=>{
  const allowed=word?/^word\/(document|header\d+|footer\d+)\.xml$/.test(entry.name):/^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(entry.name);
  if(!allowed)return false;
  if(entry.originalSize>budget)throw new Error("Office text extraction budget exceeded.");
  budget-=entry.originalSize;return true;
 }});
 const values:string[]=[];
 for(const file of Object.values(files)){
  const xml=strFromU8(file);
  const pattern=word?/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g:/<(?:t|v)(?:\s[^>]*)?>([^<]*)<\/(?:t|v)>/g;
  for(const match of xml.matchAll(pattern))values.push(decode(match[1]??""));
 }
 return values.join(" ").slice(0,textLimit);
}
async function pdfText(bytes:Buffer){
 return new Promise<string|null>(resolve=>{
  // Configured runtime binary; stdin only, no shell, bounded output and execution time.
  const child=execFile(process.env.PDFTOTEXT_PATH||"pdftotext",["-layout","-","-"],{encoding:"utf8",maxBuffer:1024*1024,timeout:5000},(error,stdout)=>resolve(error?null:stdout.slice(0,textLimit)));
  child.stdin?.on("error",()=>{});child.stdin?.end(bytes);
 });
}
export async function extractDocumentText(bytes:Buffer,mimeType:string){
 try{
  if(mimeType==="application/pdf")return await pdfText(bytes);
  if(mimeType.includes("wordprocessingml")||mimeType.includes("spreadsheetml"))return officeText(bytes,mimeType);
  return null;
 }catch{return null;}
}
