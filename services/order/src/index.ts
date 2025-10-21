import express from "express";
import { MongoClient, ObjectId } from "mongodb";
import * as dotenv from "dotenv";
dotenv.config();

const PORT = Number(process.env.PORT || 3004);
const MONGODB_URI = process.env.MONGODB_URI!;
const CART_BASE_URL = process.env.CART_BASE_URL || "http://cart:3003";
const CATALOG_BASE_URL = process.env.CATALOG_BASE_URL || "http://catalog:3002";

if (!MONGODB_URI) { console.error("Missing MONGODB_URI"); process.exit(1); }

const app = express();
app.use(express.json());

const client = new MongoClient(MONGODB_URI);
const db = client.db("ecomm");
type OrderItem = { sku: string; name: string; price: number; qty: number };
type Order = {
  _id?: ObjectId;
  userId: string;
  items: OrderItem[];
  totals: { subtotal: number; tax: number; total: number; currency: string };
  status: "pending" | "paid" | "fulfilled" | "canceled";
  createdAt: Date;
};

const orders = db.collection<Order>("orders");

const requireUser = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  const userId = req.header("x-user-id");
  if (!userId) return res.status(400).json({ ok:false, error:"missing x-user-id" });
  (req as any).userId = userId;
  next();
};

// health
app.get("/health", (_req,res)=>res.json({ ok:true, service:"order", ts:new Date().toISOString() }));
// db health
app.get("/db/health", async (_req,res)=>{
  try { await db.command({ ping:1 }); res.json({ ok:true }); }
  catch { res.status(500).json({ ok:false, error:"db unreachable" }); }
});

// helpers to call other services
async function getCartForUser(userId: string){
  const resp = await fetch(`${CART_BASE_URL}/cart`, { headers: { "x-user-id": userId } });
  if (!resp.ok) throw new Error(`cart_fetch_failed:${resp.status}`);
  const data = await resp.json();
  return data?.cart as { userId: string; items: OrderItem[] };
}
async function getProductBySku(sku: string){
  const resp = await fetch(`${CATALOG_BASE_URL}/products/${encodeURIComponent(sku)}`);
  if (!resp.ok) return null;
  const data = await resp.json();
  return data?.item as { sku:string; name:string; price:number; inventory?:number } | null;
}
function computeTotals(items: OrderItem[]){
  const subtotal = items.reduce((sum,i)=> sum + i.price * i.qty, 0);
  const tax = 0; // MVP: add real tax later
  const total = subtotal + tax;
  return { subtotal, tax, total, currency: "USD" };
}

// POST /orders — create order from current cart
app.post("/orders", requireUser, async (req,res)=>{
  const userId = (req as any).userId as string;
  try {
    const cart = await getCartForUser(userId);
    const items = cart.items || [];
    if (items.length === 0) return res.status(400).json({ ok:false, error:"cart_empty" });

    // Re-validate each item against Catalog to confirm name/price and (optionally) stock
    const validated: OrderItem[] = [];
    for (const it of items) {
      const p = await getProductBySku(it.sku);
      if (!p) return res.status(404).json({ ok:false, error:`product_not_found:${it.sku}` });
      // (Optional) stock check: if (p.inventory && it.qty > p.inventory) { ... }
      validated.push({ sku: p.sku, name: p.name, price: p.price, qty: it.qty });
    }
    const totals = computeTotals(validated);
    const order: Order = { userId, items: validated, totals, status: "pending", createdAt: new Date() };
    const r = await orders.insertOne(order);
    res.status(201).json({ ok:true, orderId: String(r.insertedId), order });
  } catch (e:any) {
    console.error("[order] create failed:", e?.message || e);
    res.status(500).json({ ok:false, error:"order_create_failed" });
  }
});

// GET /orders — list user's orders
app.get("/orders", requireUser, async (req,res)=>{
  const userId = (req as any).userId as string;
  const list = await orders.find({ userId }).sort({ createdAt:-1 }).limit(20).toArray();
  res.json({ ok:true, items: list.map(o => ({ ...o, _id: String(o._id) })) });
});

// GET /orders/:id — fetch one order
app.get("/orders/:id", requireUser, async (req,res)=>{
  const userId = (req as any).userId as string;
  const id = req.params.id;
  if (!ObjectId.isValid(id)) return res.status(400).json({ ok:false, error:"bad_id" });
  const found = await orders.findOne({ _id: new ObjectId(id), userId });
  if (!found) return res.status(404).json({ ok:false, error:"not_found" });
  res.json({ ok:true, item: { ...found, _id: String(found._id) } });
});

async function start(){
  await client.connect();
  await orders.createIndex({ userId:1, createdAt:-1 });
  console.log("[order] connected and indexes ensured");
  app.listen(PORT, ()=> console.log(`[order] http://localhost:${PORT}`));
}
start().catch(err=>{ console.error(err); process.exit(1); });
