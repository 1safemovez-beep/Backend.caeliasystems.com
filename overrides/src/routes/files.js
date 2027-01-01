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
// Text goes straight in; PDFs and pictures are read by her model in the brain.
const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|html?|xml|log|js|ts|py|css|yml|yaml)$/i;
const isText = (f) => /^text\//.test(f.mimetype) || /^application\/(json|xml|csv)$|\+(json|xml)$/.test(f.mimetype) || TEXT_EXT.test(f.originalname);

// Stores the file, then hands readable text to Caelia's brain as study material.
// The reply always says what happened to the brain step. It never claims she received more than she did.
filesRouter.post("/files", upload.single("file"), audit("upload", "file"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, error: "FILE_REQUIRED" });
    const r = run("INSERT INTO files_meta (filename, original_name, mime, size, uploaded_by) VALUES (?,?,?,?,?)",
      req.file.filename, req.file.originalname, req.file.mimetype, req.file.size, "alicia");
    const meta = get("SELECT * FROM files_meta WHERE id=?", r.lastInsertRowid);
    let brain = { sent: false, reason: "NOT_READABLE", note: `Saved. Caelia cannot read .${String(req.file.originalname || "").split(".").pop().toLowerCase() || "that kind of"} files yet. She reads text files, PDFs, Word, Excel, PowerPoint and pictures (PNG, JPEG, GIF, WebP).` };
    const PIC = /^image\/(png|jpe?g|gif|webp)$/i;
    const stored = join(config.storageDir, req.file.filename);
    if (isText(req.file)) {
      let text = "";
      try { text = (await readFile(stored, "utf8")).trim(); } catch { /* handled below */ }
      if (!text) brain = { sent: false, reason: "EMPTY", note: "Saved, but the file has no readable text." };
      else if (text.length > 60000) brain = { sent: false, reason: "TOO_LONG", note: "Saved, but it is over 60,000 characters. Send it in pieces." };
      else {
        const b = await brainCall("/api/brain/material", "POST", { title: req.file.originalname, text });
        brain = b.ok && b.data?.ok
          ? { sent: true, parts: b.data.parts, saved: b.data.saved, note: "Caelia has it and is working out the main points." }
          : { sent: false, reason: b.error || b.data?.error || "BRAIN_REFUSED", note: "Saved here, but the brain did not take it." };
      }
    } else if (req.file.mimetype === "application/pdf" || PIC.test(req.file.mimetype || "") || /\.(docx|xlsx|pptx)$/i.test(req.file.originalname || "")) {
      if (req.file.size > 10 * 1024 * 1024) brain = { sent: false, reason: "TOO_BIG", note: "Saved, but it is over 10 MB, which is the most she can read at once." };
      else {
        let data = "";
        try { data = (await readFile(stored)).toString("base64"); } catch { /* handled below */ }
        const b = data ? await brainCall("/api/brain/material/file", "POST", { title: req.file.originalname, mime: req.file.mimetype, data }) : { ok: false, error: "FILE_UNREADABLE" };
        brain = b.ok && b.data?.ok
          ? { sent: true, parts: b.data.parts, saved: b.data.saved, note: "Caelia read it and is working out the main points." }
          : { sent: false, reason: b.data?.error || b.error || "BRAIN_REFUSED", note: "Saved here. " + (b.data?.error || "Caelia could not read it just now.") };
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
