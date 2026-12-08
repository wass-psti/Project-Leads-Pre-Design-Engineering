import { test,expect } from "@playwright/test";
import { createServer as httpServer,request as httpRequest } from "node:http";
import { createServer as httpsServer } from "node:https";
import { readFile } from "node:fs/promises";

const web="https://127.0.0.1:3443",provider="https://127.0.0.1:3444";
const actor={id:"11111111-1111-4111-8111-111111111111",role:"engineer"};
let sequence=0,active=null,refreshes=0,revocations=0;
let gateway,auth,api;
const json=(res,status,value)=>{res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(value));};
const session=()=>({access_token:"header.claims.signature"+(++sequence),refresh_token:"fixture-refresh-"+sequence,expires_in:3600});
async function body(req){const chunks=[];for await(const chunk of req)chunks.push(chunk);return JSON.parse(Buffer.concat(chunks).toString()||"{}");}
function listen(server,port){return new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,"127.0.0.1",resolve);});}
function close(server){return new Promise(resolve=>{if(!server)return resolve();server.closeAllConnections();server.close(resolve);});}

test.use({ignoreHTTPSErrors:true,actionTimeout:10000});
test.beforeAll(async()=>{
  if(process.env.CI!=="true"||process.env.PLPDE_SYNTHETIC_COSTING!=="true")throw new Error("Hosted browser fixture is CI-only.");
  const tls={cert:await readFile(process.env.PLPDE_BROWSER_FIXTURE_CERT),key:await readFile(process.env.PLPDE_BROWSER_FIXTURE_KEY)};
  // Only these disposable, loopback-bound provider/API contracts are mocked.
  auth=httpsServer(tls,async(req,res)=>{
    const url=new URL(req.url,provider);
    if(req.headers.apikey!=="sb_publishable_fixture")return json(res,403,{});
    if(url.pathname==="/auth/v1/token"&&req.method==="POST"){
      const input=await body(req);
      if(url.searchParams.get("grant_type")==="password"){
        if(input.email!=="engineer@example.test"||input.password!=="fixture-password")return json(res,400,{});
      }else if(url.searchParams.get("grant_type")==="refresh_token"){
        if(!active||input.refresh_token!==active.refresh_token)return json(res,400,{});
        refreshes++;
      }else return json(res,400,{});
      active=session();return json(res,200,active);
    }
    if(url.pathname==="/auth/v1/logout"&&url.searchParams.get("scope")==="local"&&req.headers.authorization==="Bearer "+active?.access_token){
      active=null;revocations++;res.writeHead(204);return res.end();
    }
    return json(res,401,{});
  });
  api=httpServer((req,res)=>{
    if(!active||req.headers.authorization!=="Bearer "+active.access_token||req.headers["x-actor-id"])return json(res,401,{});
    const path=new URL(req.url,"http://127.0.0.1:3445").pathname;
    if(path==="/api/v1/identity/session")return json(res,200,actor);
    if(path==="/api/v1/users")return json(res,200,[{id:actor.id,name:"Fixture engineer",email:"engineer@example.test",status:"ACTIVE",role:{name:"Engineer"}}]);
    if(path==="/api/v1/rfqs/access")return json(res,200,{commercial:false});
    if(path==="/api/v1/collaboration/notifications")return json(res,200,{unread:0});
    if(path==="/api/v1/collaboration/workload")return json(res,200,[]);
    if(path==="/api/v1/leads"||path==="/api/v1/clients")return json(res,200,{items:[],total:0});
    return json(res,404,{});
  });
  gateway=httpsServer(tls,(req,res)=>{
    const upstream=httpRequest({hostname:"127.0.0.1",port:3100,path:req.url,method:req.method,headers:{...req.headers,"x-forwarded-proto":"https"}},response=>{
      res.writeHead(response.statusCode,response.headers);response.pipe(res);
    });
    upstream.on("error",()=>{if(!res.headersSent)res.writeHead(503);res.end();});req.pipe(upstream);
  });
  await Promise.all([listen(auth,3444),listen(api,3445),listen(gateway,3443)]);
});
test.afterAll(async()=>{await Promise.all([close(gateway),close(auth),close(api)]);});

test("hosted browser login, restore, rotate and sign out with real gateway cookies",async({page,context})=>{
  test.setTimeout(90000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await test.step("Reject invalid credentials and sign in via the same-origin gateway",async()=>{
    await page.goto(web);
    await expect(page.getByRole("heading",{name:"Project Leads sign in"})).toBeVisible();
    await page.getByLabel("Email").fill("engineer@example.test");
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button",{name:"Sign in",exact:true}).click();
    await expect(page.getByRole("alert").filter({hasText:"Sign in again."})).toBeVisible();
    await page.getByLabel("Password").fill("fixture-password");
    await page.getByRole("button",{name:"Sign in",exact:true}).click();
    await expect(page.getByText("Signed in · engineer",{exact:true})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Project Leads",exact:true})).toBeVisible();
    await expect(page.getByLabel("Current operator for audit attribution")).toHaveCount(0);
    const cookies=await context.cookies(web);
    for(const name of ["__Host-plpde-access","__Host-plpde-refresh"]){
      expect(cookies.find(row=>row.name===name)).toMatchObject({httpOnly:true,secure:true,sameSite:"Strict",path:"/"});
    }
    const storage=await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}));
    expect(storage).not.toContain(active.access_token);expect(storage).not.toContain(active.refresh_token);
  });
  await test.step("Restore session after reload and rotate after access-cookie expiry",async()=>{
    await page.reload();
    await expect(page.getByText("Signed in · engineer",{exact:true})).toBeVisible();
    expect(refreshes).toBe(0);
    await context.clearCookies({name:"__Host-plpde-access"});
    await page.reload();
    await expect(page.getByText("Signed in · engineer",{exact:true})).toBeVisible();
    expect(refreshes).toBe(1);
    const cookies=await context.cookies(web);
    expect(cookies.find(row=>row.name==="__Host-plpde-refresh")?.value).toBe(active.refresh_token);
  });
  await test.step("Sign out the current browser session and clear another tab",async()=>{
    const second=await context.newPage();await second.goto(web);
    await expect(second.getByText("Signed in · engineer",{exact:true})).toBeVisible();
    await page.getByRole("button",{name:"Sign out",exact:true}).click();
    await expect(page.getByRole("heading",{name:"Project Leads sign in"})).toBeVisible();
    await expect(second.getByRole("heading",{name:"Project Leads sign in"})).toBeVisible();
    expect(revocations).toBe(1);
    expect((await context.cookies(web)).filter(row=>row.name.startsWith("__Host-plpde-"))).toHaveLength(0);
    await second.close();
  });
  expect(errors).toEqual([]);
});
