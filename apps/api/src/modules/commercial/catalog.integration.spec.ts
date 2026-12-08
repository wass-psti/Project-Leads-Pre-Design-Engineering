import { ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll,beforeAll,describe,expect,it } from "vitest";
import { withHostedFixture } from "../../identity/hosted-http-fixture.js";
import { AppModule } from "../../app.module.js";
import { DatabaseService } from "../../database/database.module.js";

type Data=Record<string,unknown>;
const record=(value:unknown)=>value as Data;
const enabled=process.env.CI==="true"&&Boolean(process.env.DATABASE_URL);
describe.skipIf(!enabled)("CP-PL-PDE-01E catalog and supplier foundation",()=>{
 let app:INestApplication,db:DatabaseService,base="",admin="",engineer="",supplierId="",productId="",leadId="";
 async function send(path:string,method="GET",body?:Data,status=200,actor=admin){
   const response=await fetch(base+path,{method,headers:{...(body?{"content-type":"application/json"}:{}),...(actor?{"x-actor-id":actor}:{})},...(body?{body:JSON.stringify(body)}:{})});
   const value:unknown=await response.json();expect(response.status,JSON.stringify(value)).toBe(status);return record(value);
 }
 beforeAll(async()=>{
   const url=new URL(process.env.DATABASE_URL??"");
   if(!["localhost","127.0.0.1"].includes(url.hostname)||url.pathname!=="/plpde"||process.env.PLPDE_SYNTHETIC_COSTING!=="true")throw new Error("Catalog acceptance requires disposable synthetic CI.");
   app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix("api/v1");app.useGlobalPipes(new ValidationPipe({transform:true,whitelist:true,forbidNonWhitelisted:true}));await app.listen(0,"127.0.0.1");base=await app.getUrl()+"/api/v1";db=app.get(DatabaseService);
   admin=String((await send("/users","POST",{name:"Catalog acceptance admin",email:"catalog-"+crypto.randomUUID()+"@example.test",roleKey:"admin"},201)).id);
   engineer=String((await send("/users","POST",{name:"Catalog acceptance engineer",email:"catalog-"+crypto.randomUUID()+"@example.test",roleKey:"engineer"},201)).id);
   const client=await send("/clients","POST",{name:"Catalog acceptance client",preferredCurrencyCode:"PHP"},201);
   leadId=String((await send("/leads","POST",{name:"Catalog acceptance lead",clientId:client.id,typeKey:"project",sourceKey:"email",assignees:[{userId:admin,roleOnLead:"lead engineer"}],designObjectives:"Controls",scopeIn:"PLC",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"},201)).id);
 },30000);
 afterAll(async()=>{if(app)await app.close();});
 it("FR-L1 creates suppliers and contacts with version checks and one primary contact",async()=>{
   const data={name:"Catalog integration supplier",brands:["Alpha","Beta"],paymentTerms:"30 days",leadTimeDays:14,notes:"Synthetic"};
   const row=await send("/suppliers","POST",data,201);supplierId=String(row.id);
   const contact={name:"First contact",email:"first@example.test",isPrimary:true,version:row.version};
   const updated=await send("/suppliers/"+supplierId+"/contacts","POST",contact,201);
   const next=await send("/suppliers/"+supplierId+"/contacts","POST",{...contact,name:"Second contact",email:null,version:updated.version},201);
   expect((next.contacts as Data[]).filter(item=>item.isPrimary)).toHaveLength(1);
   expect((next.contacts as Data[]).find(item=>item.isPrimary)?.name).toBe("Second contact");
   await send("/suppliers/"+supplierId,"PATCH",{...data,version:row.version},409);
   const saved=await send("/suppliers/"+supplierId,"PATCH",{...data,paymentTerms:"45 days",version:next.version});
   expect(saved.paymentTerms).toBe("45 days");
 });
 it("FR-K1/K3/K4 preserves cross-brand identities and rejects normalized duplicates",async()=>{
   const cat=await send("/products/categories","POST",{key:"catalog-integration",label:"Control equipment"},201);
   const data={partNo:"CAT-PLC-001",brand:"Alpha",description:"Catalog PLC",unit:"pcs",categoryId:cat.id,defaultSupplierId:supplierId,listBuyingPrice:"100",currencyCode:"PHP"};
   const product=await send("/products","POST",data,201);productId=String(product.id);
   expect(product.unit).toMatchObject({code:"pc"});
   const other=await send("/products","POST",{...data,brand:"Beta"},201);expect(other.id).not.toBe(product.id);
   await send("/products","POST",{...data,brand:" alpha ",partNo:"cat-plc-001"},409);
   await send("/products/"+productId,"PATCH",{...data,description:"Updated PLC",version:product.version});
   await send("/products/"+productId,"PATCH",{...data,version:product.version},409);
   const ordinary=await send("/products","GET",undefined,200,engineer);
   expect(ordinary.commercial).toBe(false);
   const found=(ordinary.products as Data[]).find(item=>item.id===productId);
   expect(found).not.toHaveProperty("listBuyingPrice");expect(found).not.toHaveProperty("currencyCode");
   await send("/products","POST",{...data,partNo:"denied"},403,engineer);
   const before=process.env.PLPDE_SYNTHETIC_COSTING;delete process.env.PLPDE_SYNTHETIC_COSTING;
   try {const blocked=await send("/products","GET",undefined,503);expect(blocked).not.toHaveProperty("products");}
   finally{if(before!==undefined)process.env.PLPDE_SYNTHETIC_COSTING=before;}
   await withHostedFixture({admin,engineer},async headers=>{
     const result=await fetch(base+"/products",{headers:headers("engineer")});
     expect(result.status).toBe(200);
     const data=record(await result.json());
     expect(data.commercial).toBe(false);
     const row=(data.products as Data[]).find(item=>item.id===productId);
     expect(row).toBeDefined();
     expect(row).not.toHaveProperty("listBuyingPrice");expect(row).not.toHaveProperty("currencyCode");
   });
 });
 it("FR-K4 previews mapped imports and rolls back a duplicate batch",async()=>{
   const data={text:"Part\tDescription\tUnit\tBrand\nCAT-IMPORT-1\tSensor\tpcs\tAlpha\nCAT-IMPORT-1\tSensor B\tpc\tBeta",mapping:{partNo:0,description:1,unit:2,brand:3},hasHeader:true};
   const preview=await send("/products/import/preview","POST",data,201);expect(preview.count).toBe(2);
   expect((preview.rows as Data[])[0]?.unit).toBe("pc");
   const bad={...data,text:data.text+"\ncat-import-1\tDuplicate\tpc\t alpha "};
   await send("/products/import","POST",bad,409);
   expect(await db.prisma.product.count({where:{partNo:{equals:"CAT-IMPORT-1",mode:"insensitive"}}})).toBe(0);
   expect((await send("/products/import","POST",data,201)).count).toBe(2);
 });
 it("supplier mappings preserve price history and omit protected prices from ordinary responses",async()=>{
   const supplier=await db.prisma.supplier.findUniqueOrThrow({where:{id:supplierId}});
   const data={productId,supplierSku:"SUP-001",lastPrice:"95",currencyCode:"PHP",leadTimeDays:7,version:supplier.version};
   const saved=await send("/suppliers/"+supplierId+"/products","POST",data,201);
   const row=await db.prisma.supplierProduct.findUniqueOrThrow({where:{id:String(saved.id)}});
   expect(row.lastPrice?.toString()).toBe("95");expect(row.priceDate).toBeTruthy();
   const current=await db.prisma.supplier.findUniqueOrThrow({where:{id:supplierId}});
   await send("/suppliers/"+supplierId+"/products","POST",{...data,lastPrice:"90",version:current.version},201);
   const audit=await db.prisma.auditLog.findMany({where:{entityType:"supplier_product",entityId:row.id}});
   expect(audit).toHaveLength(2);
   const ordinary=await send("/suppliers/"+supplierId+"/products","GET",undefined,200,engineer);
   expect((ordinary as unknown as Data[])[0]).not.toHaveProperty("lastPrice");
   const history=await send("/suppliers/"+supplierId+"/products/"+productId+"/history");
   expect((history as unknown as Data[]).map(row=>row.lastPrice)).toEqual(["90","95"]);
   await send("/suppliers/"+supplierId+"/products/"+productId+"/history","GET",undefined,403,engineer);
 });
 it("FR-K2 catalog-to-BOQ uses certified transaction and FR-L2 archive preserves references",async()=>{
   const endpoint="/leads/"+leadId+"/boq";
   const before=await send(endpoint);
   const added=await send(endpoint+"/catalog","POST",{version:before.version,productId,includePrice:true},201);
   const line=(added.lines as Data[])[0]!;
   expect(line).toMatchObject({quantity:"1",note:"",buyingPrice:"100",sellingTotal:"135.00",stalePrice:true});
   const persisted=await db.prisma.boqLine.findUniqueOrThrow({where:{id:String(line.id)}});
   expect(persisted.catalogProductId).toBe(productId);expect(persisted.supplierId).toBe(supplierId);
   await send(endpoint+"/catalog","POST",{version:before.version,productId,includePrice:true},409);
   await send(endpoint+"/catalog","POST",{version:added.version,productId,includePrice:true},403,engineer);
   const technical=await send(endpoint+"/catalog","POST",{version:added.version,productId,includePrice:false},201,engineer);
   expect((technical.lines as Data[])[1]?.pricingState).toBe("PENDING_PRICE");
   expect(await db.prisma.auditLog.count({where:{entityType:"boq_revision",entityId:leadId}})).toBe(2);
   const supplier=await db.prisma.supplier.findUniqueOrThrow({where:{id:supplierId}});
   await send("/suppliers/"+supplierId+"/archive","POST",{version:supplier.version},201);
   expect((await db.prisma.product.findUniqueOrThrow({where:{id:productId}})).defaultSupplierId).toBe(supplierId);
   expect((await db.prisma.boqLine.findUniqueOrThrow({where:{id:persisted.id}})).supplierId).toBe(supplierId);
 });
 it("manages category and supplier lifecycle and reassigns only selected product defaults",async()=>{
   const a=await send("/suppliers","POST",{name:"Reassignment origin",brands:[],status:"inactive"},201);
   const b=await send("/suppliers","POST",{name:"Reassignment destination",brands:[]},201);
   const category=await send("/products/categories","POST",{key:"category-lifecycle",label:"Original label"},201);
   const product=await send("/products","POST",{partNo:"REASSIGN-01",description:"Reassignment product",unit:"pc",categoryId:category.id,defaultSupplierId:b.id},201);
   const active=await send("/suppliers/"+a.id,"PATCH",{name:"Reassignment origin",brands:[],status:"active",version:a.version});
   const linked=await send("/products/"+product.id,"PATCH",{partNo:"REASSIGN-01",description:"Reassignment product",unit:"pc",categoryId:category.id,defaultSupplierId:active.id,version:product.version});
   const result=await send("/suppliers/"+active.id+"/reassign-products","POST",{version:active.version,targetSupplierId:b.id,targetVersion:b.version,productIds:[linked.id]},201);
   expect(result.updated).toBe(1);
   const persisted=await db.prisma.product.findUniqueOrThrow({where:{id:String(product.id)}});
   expect(persisted.defaultSupplierId).toBe(b.id);
   expect(persisted.version).toBe(Number(linked.version)+1);
   await send("/suppliers/"+active.id+"/reassign-products","POST",{version:active.version,targetSupplierId:b.id,targetVersion:b.version,productIds:[linked.id]},409);
   const renamed=await send("/products/categories/"+category.id,"PATCH",{version:category.version,label:"Renamed category"});
   await send("/products/categories/"+category.id+"/archive","POST",{version:renamed.version},201);
   const catalog=await send("/products");const saved=(catalog.products as Data[]).find(row=>row.id===product.id);
   expect(saved?.category).toMatchObject({label:"Renamed category"});
   expect((catalog.categories as Data[]).some(row=>row.id===category.id)).toBe(false);
 });
});
