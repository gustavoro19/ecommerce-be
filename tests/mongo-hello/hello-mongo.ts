import { MongoClient } from "mongodb";

async function main() {
  // Use localhost here because this script runs on your host (WSL), not inside Docker.
  const uri = "mongodb://appuser:apppass@localhost:27017/ecomm?authSource=ecomm";
  const client = new MongoClient(uri);

  try {
    await client.connect();
    const db = client.db("ecomm");
    // Simple write + read to prove permissions:
    const col = db.collection("smoke_tests");
    const now = new Date();
    await col.insertOne({ at: now }); // let Mongo assign _id (ObjectId)
    const count = await col.countDocuments();
    console.log("Connected OK. smoke_tests count =", count);
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error("Mongo test failed:", err);
  process.exit(1);
});
