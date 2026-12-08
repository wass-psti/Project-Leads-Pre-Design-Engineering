import { readFileSync } from "node:fs";
import { describe,expect,it } from "vitest";
import { accessFor,operations,roleKeys } from "./operation-access.js";

describe("Hosted operation inventory",()=>{
  it("reconciles every operation, method and path with the generated contract",()=>{
    const document=JSON.parse(readFileSync(new URL("../../../../docs/api/openapi.generated.json",import.meta.url),"utf8")) as {paths:Record<string,Record<string,{operationId:string}>>};
    const expected=Object.entries(document.paths).flatMap(([path,methods])=>Object.entries(methods).filter(([method])=>["get","post","put","patch","delete"].includes(method)).map(([method,operation])=>({id:operation.operationId,method:method.toUpperCase(),path})));
    expect(operations.map(({id,method,path})=>({id,method,path}))).toEqual(expected);
    expect(new Set(operations.map(row=>row.id)).size).toBe(156);
    for(const row of operations)expect(row.roles.every(role=>roleKeys.includes(role))).toBe(true);
  });
  it("retains the four existing roles and denies unknown operations",()=>{
    for(const role of roleKeys)expect(accessFor("UnknownController_unknown",role)).toBe("deny");
    expect(accessFor("HandoverController_complete","admin")).toBe("allow");
    expect(accessFor("HandoverController_complete","sales_estimator")).toBe("allow");
    expect(accessFor("HandoverController_complete","engineer")).toBe("deny");
    expect(accessFor("HandoverController_reopen","sales_estimator")).toBe("deny");
    expect(accessFor("HandoverController_procurementDocument","viewer")).toBe("allow");
  });
  it("retains admin configuration, commercial RFQ and ordinary financial projection boundaries",()=>{
    for(const role of ["sales_estimator","engineer","viewer"] as const){
      expect(accessFor("UsersController_update",role)).toBe("deny");
      expect(accessFor("BoqController_fx",role)).toBe("deny");
    }
    expect(accessFor("RfqController_list","engineer")).toBe("deny");
    expect(accessFor("RfqController_availability","viewer")).toBe("allow");
    expect(accessFor("CatalogController_products","viewer")).toBe("allow");
    expect(accessFor("BoqController_get","engineer")).toBe("allow");
  });
  it("flags unresolved conditions and keeps production delivery deferred",()=>{
    expect(accessFor("UsersController_saveView","admin")).toBe("conditional");
    expect(accessFor("BoqController_update","engineer")).toBe("conditional");
    expect(accessFor("BoqController_update","viewer")).toBe("deny");
    expect(accessFor("QuoteController_send","admin")).toBe("deny");
    expect(accessFor("RfqController_send","sales_estimator")).toBe("deny");
  });
});
