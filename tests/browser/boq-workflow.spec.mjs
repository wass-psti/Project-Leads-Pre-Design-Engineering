import { test, expect } from "@playwright/test";
const api = "http://localhost:4000/api/v1", web = "http://localhost:3000";
test.use({ actionTimeout: 10_000 });

test("CP-PL-PDE-01D BOQ pricing, import, clone and history", async ({page,request}) => {
  test.setTimeout(180_000);
  const userResponse = await request.post(api+"/users",{data:{name:"BOQ Browser Admin",email:"boq-browser@example.test",roleKey:"admin"}});
  expect(userResponse.status()).toBe(201);
  const user=await userResponse.json();
  const clientResponse=await request.post(api+"/clients",{data:{name:"BOQ Browser Client",preferredCurrencyCode:"PHP"}});
  expect(clientResponse.status()).toBe(201);
  const client=await clientResponse.json();
  const data={clientId:client.id,typeKey:"project",sourceKey:"email",assignees:[{userId:user.id,roleOnLead:"lead engineer"}],designObjectives:"PLC upgrade",scopeIn:"Controls",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"};
  const primary=await request.post(api+"/leads",{data:{...data,name:"BOQ Browser Primary"}});
  const secondary=await request.post(api+"/leads",{data:{...data,name:"BOQ Browser Clone"}});
  expect(primary.status()).toBe(201); expect(secondary.status()).toBe(201);
  const lead=await primary.json(), clone=await secondary.json();
  const endpoint=api+"/leads/"+lead.id+"/boq";
  await page.goto(web+"/leads/"+lead.id);
  await page.getByLabel("Current operator for audit attribution").selectOption({value:user.id});
  await page.getByRole("tab",{name:"BOQ",exact:true}).click();
  const editor=page.getByRole("form",{name:"BOQ line editor"});
  const itemRow=(name)=>page.getByRole("row").filter({hasText:name});
  const notice=(value)=>page.getByText(value,{exact:true});

  await test.step("Create priced, zero and pending items with normalized units and notes",async()=>{
    await editor.getByLabel("Description",{exact:true}).fill("Browser PLC CPU");
    await editor.getByLabel("Quantity",{exact:true}).fill("2");
    await expect(editor.getByRole("combobox",{name:"Unit",exact:true})).toBeVisible();
    await editor.getByLabel("Unit",{exact:true}).fill("pcs");
    await editor.getByLabel("Context note").fill("x");
    await expect(editor.getByRole("combobox",{name:"Section",exact:true})).toBeVisible();
    await editor.getByLabel("Section",{exact:true}).fill("PLC and I/O");
    await editor.getByLabel("Buying price",{exact:true}).fill("100");
    await editor.locator("select").selectOption("PHP");
    await editor.getByRole("button",{name:"Add BOQ item"}).click();
    await expect(itemRow("Browser PLC CPU")).toContainText("PHP 270.00");
    await expect(itemRow("Browser PLC CPU")).toContainText("2 pc");
    await expect(itemRow("Browser PLC CPU")).toContainText("Low-information note");
    await editor.getByLabel("Description",{exact:true}).fill("Browser free item");
    await editor.getByLabel("Buying price",{exact:true}).fill("0");
    await editor.locator("select").selectOption("PHP");
    await editor.getByRole("button",{name:"Add BOQ item"}).click();
    await expect(itemRow("Browser free item")).toContainText("PHP 0.00");
    await editor.getByLabel("Description",{exact:true}).fill("Browser pending item");
    await editor.getByRole("button",{name:"Add BOQ item"}).click();
    await expect(itemRow("Browser pending item")).toContainText("Pending price");
  });

  await test.step("Edit line and persist ordering",async()=>{
    await itemRow("Browser PLC CPU").getByRole("button",{name:"Edit item"}).click();
    await editor.getByLabel("Quantity",{exact:true}).fill("3");
    await editor.getByRole("button",{name:"Save BOQ item"}).click();
    await expect(itemRow("Browser PLC CPU")).toContainText("PHP 405.00");
    await itemRow("Browser pending item").getByRole("button",{name:"Move up"}).click();
    await expect(notice("BOQ order saved.")).toBeVisible();
    const response=await request.get(endpoint,{headers:{"x-actor-id":user.id}});
    expect((await response.json()).lines[1].description).toBe("Browser pending item");
  });

  await test.step("Map and preview Excel paste then commit",async()=>{
    const form=page.getByRole("form",{name:"BOQ clipboard import"});
    await form.getByLabel("Tab-separated spreadsheet rows").fill("Item\tQty\tUnit\tNote\nBrowser pasted cable\t4\tlenght\ty");
    await form.getByLabel("Note column",{exact:true}).fill("4");
    await form.getByRole("button",{name:"Preview import"}).click();
    await expect(notice("1 valid rows ready to import")).toBeVisible();
    await page.getByRole("button",{name:"Commit import"}).click();
    await expect(itemRow("Browser pasted cable")).toContainText("4 length");
    await expect(itemRow("Browser pasted cable")).toContainText("Low-information note");
  });

  await test.step("Recalculate quote currency using stored FX and detect missing FX",async()=>{
    const fx=page.getByRole("form",{name:"Dated FX rate"});
    await fx.locator("select").nth(0).selectOption("PHP");
    await fx.locator("select").nth(1).selectOption("USD");
    await fx.getByLabel("FX rate",{exact:true}).fill("0.02");
    await fx.getByLabel("FX effective date").fill("2026-11-02");
    await fx.getByLabel("FX source").fill("Synthetic browser rate");
    await fx.getByRole("button",{name:"Save dated FX rate"}).click();
    await expect(notice("FX rate saved.")).toBeVisible();
    const currency=page.getByRole("form",{name:"Quote currency"});
    await currency.locator("select").selectOption("USD");
    await currency.getByRole("button",{name:"Change quote currency"}).click();
    await expect(itemRow("Browser PLC CPU")).toContainText("USD 8.10");
    await currency.locator("select").selectOption("SAR");
    await currency.getByRole("button",{name:"Change quote currency"}).click();
    await expect(itemRow("Browser PLC CPU")).toContainText("Missing FX rate");
    await currency.locator("select").selectOption("PHP");
    await currency.getByRole("button",{name:"Change quote currency"}).click();
    await expect(itemRow("Browser PLC CPU")).toContainText("PHP 405.00");
  });

  await test.step("Archive item and inspect persisted historical comparison",async()=>{
    page.once("dialog",dialog=>dialog.accept());
    await itemRow("Browser pending item").getByRole("button",{name:"Archive item"}).click();
    await expect(notice("BOQ item archived.")).toBeVisible();
    await expect(itemRow("Browser pending item")).toHaveCount(0);
    await page.getByRole("button",{name:"Load revisions"}).click();
    await expect(page.getByRole("columnheader",{name:"Earlier revision",exact:true})).toBeVisible();
    await expect(page.getByRole("columnheader",{name:"Later revision",exact:true})).toBeVisible();
    await page.reload();
    await page.getByRole("tab",{name:"BOQ",exact:true}).click();
    await expect(itemRow("Browser PLC CPU")).toContainText("PHP 405.00");
  });

  await test.step("Clone priced BOQ to another lead and preserve source",async()=>{
    await page.goto(web+"/leads/"+clone.id);
    await page.getByRole("tab",{name:"BOQ",exact:true}).click();
    const form=page.getByRole("form",{name:"Clone BOQ"});
    await form.locator("select").selectOption(lead.id);
    await form.getByRole("checkbox",{name:"Copy buying prices and original price age"}).check();
    await form.getByRole("button",{name:"Clone BOQ"}).click();
    await expect(itemRow("Browser PLC CPU")).toContainText("PHP 405.00");
    const original=await request.get(endpoint,{headers:{"x-actor-id":user.id}});
    const copied=await request.get(api+"/leads/"+clone.id+"/boq",{headers:{"x-actor-id":user.id}});
    expect((await original.json()).lines).toHaveLength(3);
    expect((await copied.json()).lines).toHaveLength(3);
  });
});
