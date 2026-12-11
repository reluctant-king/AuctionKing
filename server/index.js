/**
 * Optional MongoDB image store for player photos.
 * Run: npm i express mongoose multer cors dotenv
 * Then: node server/index.js (with MONGO_URL in env)
 *
 * Endpoints:
 *  POST /api/players/:number/photo   (multipart form field: photo)
 *  GET  /api/players/:number/photo   (returns image bytes)
 *  GET  /api/players/photos          (returns { [number]: "/api/players/:number/photo" })
 *
 * The frontend works fully without this (photos stored locally in browser).
 */
import express from "express";
import mongoose from "mongoose";
import multer from "multer";
import cors from "cors";

const app = express();
app.use(cors());
app.use(express.json());

const MONGO_URL = process.env.MONGO_URL || "mongodb://127.0.0.1:27017/wintercup";
const PORT = process.env.PORT || 4000;

const photoSchema = new mongoose.Schema({
  number: { type: Number, unique: true, index: true },
  name: String,
  contentType: String,
  data: Buffer,
  updatedAt: { type: Date, default: Date.now }
});
const Photo = mongoose.model("Photo", photoSchema);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024 } });

app.post("/api/players/:number/photo", upload.single("photo"), async (req, res) => {
  try {
    const number = Number(req.params.number);
    if (!req.file) return res.status(400).json({ error: "No file" });
    await Photo.findOneAndUpdate(
      { number },
      { number, name: req.body.name || "", contentType: req.file.mimetype, data: req.file.buffer, updatedAt: new Date() },
      { upsert: true }
    );
    res.json({ ok: true, number, url: `/api/players/${number}/photo` });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/players/:number/photo", async (req, res) => {
  const number = Number(req.params.number);
  const doc = await Photo.findOne({ number });
  if (!doc) return res.status(404).end();
  res.set("Content-Type", doc.contentType || "image/jpeg");
  res.set("Cache-Control", "no-store");
  res.send(doc.data);
});

app.get("/api/players/photos", async (_req, res) => {
  const docs = await Photo.find({}, { number: 1 }).lean();
  const map = {};
  docs.forEach(d => { map[d.number] = `/api/players/${d.number}/photo`; });
  res.json(map);
});

async function start() {
  try {
    await mongoose.connect(MONGO_URL);
    console.log("Mongo connected:", MONGO_URL);
  } catch (e) {
    console.warn("Mongo not connected (server will still run, but DB endpoints fail):", e.message);
  }
  app.listen(PORT, () => console.log(`API server on http://localhost:${PORT}`));
}
start();
