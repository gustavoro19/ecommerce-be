import express from "express";
import { MongoClient } from "mongodb";
import * as dotenv from "dotenv";

dotenv.config();

const PORT = Number(process.env.PORT || 3002);
const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error("Missing MONGODB_URI in .env");
  process.exit(1);
}

const app = express();
app.use(express.json());

const client = new MongoClient(MONGODB_URI);
const db = client.db("ecomm");
const products = db.collection("products");

// health
app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "catalog", timestamp: new Date().toISOString() });
});

// db health
app.get("/db/health", async (_req, res) => {
  try {
    await db.command({ ping: 1 });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: "db unreachable" });
  }
});

// seed 2 demo products (idempotent on sku)
app.post("/products/seed", async (_req, res) => {
  try {
    const demo = [
      { sku: "SKU-001", name: "Demo T-Shirt", price: 19.99, inventory: 100, categories: ["apparel"] },
      { sku: "SKU-002", name: "Demo Mug",     price: 12.50, inventory: 50,  categories: ["kitchen"] }
    ];
    for (const p of demo) {
      await products.updateOne({ sku: p.sku }, { $setOnInsert: p }, { upsert: true });
    }
    res.json({ ok: true, insertedOrExisting: demo.map(d => d.sku) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false });
  }
});

// list products
app.get("/products", async (_req, res) => {
  try {
    const list = await products.find({}, { projection: { _id: 0 } }).limit(20).toArray();
    res.json({ ok: true, items: list });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false });
  }
});

// get single product by sku (without _id)
app.get("/products/:sku", async (req, res) => {
  try {
    const sku = String(req.params.sku);
    const doc = await products.findOne(
      { sku },
      { projection: { _id: 0 } }
    );
    if (!doc) return res.status(404).json({ ok: false, error: "not_found" });
    res.json({ ok: true, item: doc });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false });
  }
});


async function start() {
  try {
    await client.connect();
    // ensure unique sku
    await products.createIndex({ sku: 1 }, { unique: true });
    console.log("[catalog] connected to Mongo and ensured index on sku");
    app.listen(PORT, () => {
      console.log(`[catalog] listening on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("[catalog] failed to start:", err);
    process.exit(1);
  }
}

start();
