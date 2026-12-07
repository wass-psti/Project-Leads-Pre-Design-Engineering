import { test,expect } from "@playwright/test";
const api="http://localhost:4000/api/v1",web="http://localhost:3000";
test.use({actionTimeout:10000});
test("CP-PL-PDE-01F quotation draft workspace",async({page,request})=>{
 const u=await request.post(api+"/users",{data:{name:"Quotation Browser Admin",email:"quotation-browser@example.test",roleKey:"admin"}});expect(u.status()).toBe(201);const user=await u.json();const headers={"x-actor-id":user.id};
 const c=await request.post(api+"/clients",{data:{name:"Quotation Browser Client",preferredCurrencyCode:"PHP"}});expect(c.status()).toBe(201);const client=await c.json();
 const l=await request.post(api+"/leads",{data:{name:"Quotation Browser Lead",clientId:client.id,typeKey:"project",sourceKey:"email",assignees:[{userId:user.id,roleOnLead:"lead engineer"}],designObjectives:"PLC upgrade",scopeIn:"Automation",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"}});expect(l.status()).toBe(201);const lead=await l.json();
 const b=await request.post(api+"/leads/"+lead.id+"/boq/lines",{headers,data:{version:lead.version,description:"Quotation Browser PLC",quantity:"2",unit:"pc",modelPartNo:"QB-001",note:"Panel context",buyingPrice:"100",buyingCurrencyCode:"PHP"}});expect(b.status()).toBe(201);
 await test.step("Preview a BOQ-derived quotation with server totals and customer terms",async()=>{
   await page.goto(web+"/leads/"+lead.id);await page.getByLabel("Current operator for audit attribution").selectOption(user.id);await page.getByRole("tab",{name:/^Quotes/}).click();
   const editor=page.getByRole("form",{name:"Quotation draft editor"});await editor.getByLabel("Letterhead name").fill("Quotation Browser Company");await editor.getByLabel("Payment terms").fill("30 days");await editor.getByRole("checkbox",{name:"Show BOQ notes"}).check();await editor.getByRole("button",{name:"Preview quotation"}).click();
   await expect(page.getByText("Grand total: PHP 302.40",{exact:true})).toBeVisible();await expect(page.getByRole("table",{name:"Customer quotation preview"})).toContainText("Panel context");
 });
 await test.step("Persist and reload a quotation draft, then update note visibility",async()=>{
   await page.getByRole("button",{name:"Save quotation draft"}).click();await expect(page.getByText("Quotation draft saved.",{exact:true})).toBeVisible();
   await page.reload();await page.getByRole("tab",{name:/^Quotes/}).click();const table=page.getByRole("table",{name:"Quotation revisions"});await expect(table).toContainText("DRAFT");await table.getByRole("button",{name:"Edit draft"}).click();
   const editor=page.getByRole("form",{name:"Quotation draft editor"});await editor.getByRole("checkbox",{name:"Show BOQ notes"}).uncheck();await editor.getByRole("button",{name:"Preview quotation"}).click();await expect(page.getByText("Ready to save draft.",{exact:true})).toBeVisible();await page.getByRole("button",{name:"Save quotation draft"}).click();await expect(page.getByText("Quotation draft saved.",{exact:true})).toBeVisible();await expect(page.getByRole("table",{name:"Customer quotation preview"})).not.toContainText("Panel context");
 });
});
