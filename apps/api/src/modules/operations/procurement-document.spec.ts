import { describe,expect,it } from "vitest";
import { unzipSync,strFromU8 } from "fflate";
import { procurementDocumentModel,renderProcurement } from "./procurement-document.js";
import type { ProcurementModel } from "@plpde/domain";
import { extractDocumentText } from "../collaboration/document-text.js";

const sample:ProcurementModel={quoteId:"quote-1",reference:"QT-001-R2",currencyCode:"PHP",budgetTotal:"1160.00",rows:[
  {sourceId:"line-1",sourceVersion:7,description:"PLC & relay",partNo:"P-01",quantity:"2",unit:"pc",note:"=1+2 <context>",supplierId:"supplier-1",supplier:"Current supplier",budgetUnitCost:"580.0000",budgetCost:"1160.00"}
]};
describe("FR-N5 procurement document generation",()=>{
  it("provides six common columns and only two authorized cost columns",()=>{
    const ordinary=procurementDocumentModel(sample,false);
    expect(ordinary.headers).toHaveLength(6);
    expect(JSON.stringify(ordinary)).not.toContain("1160.00");
    const commercial=procurementDocumentModel(sample,true);
    expect(commercial.headers).toHaveLength(8);
    expect(commercial.summary).toContain("1160.00");
  });
  it("generates valid OOXML structure with numeric cells and safe inline text",async()=>{
    const file=await renderProcurement(sample,false,"xlsx");
    expect(file.bytes.subarray(0,2).toString()).toBe("PK");
    const files=unzipSync(file.bytes);
    expect(Object.keys(files).sort()).toEqual(["[Content_Types].xml","_rels/.rels","xl/_rels/workbook.xml.rels","xl/workbook.xml","xl/worksheets/sheet1.xml"].sort());
    const sheet=strFromU8(files["xl/worksheets/sheet1.xml"]!);
    expect(sheet).toContain('r="C3"><v>2</v>');
    expect(sheet).toContain("PLC &amp; relay");
    expect(sheet).toContain("=1+2 &lt;context&gt;");
    expect(sheet).not.toContain("<f>");
    expect(sheet).not.toContain("1160.00");
    const cost=await renderProcurement(sample,true,"xlsx");
    expect(strFromU8(unzipSync(cost.bytes)["xl/worksheets/sheet1.xml"]!)).toContain("1160.00");
  });
  it("generates actual PDF bytes for both projections",async()=>{
    for(const commercial of [false,true]){
      const file=await renderProcurement(sample,commercial,"pdf");
      expect(file.bytes.subarray(0,5).toString()).toBe("%PDF-");
      expect(file.bytes.length).toBeGreaterThan(1000);
      if(process.env.CI==="true"){
        const content=await extractDocumentText(file.bytes,file.mimeType);
        expect(content).toContain("PROCUREMENT LIST");
        expect(content).toContain("Current supplier");
        if(commercial)expect(content).toContain("1160.00");
        else expect(content).not.toContain("1160.00");
      }
    }
  });
});
