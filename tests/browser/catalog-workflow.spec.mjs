import { test,expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
const api="http://localhost:4000/api/v1",web="http://localhost:3000";
test.use({actionTimeout:10000});
test("CP-PL-PDE-01E catalog and supplier foundation",async({page,request})=>{
 test.setTimeout(120000);
 const u=await request.post(api+"/users",{data:{name:"Procurement Browser Admin",email:"procurement-browser@example.test",roleKey:"admin"}});expect(u.status()).toBe(201);const user=await u.json();
 const c=await request.post(api+"/clients",{data:{name:"Procurement Browser Client",preferredCurrencyCode:"PHP"}});expect(c.status()).toBe(201);const client=await c.json();
 const l=await request.post(api+"/leads",{data:{name:"Procurement Browser Lead",clientId:client.id,typeKey:"project",sourceKey:"email",assignees:[{userId:user.id,roleOnLead:"lead engineer"}],designObjectives:"Controls",scopeIn:"PLC",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"}});expect(l.status()).toBe(201);const lead=await l.json();
 let supplierId="",productId="";
 const headers={"x-actor-id":user.id};
 await test.step("Create supplier and primary contact in the directory",async()=>{
   await page.goto(web+"/suppliers");await page.getByLabel("Current operator for audit attribution").selectOption(user.id);
   const form=page.getByRole("form",{name:"Supplier editor"});await form.getByLabel("Supplier name").fill("Procurement Browser Supplier");await form.getByLabel("Brands (comma separated)").fill("Browser Brand");await form.getByLabel("Payment terms").fill("30 days");await form.getByLabel("Lead time days").fill("7");await form.getByRole("button",{name:"Save supplier"}).click();
   const row=page.getByRole("row").filter({hasText:"Procurement Browser Supplier"});await expect(row).toContainText("30 days");await row.getByRole("button",{name:"Manage contacts and products"}).click();
   const contact=page.getByRole("form",{name:"Supplier contact editor"});await contact.getByLabel("Contact name").fill("Procurement Browser Contact");await contact.getByLabel("Contact email").fill("supplier@example.test");await contact.getByRole("checkbox",{name:"Primary contact"}).check();await contact.getByRole("button",{name:"Save contact"}).click();await expect(page.getByText("Contact saved.",{exact:true})).toBeVisible();await expect(page.getByText("Procurement Browser Contact",{exact:false})).toBeVisible();
   const suppliers=await (await request.get(api+"/suppliers",{headers})).json();supplierId=suppliers.find(item=>item.name==="Procurement Browser Supplier").id;
 });
 await test.step("Create searchable catalog product with buying price and default supplier",async()=>{
   await page.goto(web+"/catalog");const form=page.getByRole("form",{name:"Catalog product editor"});await form.getByLabel("Part number").fill("BROWSER-PART-01");await form.getByLabel("Product description").fill("Browser catalog PLC");await form.getByLabel("Brand",{exact:true}).fill("Browser Brand");await form.getByLabel("Unit",{exact:true}).fill("pcs");await form.getByLabel("Default supplier").selectOption(supplierId);await form.getByLabel("Catalog buying price").fill("100");await form.getByLabel("Catalog buying currency").selectOption("PHP");await form.getByRole("button",{name:"Save product"}).click();
   await expect(page.getByRole("row").filter({hasText:"BROWSER-PART-01"})).toContainText("PHP 100");
   await page.getByLabel("Search products").fill("BROWSER-PART-01");const data=await(await request.get(api+"/products",{headers})).json();productId=data.products.find(item=>item.partNo==="BROWSER-PART-01").id;
 });
 await test.step("Import mapped spreadsheet rows and reload persisted catalog",async()=>{
   const form=page.getByRole("form",{name:"Catalog import"});await form.getByLabel("Excel rows").fill("Part\tDescription\tUnit\nBROWSER-IMPORT-01\tBrowser sensor\tpcs");await form.getByRole("button",{name:"Preview catalog import"}).click();await expect(page.getByText("1 valid products",{exact:true})).toBeVisible();await page.getByRole("button",{name:"Commit catalog import"}).click();await expect(page.getByText("Catalog imported.",{exact:true})).toBeVisible();await page.reload();await page.getByLabel("Search products").fill("BROWSER-IMPORT-01");await expect(page.getByRole("row").filter({hasText:"BROWSER-IMPORT-01"})).toContainText("Browser sensor");
 });
 await test.step("Copy a catalog product into a lead BOQ and verify persistent pricing",async()=>{
   await page.goto(web+"/leads/"+lead.id);await page.getByRole("tab",{name:"BOQ",exact:true}).click();await page.getByRole("button",{name:"Load product catalog"}).click();const form=page.getByRole("form",{name:"Catalog to BOQ"});await form.getByLabel("Catalog product").selectOption(productId);await form.getByRole("button",{name:"Add catalog item"}).click();const row=page.getByRole("row").filter({hasText:"Browser catalog PLC"});await expect(row).toContainText("PHP 135.00");await expect(row).toContainText("1 pc");await page.reload();await page.getByRole("tab",{name:"BOQ",exact:true}).click();await expect(row).toContainText("PHP 135.00");
 });

 await test.step("Persist supplier mapping and retrieve price history",async()=>{
   await page.goto(web+"/suppliers");const row=page.getByRole("row").filter({hasText:"Procurement Browser Supplier"});await row.getByRole("button",{name:"Manage contacts and products"}).click();
   const form=page.getByRole("form",{name:"Supplier product editor"});await form.getByLabel("Mapped product").selectOption(productId);await form.getByLabel("Supplier SKU").fill("BROWSER-SKU");await form.getByLabel("Supplier buying price").fill("95");await form.getByLabel("Supplier currency").selectOption("PHP");await form.getByRole("button",{name:"Save supplier product"}).click();
   await expect(page.getByText(/BROWSER-SKU PHP 95/)).toBeVisible();await page.getByRole("button",{name:"Load price history"}).click();await expect(page.getByRole("heading",{name:"Supplier price history"})).toBeVisible();
 });
 await test.step("Upload and download actual scanned PDF datasheet in Chromium",async()=>{
   const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>"];
   let text="%PDF-1.4\n";const offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+" 0 obj\n"+obj+"\nendobj\n";}const xref=Buffer.byteLength(text);text+="xref\n0 4\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
   const pdf=Buffer.from(text);await page.goto(web+"/catalog");await page.getByRole("row").filter({hasText:"BROWSER-PART-01"}).getByRole("button",{name:"Manage datasheets"}).click();const form=page.getByRole("form",{name:"Upload product datasheet"});
   await form.getByLabel("Choose datasheet").setInputFiles({name:"browser-datasheet.pdf",mimeType:"application/pdf",buffer:pdf});await form.getByRole("button",{name:"Upload datasheet"}).click();await expect(page.getByText("Datasheet uploaded and scanned.",{exact:true})).toBeVisible();
   await page.getByRole("button",{name:"Get datasheet link"}).click();const pending=page.waitForEvent("download");await page.getByRole("link",{name:"Download browser-datasheet.pdf"}).click();const downloaded=await pending;expect(await readFile(await downloaded.path())).toEqual(pdf);
 });
});
