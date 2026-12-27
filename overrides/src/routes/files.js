import { Router } from "express";
import multer from "multer";
import { join } from "node:path";
import { createReadStream, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { all, get, run } from "../db/index.js";
import { config } from "../config.js";
import { audit } from "../middleware/audit.js";
import { brainCall } from "../services/brainClient.js";
export const filesRouter = Router();

// Metadata lives in the DB; bytes live in STORAGE_DIR (never in the DB).
const upload = multer({
  dest: config.storageDir,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB per file
});

filesRouter.get("/files", (_req, res) => {
  res.json({ ok: true, files: all("SELECT * FROM files_meta ORDER BY id DESC") });
});
const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|html?|xml|log|js|ts|py|css|yml|yaml)$/i;
const isText = (f) => /^text\//.test(f.mimetype) || /json|xml|csv/.test(f.mimetype) || TEXT_EXT.test(f.originalname);

// Stores the file, then hands readable text to Caelia's brain as study material.
// The reply always says what happened to the brain step. It never claims she received more than she did.
filesRouter.post("/files", upload.single("file"), audit("upload", "file"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, error: "FILE_REQUIRED" });
    const r = run("INSERT INTO files_meta (filename, original_name, mime, size, uploaded_by) VALUES (?,?,?,?,?)",
      req.file.filename, req.file.originalname, req.file.mimetype, req.file.size, "alicia");
    const meta = get("SELECT * FROM files_meta WHERE id=?", r.lastInsertRowid);
    let brain = { sent: false, reason: "NOT_READABLE_YET", note: "Saved. Caelia can read text files right now (txt, md, csv, json, html). Other types are stored but she cannot read them yet." };
    if (isText(req.file)) {
      let text = "";
      try { text = (await readFile(join(config.storageDir, req.file.filename), "utf8")).trim(); } catch { /* handled below */ }
      if (!text) brain = { sent: false, reason: "EMPTY", note: "Saved, but the file has no readable text." };
      else if (text.length > 60000) brain = { sent: false, reason: "TOO_LONG", note: "Saved, but it is over 60,000 characters. Send it to her in pieces." };
      else {
        const b = await brainCall("/api/brain/material", "POST", { title: req.file.originalname, text });
        brain = b.ok && b.data?.ok
          ? { sent: true, parts: b.data.parts, saved: b.data.saved, note: "Caelia received it as study material." }
          : { sent: false, reason: b.error || b.data?.error || "BRAIN_REFUSED", note: "Saved here, but the brain did not take it." };
      }
    }
    res.json({ ok: true, ...meta, brain });
  } catch (e) { next(e); }
});
filesRouter.get("/files/:id/download", (req, res, next) => {
  try {
    const meta = get("SELECT * FROM files_meta WHERE id=?", req.params.id);
    if (!meta) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
    const p = join(config.storageDir, meta.filename);
    if (!existsSync(p)) return res.status(410).json({ ok: false, error: "FILE_MISSING" });
    res.setHeader("content-type", meta.mime);
    res.setHeader("content-disposition", `attachment; filename="${meta.original_name}"`);
    createReadStream(p).pipe(res);
  } catch (e) { next(e); }
});
filesRouter.delete("/files/:id", audit("delete", "file"), (req, res) => {
  run("DELETE FROM files_meta WHERE id=?", req.params.id);
  res.json({ ok: true, id: Number(req.params.id), note: "Metadata removed. Bytes in storage/ are cleaned by the host." });
});
