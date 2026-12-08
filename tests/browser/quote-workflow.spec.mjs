import { test,expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
const api="http://localhost:4000/api/v1",web="http://localhost:3000";
test.use({actionTimeout:10000});
test("CP-PL-PDE-01F quotation draft workspace",async({page,request})=>{
 test.setTimeout(90000);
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
   await expect(table.getByRole("row").filter({hasText:"-R1"})).toContainText("SUPERSEDED");await expect(table.getByRole("row").filter({hasText:"-R2"})).toContainText("SENT");
   await page.getByRole("tab",{name:"Handover",exact:true}).click();
   await expect(page.getByText("Move the lead to PO received in Overview after recording an accepted quotation.")).toBeVisible();
   await expect(page.getByRole("button",{name:"Hand over to execution"})).toBeDisabled();
   await page.getByRole("tab",{name:/^Quotes/}).click();
   await table.getByRole("row").filter({hasText:"-R2"}).getByRole("button",{name:"View quotation"}).click();
   await page.getByLabel("Customer decision note").fill("Accepted.");await page.getByRole("button",{name:"Record acceptance"}).click();await expect(table.getByRole("row").filter({hasText:"-R2"})).toContainText("ACCEPTED");
 });
 await test.step("Persist tender and upload/download an actual bid document",async()=>{
   const form=page.getByRole("form",{name:"Tender editor"});await form.getByLabel("Submission deadline (PHT)").fill("2027-01-03T10:00");await form.getByLabel("Bid bond status").fill("Requested");await form.getByRole("button",{name:"Save tender"}).click();await expect(page.getByText("Tender saved.",{exact:true})).toBeVisible();
   const upload=page.getByRole("form",{name:"Upload bid document"});await upload.getByLabel("Choose bid document").setInputFiles({name:"browser-bid.pdf",mimeType:"application/pdf",buffer:pdf});await upload.getByRole("button",{name:"Upload bid document"}).click();await expect(page.getByText("Tender document uploaded and scanned.",{exact:true})).toBeVisible({timeout:30000});
   const pending=page.waitForEvent("download");await page.getByRole("button",{name:"Download browser-bid.pdf"}).click();const downloaded=await pending;expect(await readFile(await downloaded.path())).toEqual(pdf);
   await page.reload();await page.getByRole("tab",{name:/^Quotes/}).click();await expect(page.getByRole("table",{name:"Tender records"})).toContainText("Requested");await expect(page.getByRole("table",{name:"Quotation revisions"}).getByRole("row").filter({hasText:"-R2"})).toContainText("ACCEPTED");
 });
  await test.step("Open handover after automatic PO received transition and attach a scanned PO",async()=>{
    await page.getByRole("tab",{name:"Handover",exact:true}).click();
    const detail=await (await request.get(api+"/leads/"+lead.id,{headers})).json();
    expect(detail.stage.key).toBe("po_received");
    await expect(page.getByRole("form",{name:"Purchase order editor"})).toBeVisible();
    const upload=page.getByRole("form",{name:"Document upload"});
    await upload.getByLabel("Choose document").setInputFiles({name:"browser-po.pdf",mimeType:"application/pdf",buffer:pdf});
    await upload.getByRole("button",{name:"Upload document"}).click();
    await expect(page.getByText("Document uploaded and scanned.")).toBeVisible({timeout:30000});
    await page.getByRole("button",{name:"Refresh PO document choices"}).click();
    await expect(page.getByText("Document choices refreshed.")).toBeVisible();
    const editor=page.getByRole("form",{name:"Purchase order editor"});
    await editor.getByLabel("PO number").fill("PO-BROWSER-01");
    await editor.getByLabel("PO date").fill("2026-12-07");
    await editor.getByLabel("PO amount").fill("302.40");
    await editor.getByLabel("Scanned PO document").selectOption({label:"browser-po.pdf · v1"});
    await editor.getByRole("button",{name:"Save purchase order"}).click();
    await expect(page.getByText("Purchase order saved.")).toBeVisible();
    await expect(page.getByRole("table",{name:"Handover purchase orders"})).toContainText("PO-BROWSER-01");
  });
  await test.step("Persist manager and attributed checklist without issuing a project code",async()=>{
    await page.getByLabel("Project manager",{exact:true}).selectOption(user.id);
    await page.getByRole("button",{name:"Save project manager"}).click();
    await expect(page.getByText("Project manager saved.")).toBeVisible();
    await page.getByRole("checkbox",{name:"PO checked against the quote (required)"}).check();
    await expect(page.getByText("Checklist updated.")).toBeVisible();
    await expect(page.getByRole("checkbox",{name:"PO checked against the quote (required)"})).toBeChecked();
    await expect(page.getByRole("checkbox",{name:"Procurement list issued (required)"})).toBeDisabled();
    await expect(page.getByRole("button",{name:"Hand over to execution"})).toBeDisabled();
    await page.reload();await page.getByRole("tab",{name:"Handover",exact:true}).click();
    await expect(page.getByLabel("Project manager",{exact:true})).toHaveValue(user.id);
    await expect(page.getByRole("checkbox",{name:"PO checked against the quote (required)"})).toBeChecked();
    await expect(page.getByRole("table",{name:"Handover purchase orders"})).toContainText("Checked");
    // A competing real API mutation makes this browser's version stale.
    const workspacePath=api+"/leads/"+lead.id+"/handover";
    const current=await (await request.get(workspacePath,{headers})).json();
    const competing=await request.patch(workspacePath+"/manager",{headers,data:{leadVersion:current.leadVersion,projectManagerId:user.id}});
    expect(competing.status()).toBe(200);
    const review=page.getByRole("checkbox",{name:"PO checked against the quote (required)"});
    const rejection=page.waitForResponse(response=>response.request().method()==="PATCH"&&response.url().startsWith(workspacePath+"/checklist/"));
    await review.click();
    expect((await rejection).status()).toBe(409);
    await expect(page.getByRole("alert").filter({hasText:"Lead changed. Reload the handover workspace."})).toHaveText("Lead changed. Reload the handover workspace.");
    await expect(review).toBeChecked();
    await expect(review).toBeEnabled();
    const persisted=await (await request.get(workspacePath,{headers})).json();
    expect(persisted.checklist.find(item=>item.key==="po_checked").isComplete).toBe(true);
    await page.reload();await page.getByRole("tab",{name:"Handover",exact:true}).click();
    await expect(review).toBeChecked();
  });
  await test.step("Generate scanned procurement PDF and XLSX with financial projection",async()=>{
    await page.getByRole("checkbox",{name:"Scope and BOQ approved (required)"}).check();
    await expect(page.getByText("Checklist updated.")).toBeVisible();
    await page.getByRole("checkbox",{name:"Confirm current supplier assignments"}).check();
    await page.getByRole("button",{name:"Generate procurement documents"}).click();
    await expect(page.getByText("Procurement documents generated.")).toBeVisible({timeout:45000});
    await expect(page.getByRole("checkbox",{name:"Procurement list issued (required)"})).toBeChecked();
    const table=page.getByRole("table",{name:"Procurement list"});
    await expect(table).toContainText("QB-001");await expect(table).toContainText("Panel context");
    await expect(table).toContainText("200.00");
    for(const format of ["PDF","XLSX"]){
      const pending=page.waitForEvent("download");
      await page.getByRole("button",{name:"Download procurement "+format}).click();
      const downloaded=await pending;const bytes=await readFile(await downloaded.path());
      expect(bytes.subarray(0,format==="PDF"?5:2).toString()).toBe(format==="PDF"?"%PDF-":"PK");
    }
    await page.reload();await page.getByRole("tab",{name:"Handover",exact:true}).click();
    await expect(page.getByRole("checkbox",{name:"Procurement list issued (required)"})).toBeChecked();
    const engineerResponse=await request.post(api+"/users",{data:{name:"Procurement Browser Engineer",email:"procurement-browser-engineer@example.test",roleKey:"engineer"}});
    expect(engineerResponse.status()).toBe(201);const engineer=await engineerResponse.json();
    // The operator directory is loaded at page entry; refresh after creating a new fixture.
    await page.reload();await page.getByRole("tab",{name:"Handover",exact:true}).click();
    await page.getByLabel("Current operator for audit attribution").selectOption(engineer.id);
    await expect(page.getByLabel("Current operator for audit attribution")).toHaveValue(engineer.id);
    await expect(table.getByRole("columnheader",{name:/Budget cost/})).toHaveCount(0);
    await expect(table).toContainText("QB-001");
    const pending=page.waitForEvent("download");await page.getByRole("button",{name:"Download procurement XLSX"}).click();
    const ordinary=await pending;expect(ordinary.suggestedFilename()).not.toContain("-budget");
    expect((await readFile(await ordinary.path())).subarray(0,2).toString()).toBe("PK");
  });
  await test.step("Complete handover atomically and retain read-only documents",async()=>{
    await page.getByLabel("Current operator for audit attribution").selectOption(user.id);
    const ready=page.getByRole("button",{name:"Hand over to execution"});
    await expect(ready).toBeDisabled();
    for(const label of ["Documents transferred","Kick-off scheduled","Client informed"]){
      await page.getByRole("checkbox",{name:label+" (required)"}).check();
      await expect(page.getByRole("checkbox",{name:label+" (required)"})).toBeEnabled();
    }
    await expect(ready).toBeEnabled();await ready.click();
    await expect(page.getByText("Project handed over.",{exact:true})).toBeVisible();
    const workspace=await (await request.get(api+"/leads/"+lead.id+"/handover",{headers})).json();
    expect(workspace.stageKey).toBe("handed_over");expect(workspace.project.projectCode).toMatch(/^PRJ-\d{4}-\d{3,}$/);
    await expect(page.getByText("Project code: "+workspace.project.projectCode)).toBeVisible();
    await expect(page.getByRole("form",{name:"Purchase order editor"})).toHaveCount(0);
    await page.reload();await page.getByRole("tab",{name:"Handover",exact:true}).click();
    await expect(page.getByText("Project code: "+workspace.project.projectCode)).toBeVisible();
    const pending=page.waitForEvent("download");await page.getByRole("button",{name:"Download procurement PDF"}).click();
    expect((await readFile(await (await pending).path())).subarray(0,5).toString()).toBe("%PDF-");
    await page.getByRole("tab",{name:"BOQ",exact:true}).click();
    await expect(page.getByText("BOQ is read-only after handover.",{exact:false})).toBeVisible();
    await expect(page.getByRole("button",{name:"Edit item"})).toBeDisabled();
    await page.getByRole("tab",{name:/^Quotes/}).click();
    await expect(page.getByText("Quotations are read-only after handover.",{exact:false})).toBeVisible();
    await expect(page.getByRole("button",{name:"Create revision"})).toHaveCount(0);
  });
  await test.step("Reopen as Admin with reason and re-complete the same project",async()=>{
    const path=api+"/leads/"+lead.id+"/handover";
    const before=await (await request.get(path,{headers})).json();
    await page.getByRole("tab",{name:"Handover",exact:true}).click();
    const form=page.getByRole("form",{name:"Administrative reopening"});
    await expect(form.getByRole("button",{name:"Reopen handover"})).toBeDisabled();
    await form.getByLabel("Reopening reason").fill("Disposable acceptance correction.");
    await form.getByRole("button",{name:"Reopen handover"}).click();
    await expect(page.getByText("Handover reopened.",{exact:true})).toBeVisible();
    await expect(page.getByRole("form",{name:"Purchase order editor"})).toBeVisible();
    await page.getByRole("button",{name:"Hand over to execution"}).click();
    await expect(page.getByText("Project handed over.",{exact:true})).toBeVisible();
    const after=await (await request.get(path,{headers})).json();
    expect(after.project.id).toBe(before.project.id);expect(after.project.projectCode).toBe(before.project.projectCode);
    expect(after.stageKey).toBe("handed_over");
  });
});
