import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();

const MONGO_URL = process.env.MONGO_URL;
if (!MONGO_URL) {
  console.error("MONGO_URL missing in .env");
  process.exit(1);
}

const photoSchema = new mongoose.Schema({
  number: { type: Number, unique: true, index: true },
  name: String,
  contentType: String,
  data: Buffer,
  updatedAt: { type: Date, default: Date.now }
});
const Photo = mongoose.model("Photo", photoSchema);

async function run() {
  await mongoose.connect(MONGO_URL, { serverSelectionTimeoutMS: 10000 });
  const before = await Photo.countDocuments();
  const res = await Photo.deleteMany({});
  const after = await Photo.countDocuments();
  console.log(JSON.stringify({ ok: true, before, deleted: res.deletedCount || 0, after }));
  await mongoose.disconnect();
}

run().catch(async (e) => {
  console.error("FLUSH_FAILED:", e.message);
  try { await mongoose.disconnect(); } catch {}
  process.exit(1);
});
