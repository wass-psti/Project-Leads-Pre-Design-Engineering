import { test,expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
const api="http://localhost:4000/api/v1",web="http://localhost:3000";
test.use({actionTimeout:10000});
test("CP-PL-PDE-01F quotation draft workspace",async({page,request})=>{
 const u=await request.post(api+"/users",{data:{name:"Quotation Browser Admin",email:"quotation-browser@example.test",roleKey:"admin"}});expect(u.status()).toBe(201);const user=await u.json();const headers={"x-actor-id":user.id};
 const c=await request.post(api+"/clients",{data:{name:"Quotation Browser Client",preferredCurrencyCode:"PHP"}});expect(c.status()).toBe(201);const client=await c.json();
 const contactResponse=await request.post(api+"/clients/"+client.id+"/contacts",{headers,data:{name:"Quotation Browser Contact",email:"quote-browser-contact@example.test",isPrimary:true}});expect(contactResponse.status()).toBe(201);const contact=await contactResponse.json();
 const l=await request.post(api+"/leads",{data:{name:"Quotation Browser Lead",clientId:client.id,contactId:contact.id,typeKey:"project",sourceKey:"email",assignees:[{userId:user.id,roleOnLead:"lead engineer"}],designObjectives:"PLC upgrade",scopeIn:"Automation",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"}});expect(l.status()).toBe(201);const lead=await l.json();
 const b=await request.post(api+"/leads/"+lead.id+"/boq/lines",{headers,data:{version:lead.version,description:"Quotation Browser PLC",quantity:"2",unit:"pc",modelPartNo:"QB-001",note:"Panel context",buyingPrice:"100",buyingCurrencyCode:"PHP"}});expect(b.status()).toBe(201);
 let pdf;
 await test.step("Preview a BOQ-derived quotation with server totals and customer terms",async()=>{
   await page.goto(web+"/leads/"+lead.id);await page.getByLabel("Current operator for audit attribution").selectOption(user.id);await page.getByRole("tab",{name:/^Quotes/}).click();
   const editor=page.getByRole("form",{name:"Quotation draft editor"});await editor.getByLabel("Letterhead name").fill("Quotation Browser Company");await editor.getByLabel("Payment terms").fill("30 days");await editor.getByRole("checkbox",{name:"Show BOQ notes"}).check();await editor.getByRole("button",{name:"Preview quotation"}).click();
   await expect(page.getByText("Grand total: PHP 302.40",{exact:true})).toBeVisible();await expect(page.getByRole("table",{name:"Customer quotation preview"})).toContainText("Panel context");await expect(page.getByRole("table",{name:"Customer quotation preview"}).getByRole("cell",{name:"135.00",exact:true})).toBeVisible();
 });
 await test.step("Persist and reload a quotation draft, then update note visibility",async()=>{
   await page.getByRole("button",{name:"Save quotation draft"}).click();await expect(page.getByText("Quotation draft saved.",{exact:true})).toBeVisible();
   await page.reload();await page.getByRole("tab",{name:/^Quotes/}).click();const table=page.getByRole("table",{name:"Quotation revisions"});await expect(table).toContainText("DRAFT");await table.getByRole("button",{name:"Edit draft"}).click();
   const editor=page.getByRole("form",{name:"Quotation draft editor"});await editor.getByRole("checkbox",{name:"Show BOQ notes"}).uncheck();await editor.getByRole("button",{name:"Preview quotation"}).click();await expect(page.getByText("Ready to save draft.",{exact:true})).toBeVisible();await page.getByRole("button",{name:"Save quotation draft"}).click();await expect(page.getByText("Quotation draft saved.",{exact:true})).toBeVisible();await expect(page.getByRole("table",{name:"Customer quotation preview"})).not.toContainText("Panel context");
 });

 await test.step("Download actual quotation PDF and editable Word",async()=>{
   const table=page.getByRole("table",{name:"Quotation revisions"});
   let pending=page.waitForEvent("download");await table.getByRole("button",{name:"Download PDF"}).click();let downloaded=await pending;expect(downloaded.suggestedFilename()).toMatch(/-R1\.pdf$/);pdf=await readFile(await downloaded.path());expect(pdf.subarray(0,5).toString()).toBe("%PDF-");
   pending=page.waitForEvent("download");await table.getByRole("button",{name:"Download Word"}).click();downloaded=await pending;expect(downloaded.suggestedFilename()).toMatch(/-R1\.docx$/);expect((await readFile(await downloaded.path())).subarray(0,2).toString()).toBe("PK");
 });
 await test.step("Request approval, approve and issue a quotation to disposable mailbox",async()=>{
   const policy=page.getByRole("form",{name:"Quotation policy"});await policy.getByLabel("Approval threshold (base currency, optional)").fill("100");await policy.getByRole("button",{name:"Save quotation policy"}).click();await expect(page.getByText("Quotation policy saved.",{exact:true})).toBeVisible();
   await page.getByRole("button",{name:"Request quotation approval"}).click();await expect(page.getByRole("table",{name:"Quotation revisions"})).toContainText("PENDING_APPROVAL");
   await page.getByRole("button",{name:"Approve quotation"}).click();await expect(page.getByText("Quotation approved.",{exact:true})).toBeVisible();
   await page.getByRole("form",{name:"Issue quotation"}).getByRole("button",{name:"Send test quotation"}).click();await expect(page.getByText("Quotation sent to disposable mailbox.",{exact:true})).toBeVisible({timeout:30000});await expect(page.getByRole("table",{name:"Quotation revisions"})).toContainText("SENT");
   const follow=page.getByRole("form",{name:/^Follow-up /}).first();await follow.getByLabel("Customer contact outcome").fill("Customer acknowledged.");await follow.getByRole("button",{name:"Record contact"}).click();await expect(page.getByText("Customer contact recorded.",{exact:true})).toBeVisible();
   await policy.getByLabel("Approval threshold (base currency, optional)").fill("");await policy.getByRole("button",{name:"Save quotation policy"}).click();await expect(page.getByText("Quotation policy saved.",{exact:true})).toBeVisible();
 });
 await test.step("Create replacement revision, supersede only on send and record customer acceptance",async()=>{
   const table=page.getByRole("table",{name:"Quotation revisions"});await table.getByRole("button",{name:"Create revision"}).click();
   const editor=page.getByRole("form",{name:"Quotation draft editor"});await editor.getByLabel("Payment terms").fill("45 days");await editor.getByRole("button",{name:"Preview quotation"}).click();await expect(page.getByText("Ready to save draft.",{exact:true})).toBeVisible();await page.getByRole("button",{name:"Save quotation draft"}).click();await expect(page.getByText("Quotation draft saved.",{exact:true})).toBeVisible();
   await expect(table.getByRole("row").filter({hasText:"-R1"})).toContainText("SENT");await expect(table.getByRole("row").filter({hasText:"-R2"})).toContainText("DRAFT");
   await page.getByRole("form",{name:"Issue quotation"}).getByRole("button",{name:"Send test quotation"}).click();await expect(page.getByText("Quotation sent to disposable mailbox.",{exact:true})).toBeVisible({timeout:30000});
   await expect(table.getByRole("row").filter({hasText:"-R1"})).toContainText("SUPERSEDED");await expect(table.getByRole("row").filter({hasText:"-R2"})).toContainText("SENT");await page.getByLabel("Customer decision note").fill("Accepted.");await page.getByRole("button",{name:"Record acceptance"}).click();await expect(table.getByRole("row").filter({hasText:"-R2"})).toContainText("ACCEPTED");
 });
 await test.step("Persist tender and upload/download an actual bid document",async()=>{
   const form=page.getByRole("form",{name:"Tender editor"});await form.getByLabel("Submission deadline (PHT)").fill("2027-01-03T10:00");await form.getByLabel("Bid bond status").fill("Requested");await form.getByRole("button",{name:"Save tender"}).click();await expect(page.getByText("Tender saved.",{exact:true})).toBeVisible();
   const upload=page.getByRole("form",{name:"Upload bid document"});await upload.getByLabel("Choose bid document").setInputFiles({name:"browser-bid.pdf",mimeType:"application/pdf",buffer:pdf});await upload.getByRole("button",{name:"Upload bid document"}).click();await expect(page.getByText("Tender document uploaded and scanned.",{exact:true})).toBeVisible({timeout:30000});
   const pending=page.waitForEvent("download");await page.getByRole("button",{name:"Download browser-bid.pdf"}).click();const downloaded=await pending;expect(await readFile(await downloaded.path())).toEqual(pdf);
   await page.reload();await page.getByRole("tab",{name:/^Quotes/}).click();await expect(page.getByRole("table",{name:"Tender records"})).toContainText("Requested");await expect(page.getByRole("table",{name:"Quotation revisions"}).getByRole("row").filter({hasText:"-R2"})).toContainText("ACCEPTED");
 });
});
