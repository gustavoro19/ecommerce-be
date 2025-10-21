import express from "express";
import { MongoClient, ObjectId } from "mongodb";
import * as dotenv from "dotenv";
import * as fs from "fs/promises";
import * as path from "path";
import argon2 from "argon2";
import { KeyObject, SignJWT, jwtVerify } from "jose";
import { createPrivateKey, createPublicKey } from "crypto";

dotenv.config();

const PORT = Number(process.env.PORT || 3001);
const MONGODB_URI = process.env.MONGODB_URI;
const JWT_ISSUER = process.env.JWT_ISSUER || "ecomm.local";
const JWT_AUDIENCE = process.env.JWT_AUDIENCE || "ecomm.clients";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "15m";

// ✅ assert as string so tsc knows they're not undefined (we still guard at runtime)
const PRIV_PATH = process.env.JWT_PRIVATE_KEY_PATH as string;
const PUB_PATH = process.env.JWT_PUBLIC_KEY_PATH as string;

if (!MONGODB_URI) {
  console.error("Missing MONGODB_URI");
  process.exit(1);
}
if (!PRIV_PATH || !PUB_PATH) {
  console.error("Missing JWT key paths");
  process.exit(1);
}

const app = express();
app.use(express.json());

const client = new MongoClient(MONGODB_URI);
const db = client.db("ecomm");
type User = {
  _id?: ObjectId;
  email: string;
  passwordHash: string;
  createdAt: Date;
};
const users = db.collection<User>("users");

// load keys once
let privateKey: KeyObject;
let publicKey: KeyObject;
async function loadKeys() {
  const privPem = await fs.readFile(PRIV_PATH, "utf8");
  const pubPem = await fs.readFile(PUB_PATH, "utf8");

  // Convert PEM → crypto KeyObject (this is what jose needs)
  privateKey = createPrivateKey({ key: privPem, format: "pem" });
  publicKey = createPublicKey({ key: pubPem, format: "pem" });
}

// helpers
async function issueAccessToken(userId: string, email: string) {
  const jwt = await new SignJWT({ sub: userId, email })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(JWT_EXPIRES_IN)
    .sign(privateKey);
  return jwt;
}

async function verifyAccessToken(token: string) {
  const { payload } = await jwtVerify(token, publicKey, {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
  return payload; // contains sub, email, iat, exp
}

function bearer(req: express.Request) {
  const h = req.headers.authorization || "";
  const m = /^Bearer\s+(.+)$/.exec(h);
  return m ? m[1] : null;
}

// routes
app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "user", timestamp: new Date().toISOString() });
});

app.get("/db/health", async (_req, res) => {
  try {
    await db.command({ ping: 1 });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ ok: false, error: "db unreachable" });
  }
});

// POST /auth/register { email, password }
app.post("/auth/register", async (req, res) => {
  const { email, password } = req.body || {};
  if (
    !email ||
    !password ||
    typeof email !== "string" ||
    typeof password !== "string"
  ) {
    return res
      .status(400)
      .json({ ok: false, error: "email_and_password_required" });
  }
  const existing = await users.findOne({ email: email.toLowerCase() });
  if (existing)
    return res.status(409).json({ ok: false, error: "email_in_use" });

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const doc: User = {
    email: email.toLowerCase(),
    passwordHash,
    createdAt: new Date(),
  };
  const r = await users.insertOne(doc);
  const token = await issueAccessToken(String(r.insertedId), doc.email);
  res.status(201).json({ ok: true, accessToken: token });
});

// POST /auth/login { email, password }
app.post("/auth/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password)
    return res
      .status(400)
      .json({ ok: false, error: "email_and_password_required" });
  const user = await users.findOne({ email: email.toLowerCase() });
  if (!user)
    return res.status(401).json({ ok: false, error: "invalid_credentials" });
  const ok = await argon2.verify(user.passwordHash, password);
  if (!ok)
    return res.status(401).json({ ok: false, error: "invalid_credentials" });
  const token = await issueAccessToken(String(user._id), user.email);
  res.json({ ok: true, accessToken: token });
});

// GET /me (Authorization: Bearer <token>)
app.get("/me", async (req, res) => {
  try {
    const token = bearer(req);
    if (!token)
      return res.status(401).json({ ok: false, error: "missing_bearer" });
    const payload = await verifyAccessToken(token);
    res.json({ ok: true, user: { id: payload.sub, email: payload.email } });
  } catch {
    res.status(401).json({ ok: false, error: "invalid_token" });
  }
});

async function start() {
  await client.connect();
  await users.createIndex({ email: 1 }, { unique: true });
  await loadKeys();
  console.log("[user] connected to Mongo & keys loaded");
  app.listen(PORT, () => console.log(`[user] http://localhost:${PORT}`));
}
start().catch((err) => {
  console.error(err);
  process.exit(1);
});
