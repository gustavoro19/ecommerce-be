import express from "express";
import * as dotenv from "dotenv";
import Stripe from "stripe";
import { MongoClient, ObjectId } from "mongodb";
dotenv.config();

const PORT = Number(process.env.PORT || 3005);
const MONGODB_URI = process.env.MONGODB_URI!;
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY!;
const STRIPE_API_VERSION = (process.env.STRIPE_API_VERSION ||
  "2025-09-30.clover") as Stripe.LatestApiVersion;
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || "";

if (!MONGODB_URI || !STRIPE_SECRET_KEY) {
  console.error("Missing MONGODB_URI or STRIPE_SECRET_KEY");
  process.exit(1);
}

const stripe = new Stripe(STRIPE_SECRET_KEY, {
  apiVersion: STRIPE_API_VERSION,
});
const app = express();

// Stripe requires raw body for webhook verification:
app.use("/webhooks/stripe", express.raw({ type: "application/json" }));
// JSON for normal routes:
app.use(express.json());

import type { Request, Response, NextFunction } from "express";

const client = new MongoClient(MONGODB_URI);
const db = client.db("ecomm");
const orders = db.collection<{
  _id?: ObjectId;
  userId: string;
  items: { sku: string; name: string; price: number; qty: number }[];
  totals: { subtotal: number; tax: number; total: number; currency: string };
  status: "pending" | "paid" | "fulfilled" | "canceled";
  createdAt: Date;
  paymentIntentId?: string;
}>("orders");

const requireUser = (req: Request, res: Response, next: NextFunction) => {
  const userId = req.header("x-user-id");
  if (!userId)
    return res.status(400).json({ ok: false, error: "missing x-user-id" });
  (req as any).userId = userId;
  next();
};

app.get("/health", (_req, res) =>
  res.json({ ok: true, service: "payment", ts: new Date().toISOString() })
);
app.get("/db/health", async (_req, res) => {
  try {
    await db.command({ ping: 1 });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ ok: false, error: "db unreachable" });
  }
});

app.post(
  "/payments/create-intent",
  requireUser,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).userId as string;
      const { orderId } = req.body || {};
      if (!orderId || !ObjectId.isValid(orderId))
        return res.status(400).json({ ok: false, error: "bad_order_id" });

      const order = await orders.findOne({
        _id: new ObjectId(orderId),
        userId,
      });
      if (!order)
        return res.status(404).json({ ok: false, error: "order_not_found" });
      if (order.status !== "pending")
        return res.status(409).json({ ok: false, error: "order_not_pending" });

      const amount = Math.round(order.totals.total * 100); // dollars → cents
      const currency = (order.totals.currency || "USD").toLowerCase();

      // Create a PaymentIntent
      // Create a PaymentIntent (card-only, no redirects)
      // Create a PaymentIntent (auto methods, no redirects)
      const pi = await stripe.paymentIntents.create({
        amount,
        currency,
        metadata: { orderId: String(order._id) },
        automatic_payment_methods: {
          enabled: true,
          allow_redirects: "never", // <- key change
        },
      });

      // Save PI id into order
      await orders.updateOne(
        { _id: order._id },
        { $set: { paymentIntentId: pi.id } }
      );

      return res.status(201).json({
        ok: true,
        clientSecret: pi.client_secret,
        paymentIntentId: pi.id,
      });
    } catch (e: any) {
      console.error("[payment] create-intent failed:", e?.message || e);
      res.status(500).json({ ok: false, error: "create_intent_failed" });
    }
  }
);

app.post("/webhooks/stripe", async (req: Request, res: Response) => {
  if (!STRIPE_WEBHOOK_SECRET) {
    console.warn("[payment] webhook called but STRIPE_WEBHOOK_SECRET not set.");
    return res.status(500).send("webhook_secret_not_configured");
  }
  const sig = req.headers["stripe-signature"] as string | undefined;
  if (!sig) return res.status(400).send("missing_signature");

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      sig,
      STRIPE_WEBHOOK_SECRET
    );
  } catch (err: any) {
    console.error(
      "[payment] webhook signature verify failed:",
      err?.message || err
    );
    return res.status(400).send("invalid_signature");
  }

  try {
    if (event.type === "payment_intent.succeeded") {
      const pi = event.data.object as Stripe.PaymentIntent;
      const orderId = pi.metadata?.orderId;
      if (orderId && ObjectId.isValid(orderId)) {
        await orders.updateOne(
          { _id: new ObjectId(orderId) },
          { $set: { status: "paid" } }
        );
        console.log("[payment] order marked paid:", orderId);
      }
    }
    // You can handle other events like failed/refunded later.

    res.json({ received: true });
  } catch (e: any) {
    console.error("[payment] webhook handler failed:", e?.message || e);
    res.status(500).send("hook_error");
  }
});

async function start() {
  await client.connect();
  console.log("[payment] connected to Mongo");
  app.listen(PORT, () => console.log(`[payment] http://localhost:${PORT}`));
}
start().catch((err) => {
  console.error(err);
  process.exit(1);
});
