import { describe, expect, it } from "vitest";
import { reconcileProcurement, projectProcurement } from "./procurement.js";
import type { ProcurementBoqLine, ProcurementQuote } from "./procurement.js";

const line:ProcurementBoqLine={id:"line-1",version:7,position:1,description:"PLC",partNo:"P-01",quantity:"2",unit:"pc",note:"Internal installation note",supplier:{id:"supplier-1",name:"Current supplier",active:true},buyingPrice:"10",buyingCurrencyCode:"USD",priced:true};
const quote:ProcurementQuote={id:"quote-1",reference:"QT-001-R2",currencyCode:"PHP",costTotal:"1160",
  fxSnapshot:{quoteCurrencyCode:"PHP",baseCurrencyCode:"PHP",calculationDate:"2026-12-07T00:00:00Z",rates:[
    {fromCurrencyCode:"USD",toCurrencyCode:"PHP",rate:"58",effectiveDate:"2026-12-01T00:00:00Z"},
    {fromCurrencyCode:"USD",toCurrencyCode:"PHP",rate:"99",effectiveDate:"2026-12-08T00:00:00Z"}
  ]},customerSnapshot:{schemaVersion:1,currencyCode:"PHP",minorUnit:2,lines:[
    {boqLineId:line.id,position:1,description:line.description,partNo:line.partNo,quantity:"2",unit:"pc",note:null}
  ]},lines:[{boqLineId:line.id,description:line.description,quantity:"2",unit:"pc",note:line.note,unitCost:"580"}]};
describe("FR-N5 approved procurement reconciliation",()=>{
  it("preserves internal notes and current supplier with accepted FX and budget",()=>{
    const model=reconcileProcurement(quote,[line]);
    expect(model.rows[0]).toMatchObject({sourceVersion:7,description:"PLC",partNo:"P-01",quantity:"2",unit:"pc",note:line.note,supplier:"Current supplier",budgetUnitCost:"580.0000",budgetCost:"1160.00"});
    expect(model.budgetTotal).toBe("1160.00");
  });
  it("omits all protected cost and source fields from ordinary projection",()=>{
    const model=reconcileProcurement(quote,[line]);
    const plain=projectProcurement(model,false);
    expect(plain.rows[0]).toEqual({description:"PLC",partNo:"P-01",quantity:"2",unit:"pc",note:line.note,supplier:"Current supplier"});
    expect(plain).not.toHaveProperty("budgetTotal");
    expect(projectProcurement(model,true)).toMatchObject({budgetTotal:"1160.00",rows:[{budgetUnitCost:"580.0000",budgetCost:"1160.00"}]});
  });
  it("rejects changed quantity, description, part, unit, note or buying price",()=>{
    for(const change of [{quantity:"3"},{description:"Different PLC"},{partNo:"P-02"},{unit:"set"},{note:"Changed"},{buyingPrice:"11"}]){
      expect(()=>reconcileProcurement(quote,[{...line,...change}])).toThrow(/differs/);
    }
  });
  it("rejects removed, added or unrelated line identities",()=>{
    expect(()=>reconcileProcurement(quote,[])).toThrow(/differs/);
    expect(()=>reconcileProcurement(quote,[line,{...line,id:"extra"}])).toThrow(/differs/);
    expect(()=>reconcileProcurement(quote,[{...line,id:"other"}])).toThrow(/differs/);
  });
  it("rejects inconsistent accepted cost totals and incomplete snapshots",()=>{
    expect(()=>reconcileProcurement({...quote,costTotal:"1159"},[line])).toThrow(/differs/);
    expect(()=>reconcileProcurement({...quote,customerSnapshot:{}},[line])).toThrow(/incomplete/);
    expect(()=>reconcileProcurement({...quote,fxSnapshot:{}},[line])).toThrow();
  });
  it("never invents missing supplier identity and rejects inactive suppliers",()=>{
    expect(reconcileProcurement(quote,[{...line,supplier:null}]).rows[0]).toMatchObject({supplier:null,supplierId:null});
    expect(()=>reconcileProcurement(quote,[{...line,supplier:{...line.supplier!,active:false}}])).toThrow(/inactive/);
  });
});
