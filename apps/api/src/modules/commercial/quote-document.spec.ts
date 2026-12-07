import { describe,expect,it } from "vitest";
import { customerDocumentModel,renderQuotation } from "./quote-document.js";
import type { CustomerContent } from "./quote-document.js";
const sample={schemaVersion:1,leadName:"PLC Upgrade",clientName:"Example Client",clientAddress:"Test Address",contactName:"Test Contact",letterheadName:"Example Company",letterheadAddress:"Company Address",designObjectives:"PLC upgrade",scopeIn:"Automation",scopeOut:"Civil",currencyCode:"PHP",taxName:"VAT",taxRate:"12",validityDate:"2027-01-06",showNotes:false,paymentTerms:"30 days",deliveryTerms:"14 days",exclusions:"Civil",lines:[{description:"PLC",partNo:"Q-001",quantity:"2",unit:"pc",note:"Hidden note",sellingUnitPrice:"135",lineTotal:"270.00",unitCost:"PRIVATE_COST_SENTINEL"} as CustomerContent["lines"][number]&{unitCost?:string}],totals:{subtotal:"270.00",taxTotal:"32.40",grandTotal:"302.40"},costTotal:"PRIVATE_COST_SENTINEL",marginPct:"PRIVATE_MARGIN_SENTINEL"} satisfies CustomerContent & Record<string,unknown>;
describe("Customer quotation document allowlist",()=>{
 it("excludes internal financial fields and hidden notes",()=>{
  const output=JSON.stringify(customerDocumentModel("QT-2026-0001-R1",sample));
  expect(output).toContain("Grand total: PHP 302.40");expect(output).toContain("135.00");
  expect(output).not.toContain("PRIVATE_COST_SENTINEL");expect(output).not.toContain("PRIVATE_MARGIN_SENTINEL");expect(output).not.toContain("Hidden note");
  expect(JSON.stringify(customerDocumentModel("QT-2026-0001-R1",{...sample,showNotes:true}))).toContain("Hidden note");
 });
 it("generates actual PDF and OOXML package bytes",async()=>{
  const pdf=await renderQuotation("QT-2026-0001-R1",sample,"pdf");
  const word=await renderQuotation("QT-2026-0001-R1",sample,"docx");
  expect(pdf.bytes.subarray(0,5).toString()).toBe("%PDF-");expect(word.bytes.subarray(0,2).toString()).toBe("PK");
  expect(pdf.bytes.length).toBeGreaterThan(1000);expect(word.bytes.length).toBeGreaterThan(1000);
 });
});
