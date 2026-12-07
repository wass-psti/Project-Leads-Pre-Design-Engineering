import { createRequire } from "node:module";
import { BadRequestException } from "@nestjs/common";
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import { convertCurrency, roundMoney } from "@plpde/domain";
import type { TDocumentDefinitions } from "pdfmake/interfaces.js";

type CustomerLine={description:string;partNo:string|null;quantity:string;unit:string;note:string|null;sellingUnitPrice:string;lineTotal:string};
export type CustomerContent={schemaVersion:number;leadName:string;clientName:string;clientAddress:string;contactName:string|null;letterheadName:string;letterheadAddress:string;designObjectives:string|null;scopeIn:string|null;scopeOut:string|null;currencyCode:string;taxName:string;taxRate:string;validityDate:string;showNotes:boolean;paymentTerms:string|null;deliveryTerms:string|null;exclusions:string|null;lines:CustomerLine[];totals:{subtotal:string;taxTotal:string;grandTotal:string}};
type DocumentContent={reference:string;letterhead:string[];heading:string[];scope:string[];rows:string[][];totals:string[];terms:string[]};
export function displayUnitPrice(price:string){
 return roundMoney(convertCurrency(price,"PHP","PHP",[],new Date(0),"PHP"),2).toFixed(2);
}

// Explicit allowlist: never serialize an entire Quote, BOQ, internal FX snapshot or cost record.
export function customerDocumentModel(reference:string,content:CustomerContent):DocumentContent{
 if(content.schemaVersion!==1||!content.totals||!Array.isArray(content.lines)||content.lines.some(line=>line.sellingUnitPrice===null||line.lineTotal===null))throw new BadRequestException("Quotation does not have a complete customer snapshot.");
 return {reference,letterhead:[content.letterheadName,content.letterheadAddress].filter(Boolean),
  heading:[content.clientName,content.clientAddress,content.contactName?"Attention: "+content.contactName:"",content.leadName,"Valid through "+content.validityDate+" · Currency: "+content.currencyCode].filter(Boolean),
  scope:[content.designObjectives?"Objectives: "+content.designObjectives:"",content.scopeIn?"Scope: "+content.scopeIn:"",content.scopeOut?"Outside scope: "+content.scopeOut:""].filter(Boolean),
  rows:content.lines.map(line=>[[line.description,line.partNo,content.showNotes?line.note:null].filter(Boolean).join("\n"),line.quantity,line.unit,displayUnitPrice(line.sellingUnitPrice),line.lineTotal]),
  totals:["Subtotal: "+content.currencyCode+" "+content.totals.subtotal,content.taxName+" ("+content.taxRate+"%): "+content.currencyCode+" "+content.totals.taxTotal,"Grand total: "+content.currencyCode+" "+content.totals.grandTotal],
  terms:[content.paymentTerms?"Payment: "+content.paymentTerms:"",content.deliveryTerms?"Delivery: "+content.deliveryTerms:"",content.exclusions?"Exclusions: "+content.exclusions:""].filter(Boolean)};
}

const require=createRequire(import.meta.url);
const pdfMake=require("pdfmake") as {addFonts:(fonts:Record<string,Record<string,Buffer>>)=>void;createPdf:(definition:TDocumentDefinitions)=>{getBuffer:()=>Promise<Buffer>}};
const fontData=require("pdfmake/build/vfs_fonts.js") as Record<string,string>;
pdfMake.addFonts({Roboto:{normal:Buffer.from(fontData["Roboto-Regular.ttf"]!,"base64"),bold:Buffer.from(fontData["Roboto-Medium.ttf"]!,"base64"),italics:Buffer.from(fontData["Roboto-Italic.ttf"]!,"base64"),bolditalics:Buffer.from(fontData["Roboto-MediumItalic.ttf"]!,"base64")}});
const labels=["Material / description","Qty","Unit","Unit price","Amount"];

async function pdf(model:DocumentContent){
 const definition:TDocumentDefinitions={pageSize:"A4",pageMargins:[40,42,40,42],defaultStyle:{font:"Roboto",fontSize:9,color:"#182738"},
  footer:(page,total)=>({text:"Page "+page+" / "+total,alignment:"center",fontSize:8,color:"#64748b",margin:[0,10,0,0]}),
  content:[
    ...model.letterhead.map((text,index)=>({text,fontSize:index===0?16:9,bold:index===0,color:"#183b5d"})),
    {text:"QUOTATION",fontSize:22,bold:true,margin:[0,16,0,3]}, {text:model.reference,bold:true,color:"#365f82",margin:[0,0,0,10]},
    ...model.heading.map(text=>({text,margin:[0,0,0,3] as [number,number,number,number]})),
    ...model.scope.map(text=>({text,margin:[0,5,0,3] as [number,number,number,number]})),
    {margin:[0,12,0,12],table:{headerRows:1,widths:["*",35,35,76,76],body:[labels.map(text=>({text,bold:true,color:"white",fillColor:"#23496b"})),...model.rows.map(row=>row.map((text,index)=>({text,alignment:index>=3?"right" as const:"left" as const})))]},layout:"lightHorizontalLines"},
    ...model.totals.map((text,index)=>({text,alignment:"right" as const,bold:index===2,fontSize:index===2?13:10,margin:[0,3,0,3] as [number,number,number,number]})),
    ...model.terms.map(text=>({text,margin:[0,8,0,0] as [number,number,number,number]}))
  ]};
 return pdfMake.createPdf(definition).getBuffer();
}
async function word(model:DocumentContent){
 const paragraph=(text:string,bold=false)=>new Paragraph({children:[new TextRun({text,bold})],spacing:{after:100}});
 const cell=(text:string,header=false)=>new TableCell({children:text.split("\n").map(value=>paragraph(value,header)),...(header?{shading:{fill:"DCE6F1"}}:{})});
 const table=new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[new TableRow({tableHeader:true,children:labels.map(label=>cell(label,true))}),...model.rows.map(row=>new TableRow({children:row.map(text=>cell(text))}))]});
 const doc=new Document({sections:[{children:[...model.letterhead.map((text,index)=>paragraph(text,index===0)),new Paragraph({text:"QUOTATION",heading:HeadingLevel.HEADING_1}),paragraph(model.reference,true),...model.heading.map(text=>paragraph(text)),...model.scope.map(text=>paragraph(text)),table,...model.totals.map((text,index)=>paragraph(text,index===2)),...model.terms.map(text=>paragraph(text))]}]});
 return Packer.toBuffer(doc);
}
export async function renderQuotation(reference:string,content:CustomerContent,format:string){
 const model=customerDocumentModel(reference,content);
 if(format==="pdf")return {filename:reference+".pdf",mimeType:"application/pdf",bytes:await pdf(model)};
 if(format==="docx")return {filename:reference+".docx",mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",bytes:await word(model)};
 throw new BadRequestException("Select PDF or DOCX.");
}
