import express from "express";
import mongoose from "mongoose";
import multer from "multer";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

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

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, mongo: mongoose.connection.readyState === 1 });
});

app.post("/api/players/:number/photo", upload.single("photo"), async (req, res) => {
  try {
    const number = Number(req.params.number);
    if (!Number.isFinite(number) || number <= 0) return res.status(400).json({ error: "Invalid player number" });
    if (!req.file) return res.status(400).json({ error: "No file" });

    await Photo.findOneAndUpdate(
      { number },
      {
        number,
        name: req.body.name || "",
        contentType: req.file.mimetype || "image/jpeg",
        data: req.file.buffer,
        updatedAt: new Date()
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    res.json({ ok: true, number, url: `/api/players/${number}/photo` });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/players/:number/photo", async (req, res) => {
  try {
    const number = Number(req.params.number);
    if (!Number.isFinite(number) || number <= 0) return res.status(400).end();
    const doc = await Photo.findOne({ number }).lean();
    if (!doc || !doc.data) return res.status(404).end();
    res.set("Content-Type", doc.contentType || "image/jpeg");
    res.set("Cache-Control", "no-store, no-cache, must-revalidate");
    res.send(Buffer.from(doc.data.buffer || doc.data));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/players/photos", async (_req, res) => {
  try {
    const docs = await Photo.find({}, { number: 1, updatedAt: 1 }).lean();
    const map = {};
    docs.forEach((d) => {
      map[d.number] = `/api/players/${d.number}/photo`;
    });
    res.json(map);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete("/api/players/:number/photo", async (req, res) => {
  try {
    const number = Number(req.params.number);
    if (!Number.isFinite(number) || number <= 0) return res.status(400).json({ error: "Invalid player number" });
    await Photo.deleteOne({ number });
    res.json({ ok: true, number });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Admin/dev utility: flush all stored photos
app.delete("/api/players/photos", async (_req, res) => {
  try {
    const result = await Photo.deleteMany({});
    res.json({ ok: true, deleted: result.deletedCount || 0 });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

async function start() {
  if (!process.env.MONGO_URL) {
    console.warn("MONGO_URL not set. Using fallback local MongoDB URL.");
  }
  try {
    await mongoose.connect(MONGO_URL, { serverSelectionTimeoutMS: 10000 });
    console.log("MongoDB connected");
  } catch (e) {
    console.error("MongoDB connection failed:", e.message);
  }
  app.listen(PORT, () => console.log(`API server on http://localhost:${PORT}`));
}

start();
