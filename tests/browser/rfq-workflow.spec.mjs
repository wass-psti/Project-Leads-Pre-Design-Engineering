import { test,expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
const api="http://localhost:4000/api/v1",web="http://localhost:3000";
test.use({actionTimeout:10000});
test("CP-PL-PDE-01E RFQ lifecycle and application",async({page,request})=>{
 test.setTimeout(120000);
 const u=await request.post(api+"/users",{data:{name:"RFQ Browser Admin",email:"rfq-browser@example.test",roleKey:"admin"}});expect(u.status()).toBe(201);const user=await u.json();const headers={"x-actor-id":user.id};
 const c=await request.post(api+"/clients",{data:{name:"RFQ Browser Client",preferredCurrencyCode:"PHP"}});expect(c.status()).toBe(201);const client=await c.json();
 const l=await request.post(api+"/leads",{data:{name:"RFQ Browser Lead",clientId:client.id,typeKey:"project",sourceKey:"email",assignees:[{userId:user.id,roleOnLead:"lead engineer"}],designObjectives:"Controls",scopeIn:"PLC",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"}});expect(l.status()).toBe(201);const lead=await l.json();
 const s=await request.post(api+"/suppliers",{headers,data:{name:"RFQ Browser Supplier",brands:["Browser"]}});expect(s.status()).toBe(201);const supplier=await s.json();
 const sc=await request.post(api+"/suppliers/"+supplier.id+"/contacts",{headers,data:{version:supplier.version,name:"RFQ Browser Contact",email:"rfq-browser-supplier@example.test",isPrimary:true}});expect(sc.status()).toBe(201);
 const b=await request.post(api+"/leads/"+lead.id+"/boq/lines",{headers,data:{version:lead.version,description:"RFQ Browser module",quantity:"2",unit:"pc",note:"x"}});expect(b.status()).toBe(201);
 let rfqId="";
 const findRow=()=>page.getByRole("row").filter({hasText:"RFQ Browser Supplier"}).filter({hasText:"RFQ Browser Lead"});
 await test.step("Create RFQ draft from default pending BOQ items",async()=>{
   await page.goto(web+"/rfqs");await page.getByLabel("Current operator for audit attribution").selectOption(user.id);
   const form=page.getByRole("form",{name:"RFQ draft editor"});await form.getByLabel("RFQ lead").selectOption(lead.id);await form.getByLabel("RFQ supplier").selectOption(supplier.id);await form.getByLabel("Reply due date").fill("2026-01-01");await expect(form.getByRole("checkbox",{name:/RFQ Browser module/})).toBeChecked();
   await form.getByRole("button",{name:"Save RFQ draft"}).click();await expect(findRow()).toContainText("DRAFT");
   const data=await(await request.get(api+"/rfqs",{headers})).json();rfqId=data.rfqs.find(row=>row.leadId===lead.id).id;
 });
 await test.step("Download RFQ spreadsheet and dispatch to disposable mailbox",async()=>{
   const download=page.waitForEvent("download");await page.getByRole("button",{name:"Download RFQ spreadsheet"}).click();const file=await download;expect(file.suggestedFilename()).toMatch(/^RFQ-.*\.csv$/);expect(await readFile(await file.path(),"utf8")).toContain("RFQ Browser module");
   const send=page.getByRole("form",{name:"Send RFQ"});await send.getByRole("button",{name:"Send test RFQ"}).click();await expect(findRow()).toContainText("SENT");await expect(findRow()).toContainText("Overdue reply");
 });
 await test.step("Record supplier reply and finalize",async()=>{
   const form=page.getByRole("form",{name:"RFQ reply editor"});await form.getByLabel("Quoted unit price 1").fill("50");await form.getByLabel("Quoted currency 1").selectOption("PHP");await form.getByLabel("Quoted lead time 1").fill("7");await form.getByLabel("Supplier note 1").fill("Ready");await form.getByRole("button",{name:"Save supplier reply"}).click();await expect(page.getByText("Supplier reply saved.",{exact:true})).toBeVisible();await page.getByRole("button",{name:"Finalize supplier reply"}).click();await expect(findRow()).toContainText("REPLIED");
 });
 await test.step("Compare, apply selected supplier price and verify BOQ persistence",async()=>{
   await page.getByRole("button",{name:"Compare supplier offers"}).click();await expect(page.getByText("50.00 · Lowest",{exact:true})).toBeVisible();
   await page.getByRole("button",{name:"Apply selected prices"}).click();await expect(findRow()).toContainText("APPLIED");await expect(page.getByText("1 BOQ items updated; 0 skipped.",{exact:true})).toBeVisible();
   await page.reload();await expect(findRow()).toContainText("APPLIED");
   const registry=await(await request.get(api+"/rfqs",{headers})).json();expect(registry.rfqs.find(row=>row.id===rfqId).status).toBe("APPLIED");
   await page.goto(web+"/leads/"+lead.id);await page.getByRole("tab",{name:"BOQ",exact:true}).click();await expect(page.getByRole("row").filter({hasText:"RFQ Browser module"})).toContainText("PHP 135.00");
 });

 await test.step("Hide RFQ navigation and data when selecting an ordinary synthetic role",async()=>{
   const response=await request.post(api+"/users",{data:{name:"RFQ Browser Engineer",email:"rfq-browser-engineer@example.test",roleKey:"engineer"}});expect(response.status()).toBe(201);const engineer=await response.json();
   await page.goto(web+"/rfqs");await expect(findRow()).toContainText("APPLIED");await page.getByLabel("Current operator for audit attribution").selectOption(engineer.id);
   await expect(page.getByText("RFQ data requires commercial access.",{exact:true})).toBeVisible();await expect(page.getByRole("link",{name:"Supplier RFQs",exact:true})).toHaveCount(0);
   await expect(findRow()).toHaveCount(0);await expect(page.getByRole("form",{name:"RFQ draft editor"})).toHaveCount(0);
   const denied=await request.get(api+"/rfqs",{headers:{"x-actor-id":engineer.id}});expect(denied.status()).toBe(403);
 });
});
