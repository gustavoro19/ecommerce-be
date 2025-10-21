import express from "express";
import { MongoClient } from "mongodb";
import * as dotenv from "dotenv";
dotenv.config();

const PORT = Number(process.env.PORT || 3003);
const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) { console.error("Missing MONGODB_URI"); process.exit(1); }

const app = express();
app.use(express.json());

const client = new MongoClient(MONGODB_URI);
const db = client.db("ecomm");
const carts = db.collection<{
  userId: string;
  items: { sku: string; name: string; price: number; qty: number }[];
}>("carts");

const CATALOG_BASE_URL = process.env.CATALOG_BASE_URL || "http://catalog:3002";
async function fetchProductBySku(sku: string) {
  const resp = await fetch(`${CATALOG_BASE_URL}/products/${encodeURIComponent(sku)}`);
  if (!resp.ok) return null;
  const data = await resp.json();
  return data?.item ?? null;
}


const requireUser = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  const userId = req.header("x-user-id");
  if (!userId) return res.status(400).json({ ok:false, error:"missing x-user-id" });
  (req as any).userId = userId;
  next();
};

app.get("/health", (_req,res)=>res.json({ ok:true, service:"cart", ts:new Date().toISOString() }));
app.get("/db/health", async (_req,res)=>{
  try { await db.command({ ping:1 }); res.json({ ok:true }); }
  catch { res.status(500).json({ ok:false, error:"db unreachable" }); }
});

app.get("/cart", requireUser, async (req,res)=>{
  const userId = (req as any).userId as string;
  const cart = await carts.findOne({ userId }) || { userId, items: [] };
  res.json({ ok:true, cart });
});

app.post("/cart/items", requireUser, async (req,res)=>{
  const userId = (req as any).userId as string;
  const { sku, qty } = req.body || {};
  if (!sku || typeof qty!=="number" || qty<=0) {
    return res.status(400).json({ ok:false, error:"sku and qty>0 required" });
  }

  // lookup product from Catalog
  const product = await fetchProductBySku(String(sku));
  if (!product) return res.status(404).json({ ok:false, error:"product_not_found" });

  // optional stock check
  if (typeof product.inventory === "number" && qty > product.inventory) {
    return res.status(409).json({ ok:false, error:"insufficient_stock" });
  }

  // upsert item with priceSnapshot from Catalog
  // 1) if item doesn't exist, push it
  await carts.updateOne(
    { userId, "items.sku": { $ne: product.sku } },
    { $push: { items: { sku: product.sku, name: product.name, price: product.price, qty } } },
    { upsert: true }
  );
  // 2) if exists, increment qty (keeps original priceSnapshot)
  await carts.updateOne(
    { userId, "items.sku": product.sku },
    { $inc: { "items.$.qty": qty } }
  );

  const cart = await carts.findOne({ userId });
  res.json({ ok:true, cart });
});


app.patch("/cart/items", requireUser, async (req,res)=>{
  const userId = (req as any).userId as string;
  const { sku, qty } = req.body || {};
  if (!sku || typeof qty!=="number" || qty<0) return res.status(400).json({ ok:false, error:"sku, qty>=0 required" });

  if (qty === 0) {
    await carts.updateOne({ userId }, { $pull: { items: { sku } } });
  } else {
    // optional: stock check on update
    const product = await fetchProductBySku(String(sku));
    if (!product) return res.status(404).json({ ok:false, error:"product_not_found" });
    if (typeof product.inventory === "number" && qty > product.inventory) {
      return res.status(409).json({ ok:false, error:"insufficient_stock" });
    }
    await carts.updateOne({ userId, "items.sku": sku }, { $set: { "items.$.qty": qty } });
  }

  const cart = await carts.findOne({ userId }) || { userId, items: [] };
  res.json({ ok:true, cart });
});


app.delete("/cart/items/:sku", requireUser, async (req,res)=>{
  const userId = (req as any).userId as string;
  const { sku } = req.params;
  await carts.updateOne({ userId }, { $pull: { items: { sku } } });
  const cart = await carts.findOne({ userId }) || { userId, items: [] };
  res.json({ ok:true, cart });
});

app.delete("/cart", requireUser, async (req,res)=>{
  const userId = (req as any).userId as string;
  await carts.updateOne({ userId }, { $set: { items: [] } }, { upsert:true });
  res.json({ ok:true, cart:{ userId, items: [] } });
});

async function start(){
  await client.connect();
  await carts.createIndex({ userId:1 }, { unique:true, partialFilterExpression: { userId: { $exists: true } } });
  console.log("[cart] connected and index ensured");
  app.listen(PORT, ()=> console.log(`[cart] http://localhost:${PORT}`));
}
start().catch(err=>{ console.error(err); process.exit(1); });
