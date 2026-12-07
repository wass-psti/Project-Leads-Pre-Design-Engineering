import {test,expect} from "@playwright/test";
import {readFile} from "node:fs/promises";
const api="http://localhost:4000/api/v1",web="http://localhost:3000";
test("CP-PL-PDE-01G discussion and task workspace",async({page,request})=>{
 async function create(path,data,actor){const response=await request.post(api+path,{data,...(actor?{headers:{"x-actor-id":actor}}:{})});expect(response.status()).toBe(201);return response.json();}
 const author=await create("/users",{name:"Collaboration Browser Author",email:"collaboration-browser-author@example.test",roleKey:"admin"});
 const member=await create("/users",{name:"Collaboration Browser Member",email:"collaboration-browser-member@example.test",roleKey:"engineer"});
 const client=await create("/clients",{name:"Collaboration Browser Client",preferredCurrencyCode:"PHP"});
 const lead=await create("/leads",{name:"Collaboration Browser Lead",clientId:client.id,typeKey:"project",sourceKey:"email",assignees:[{userId:author.id,roleOnLead:"lead engineer"},{userId:member.id,roleOnLead:"contributor"}],designObjectives:"PLC upgrade",scopeIn:"Automation",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"},author.id);
 const operator=()=>page.getByLabel("Current operator for audit attribution");
 const editor=()=>page.getByRole("form",{name:"Activity editor"});
 const article=()=>page.getByRole("article",{name:"Update by Collaboration Browser Author"});
 await test.step("Post update, mention teammate and persist reaction",async()=>{
  await page.goto(web+"/leads/"+lead.id);await operator().selectOption(author.id);await page.getByRole("tab",{name:"Activity",exact:true}).click();
  await editor().getByLabel("Update text").fill("Hulat sa panel dimensions");await editor().getByText("Mention team members").click();await editor().getByLabel("Collaboration Browser Member",{exact:true}).check();await editor().getByRole("button",{name:"Post update"}).click();await expect(page.getByText("Update posted.",{exact:true})).toBeVisible();
  await article().getByRole("button",{name:"like 0",exact:true}).click();await expect(article().getByRole("button",{name:"like 1",exact:true})).toBeVisible();
 });
 await test.step("Receive mention, reply, search and generate assistive summary",async()=>{
  await operator().selectOption(member.id);await page.getByRole("link",{name:"Notifications, 2 unread"}).click();await expect(page.getByRole("heading",{name:"Inbox · 2 unread"})).toBeVisible();const mention=page.locator("div.border-t").filter({has:page.getByText("mention · Unread",{exact:true})});await mention.getByRole("button",{name:"Mark read",exact:true}).click();await expect(page.getByRole("heading",{name:"Inbox · 1 unread"})).toBeVisible();
  await page.goto(web+"/leads/"+lead.id);await page.getByRole("tab",{name:"Activity",exact:true}).click();await article().getByRole("button",{name:"Reply",exact:true}).click();await editor().getByLabel("Update text").fill("Awaiting client confirmation");await editor().getByRole("button",{name:"Post reply"}).click();await expect(page.getByText("Reply posted.",{exact:true})).toBeVisible();
  await page.getByLabel("Search activity").fill("Awaiting");await expect(page.getByText("Awaiting client confirmation",{exact:true})).toBeVisible();await article().getByRole("button",{name:"Summarize thread"}).click();await expect(page.getByRole("heading",{name:/Assistive extractive summary/})).toBeVisible();
 });
 await test.step("Convert post into task, assign owner and display overdue workload",async()=>{
  await page.getByLabel("Search activity").fill("");await article().getByRole("button",{name:"Convert to task"}).click();await expect(page.getByText("Task created from update.",{exact:true})).toBeVisible();await page.getByRole("tab",{name:"Tasks",exact:true}).click();
  const row=page.getByRole("row").filter({hasText:"Hulat sa panel dimensions"});await row.getByRole("button",{name:"Edit task"}).click();const form=page.getByRole("form",{name:"Task editor"});await form.getByLabel("Task owner").selectOption(member.id);await form.getByLabel("Due date (PHT)").fill("2020-01-01");await form.getByRole("button",{name:"Save task"}).click();await expect(row).toContainText("Overdue");
  await page.goto(web);await expect(page.getByRole("heading",{name:"My assigned tasks · 1 overdue"})).toBeVisible();await expect(page.getByRole("link",{name:/Hulat sa panel dimensions/})).toBeVisible();
 });
 await test.step("Reload task registry and switch list/board views",async()=>{
  await page.goto(web+"/leads/"+lead.id);await page.getByRole("tab",{name:"Tasks",exact:true}).click();await expect(page.getByRole("table",{name:"Task registry"})).toContainText("Hulat sa panel dimensions");await page.getByRole("button",{name:"Board view"}).click();await expect(page.getByRole("button",{name:/Hulat sa panel dimensions/})).toBeVisible();
 });

 await test.step("Download editable template and upload native document, then retrieve identical bytes",async()=>{
  await page.getByRole("tab",{name:"Documents",exact:true}).click();let pending=page.waitForEvent("download");await page.getByRole("button",{name:"Download scope template"}).click();let downloaded=await pending;const bytes=await readFile(await downloaded.path());expect(bytes.subarray(0,2).toString()).toBe("PK");
  const form=page.getByRole("form",{name:"Document upload"});await form.getByLabel("Choose document").setInputFiles({name:"browser-scope.docx",mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",buffer:bytes});await form.getByRole("button",{name:"Upload document"}).click();await expect(page.getByText("Document uploaded and scanned.",{exact:true})).toBeVisible({timeout:30000});
  await page.getByLabel("Search document text, filenames and categories").fill("PLC upgrade");const table=page.getByRole("table",{name:"Document versions"});await expect(table).toContainText("browser-scope.docx");await expect(table).toContainText("Text indexed");
  pending=page.waitForEvent("download");await table.getByRole("button",{name:"Download browser-scope.docx"}).click();downloaded=await pending;expect(await readFile(await downloaded.path())).toEqual(bytes);
 });
 await test.step("Render Gantt milestone and export the calendar",async()=>{
  await page.getByRole("tab",{name:"Timeline",exact:true}).click();await expect(page.getByRole("heading",{name:"Task Gantt timeline"})).toBeVisible();await expect(page.getByLabel("Hulat sa panel dimensions date range")).toBeVisible();
  const pending=page.waitForEvent("download");await page.getByRole("button",{name:"Download calendar (.ics)"}).click();const downloaded=await pending;const content=await readFile(await downloaded.path(),"utf8");expect(content).toContain("BEGIN:VCALENDAR");expect(content).toContain("Hulat sa panel dimensions");
 });
});
