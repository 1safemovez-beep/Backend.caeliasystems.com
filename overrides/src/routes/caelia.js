// Caelia overview + tutor queue for the Motherboard's hidden admin.
// Mounted under /api (owner sign-in required) through chatRouter.
// The backend holds the brain's key; the browser never sees it.
import { Router } from "express";
import { brainCall, brainConfigured } from "../services/brainClient.js";
import { auditLog } from "../middleware/audit.js";
export const caeliaRouter = Router();

const AVATAR_URL = () => String(process.env.AVATAR_URL || "https://caelia-avatar-production.up.railway.app").replace(/\/+$/, "");
const MOTHERBOARD_URL = () => String(process.env.MOTHERBOARD_URL || process.env.CANONICAL_DASHBOARD_URL || "https://motherboard.caeliasystems.com").replace(/\/+$/, "");
const BRAIN_URL = () => String(process.env.CAELIA_BRAIN_URL || "").trim().replace(/\/+$/, "").replace(/\/api$/, "");

async function ping(name, url) {
  if (!url) return { name, ok: false, note: "address not set" };
  const started = Date.now();
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    return { name, ok: r.ok, status: r.status, ms: Date.now() - started };
  } catch (e) {
    return { name, ok: false, note: e.name === "AbortError" ? "timed out" : "unreachable", ms: Date.now() - started };
  } finally { clearTimeout(t); }
}

const safeAudit = (action, detail) => { try { auditLog("caelia", "", action, detail); } catch { /* never block */ } };
const relay = (res, r) => res.status(r.ok ? 200 : (r.status || 502)).json(r.ok ? r.data : { ok: false, error: r.error, ...(r.data || {}) });

// GET /api/caelia/overview — services, database, tracker, engines, tutors
caeliaRouter.get("/caelia/overview", async (_req, res, next) => {
  try {
    const [brain, ...services] = await Promise.all([
      brainCall("/api/brain/overview"),
      ping("Brain", BRAIN_URL() ? BRAIN_URL() + "/api/health" : ""),
      ping("Avatar", AVATAR_URL() + "/health"),
      ping("Motherboard", MOTHERBOARD_URL() + "/health"),
    ]);
    services.unshift({ name: "Backend", ok: true, status: 200, ms: 0 });
    res.json({
      ok: true,
      services,
      brainConfigured: brainConfigured(),
      brain: brain.ok ? brain.data : { ok: false, error: brain.error },
      time: new Date().toISOString(),
    });
  } catch (e) { next(e); }
});

// Tutor queue
caeliaRouter.get("/caelia/tutor/proposals", async (req, res) => {
  const status = ["pending", "approved", "rejected"].includes(req.query.status) ? "?status=" + req.query.status : "";
  relay(res, await brainCall("/api/brain/tutor/proposals" + status));
});
caeliaRouter.post("/caelia/tutor/review", async (_req, res) => {
  safeAudit("tutor-review", {});
  relay(res, await brainCall("/api/brain/tutor/review", "POST", {}));
});
caeliaRouter.post("/caelia/tutor/proposals/:id/:action", async (req, res) => {
  const { id, action } = req.params;
  if (!/^[A-Za-z0-9_-]+$/.test(id) || !["approve", "reject"].includes(action)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" });
  safeAudit("tutor-" + action, { id });
  const body = action === "approve" && typeof req.body?.lesson === "string" ? { lesson: req.body.lesson.slice(0, 500) } : {};
  relay(res, await brainCall(`/api/brain/tutor/proposals/${id}/${action}`, "POST", body));
});

// Lessons in her core + Alicia's directives waiting for approval
caeliaRouter.get("/caelia/lessons", async (_req, res) => relay(res, await brainCall("/api/brain/lessons")));
caeliaRouter.post("/caelia/lessons/:id/approve", async (req, res) => {
  if (!/^[A-Za-z0-9_-]+$/.test(req.params.id)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" });
  safeAudit("lesson-approve", { id: req.params.id });
  relay(res, await brainCall(`/api/brain/lessons/${req.params.id}/approve`, "POST", {}));
});

// Her memory desk, for the card inside Hidden Admin. Same sign-in as everything else here; no second token.
const MEM_READ = { "": [], "/log": ["date", "format"], "/items": ["container", "status"], "/search": ["q", "container"] };
const memRead = (at) => async (req, res, next) => {
  try {
    const q = new URLSearchParams();
    for (const k of MEM_READ[at]) if (typeof req.query[k] === "string" && req.query[k]) q.set(k, req.query[k].slice(0, 300));
    relay(res, await brainCall("/api/brain/memory" + at + (q.size ? "?" + q : "")));
  } catch (e) { next(e); }
};
for (const at of Object.keys(MEM_READ)) caeliaRouter.get("/caelia/memory" + at, memRead(at));
caeliaRouter.post("/caelia/memory/notes", async (req, res, next) => {
  try {
    const text = req.body?.text;
    if (typeof text !== "string" || !text.trim()) return res.status(400).json({ ok: false, error: "TEXT_REQUIRED" });
    safeAudit("memory-note", { len: text.length });
    relay(res, await brainCall("/api/brain/memory/notes", "POST", { text }));
  } catch (e) { next(e); }
});
// Caelia works through her own memory. Start it, look, undo it, and settle the few things only Alicia can.
for (const at of ["/mind", "/kept"]) caeliaRouter.get("/caelia/memory" + at, async (_req, res, next) => { try { relay(res, await brainCall("/api/brain/memory" + at)); } catch (e) { next(e); } });
for (const at of ["/mind/start", "/mind/undo"]) caeliaRouter.post("/caelia/memory" + at, async (_req, res, next) => { try { safeAudit("memory" + at.replace(/\//g, "-"), {}); relay(res, await brainCall("/api/brain/memory" + at, "POST", {})); } catch (e) { next(e); } });
caeliaRouter.post("/caelia/memory/mind/settle", async (req, res, next) => {
  try {
    const { id, ids, what, words } = req.body || {}; const good = (i) => typeof i === "string" && /^[A-Za-z0-9_-]+$/.test(i);
    if (!["yes", "no", "say"].includes(what) || !(good(id) || (Array.isArray(ids) && ids.length && ids.length <= 300 && ids.every(good)))) return res.status(400).json({ ok: false, error: "BAD_REQUEST" });
    safeAudit("memory-settle", { what, n: Array.isArray(ids) ? ids.length : 1 });
    relay(res, await brainCall("/api/brain/memory/mind/settle", "POST", { id, ids: Array.isArray(ids) ? ids : undefined, what, words: typeof words === "string" ? words.slice(0, 1000) : undefined }));
  } catch (e) { next(e); }
});

// The Motherboard's lists, shared with Caelia, and what she can really reach.
caeliaRouter.get("/caelia/connections", async (_req, res, next) => { try { relay(res, await brainCall("/api/brain/connections")); } catch (e) { next(e); } });
caeliaRouter.get("/caelia/boards", async (_req, res, next) => { try { relay(res, await brainCall("/api/brain/boards")); } catch (e) { next(e); } });
caeliaRouter.post("/caelia/boards/:board", async (req, res, next) => {
  try {
    if (!["notes", "apps", "agents", "automations", "money", "safe"].includes(req.params.board)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" });
    const list = (v) => (Array.isArray(v) ? v.slice(0, 500) : []); safeAudit("board-" + req.params.board, {});
    relay(res, await brainCall("/api/brain/boards/" + req.params.board, "POST", { put: list(req.body?.put), remove: list(req.body?.remove) }));
  } catch (e) { next(e); }
});
caeliaRouter.post("/caelia/boards/safe/file", async (req, res, next) => {
  try {
    const { name, mime, contentBase64 } = req.body || {};
    if (typeof name !== "string" || !name.trim() || typeof contentBase64 !== "string" || !contentBase64) return res.status(400).json({ ok: false, error: "Choose a file first." });
    safeAudit("safe-file", { len: contentBase64.length });
    relay(res, await brainCall("/api/brain/boards/safe/file", "POST", { name: name.slice(0, 200), mime: typeof mime === "string" ? mime.slice(0, 100) : undefined, contentBase64 }));
  } catch (e) { next(e); }
});
caeliaRouter.post("/caelia/memory/items/:id/:action", async (req, res, next) => {
  try {
    const { id, action } = req.params;
    if (!/^[A-Za-z0-9_-]+$/.test(id) || !["approve", "reject", "file", "discard", "answer", "restore"].includes(action)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" });
    safeAudit("memory-" + action, { id });
    const body = {};
    for (const k of ["container", "type", "keep", "answer"]) if (typeof req.body?.[k] === "string") body[k] = req.body[k].slice(0, 1000);
    relay(res, await brainCall(`/api/brain/memory/items/${id}/${action}`, "POST", body));
  } catch (e) { next(e); }
});

// Her skill box: learned, still to learn, and new ones Alicia adds.
const SKILL_ID = /^[A-Za-z0-9_-]+$/;
caeliaRouter.get("/caelia/skills", async (_req, res, next) => { try { relay(res, await brainCall("/api/brain/skills")); } catch (e) { next(e); } });
caeliaRouter.get("/caelia/skills/:id", async (req, res, next) => {
  try {
    if (!SKILL_ID.test(req.params.id)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" });
    relay(res, await brainCall("/api/brain/skills/" + req.params.id));
  } catch (e) { next(e); }
});
caeliaRouter.post("/caelia/skills", async (req, res, next) => {
  try {
    const body = {};
    for (const k of ["id", "title", "use", "guide"]) if (typeof req.body?.[k] === "string") body[k] = req.body[k];
    safeAudit("skill-save", { id: body.id || "new" });
    relay(res, await brainCall("/api/brain/skills", "POST", body));
  } catch (e) { next(e); }
});
caeliaRouter.post("/caelia/skills/:id/:action", async (req, res, next) => {
  try {
    const { id, action } = req.params;
    if (!SKILL_ID.test(id) || !["learned", "learning", "remove"].includes(action)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" });
    safeAudit("skill-" + action, { id });
    relay(res, await brainCall(`/api/brain/skills/${id}/${action}`, "POST", typeof req.body?.note === "string" ? { note: req.body.note.slice(0, 500) } : {}));
  } catch (e) { next(e); }
});

caeliaRouter.post("/caelia/skills/study", async (req, res, next) => {
  try {
    const skills = Array.isArray(req.body?.skills) ? req.body.skills.filter((i) => typeof i === "string" && SKILL_ID.test(i)).slice(0, 8) : undefined;
    safeAudit("skills-study", {}); relay(res, await brainCall("/api/brain/skills/study", "POST", { skills }));
  } catch (e) { next(e); }
});

// The Orchestrator: her jobs, the delegation map, the Brain Module checklist, and the files she was given.
for (const at of ["/jobs", "/map", "/files"]) caeliaRouter.get("/caelia" + at, async (_req, res, next) => { try { relay(res, await brainCall("/api/brain" + at)); } catch (e) { next(e); } });
// The library door: find a book page, have her write lessons, and say yes or no to each one.
caeliaRouter.get("/caelia/library", async (_req, res, next) => { try { relay(res, await brainCall("/api/brain/library")); } catch (e) { next(e); } });
caeliaRouter.post("/caelia/library/:what", async (req, res, next) => { try { if (!["find", "study"].includes(req.params.what)) return res.status(404).json({ ok: false, error: "NOT_FOUND" }); const { about, page } = req.body || {}; relay(res, await brainCall(`/api/brain/library/${req.params.what}`, "POST", { about: String(about || "").slice(0, 200), page: String(page || "").slice(0, 250) })); } catch (e) { next(e); } });
caeliaRouter.post("/caelia/library/lessons/:id/:answer", async (req, res, next) => { try { const { id, answer } = req.params; if (!/^[A-Za-z0-9_-]+$/.test(id) || !["yes", "no"].includes(answer)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" }); safeAudit("library-lesson", { id, answer }); relay(res, await brainCall(`/api/brain/library/lessons/${id}/${answer}`, "POST", {})); } catch (e) { next(e); } });
// Her Facebook Page and LinkedIn drafts. A yes carries the seal of the exact words Alicia saw; the brain refuses anything else.
caeliaRouter.get("/caelia/social", async (_req, res, next) => { try { relay(res, await brainCall("/api/brain/social")); } catch (e) { next(e); } });
caeliaRouter.post("/caelia/social/write", async (req, res, next) => { try { const { where, kind, about } = req.body || {}; if (!["facebook", "linkedin"].includes(where)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" }); relay(res, await brainCall("/api/brain/social/write", "POST", { where, kind: kind === "video" ? "video" : "post", about: String(about || "").slice(0, 600) })); } catch (e) { next(e); } });
caeliaRouter.post("/caelia/social/:id/:answer", async (req, res, next) => { try { const { id, answer } = req.params; if (!/^[A-Za-z0-9_-]+$/.test(id) || !["yes", "no", "save", "done"].includes(answer)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" }); safeAudit("social-" + answer, { id }); relay(res, await brainCall(`/api/brain/social/${id}/${answer}`, "POST", { text: String(req.body?.text || "").slice(0, 6000), seal: String(req.body?.seal || "").slice(0, 40) })); } catch (e) { next(e); } });
// Are the apps on her list up? Checked on a tap, never on a timer.
caeliaRouter.post("/caelia/apps/check", async (_req, res, next) => { try { relay(res, await brainCall("/api/brain/apps/check", "POST", {})); } catch (e) { next(e); } });
// A file she made, for Alicia to open.
caeliaRouter.get("/caelia/made/:id", async (req, res, next) => { try { const { id } = req.params; if (!/^[A-Za-z0-9_-]+$/.test(id)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" }); relay(res, await brainCall(`/api/brain/made/${id}`)); } catch (e) { next(e); } });
caeliaRouter.post("/caelia/files/rest", async (_req, res, next) => { try { safeAudit("files-rest", {}); relay(res, await brainCall("/api/brain/files/rest", "POST", {})); } catch (e) { next(e); } });
caeliaRouter.post("/caelia/jobs", async (req, res, next) => {
  try {
    if (typeof req.body?.task !== "string" || !req.body.task.trim()) return res.status(400).json({ ok: false, error: "Say what needs doing." });
    safeAudit("job-start", {}); relay(res, await brainCall("/api/brain/jobs", "POST", { task: req.body.task.slice(0, 2000) }));
  } catch (e) { next(e); }
});
caeliaRouter.post("/caelia/jobs/:id/:what", async (req, res, next) => {
  try {
    const { id, what } = req.params; if (!/^[A-Za-z0-9_-]+$/.test(id) || !["yes", "no", "answer", "again", "skip", "stop", "good", "better"].includes(what)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" });
    safeAudit("job-" + what, { id }); relay(res, await brainCall(`/api/brain/jobs/${id}/${what}`, "POST", { words: typeof req.body?.words === "string" ? req.body.words.slice(0, 1000) : undefined }));
  } catch (e) { next(e); }
});
caeliaRouter.post("/caelia/agents/:id/:what", async (req, res, next) => {
  try {
    const { id, what } = req.params; if (!/^[a-z0-9-]+$/.test(id) || !["yes", "no"].includes(what)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" });
    safeAudit("agent-" + what, { id }); relay(res, await brainCall(`/api/brain/agents/${id}/${what}`, "POST", {}));
  } catch (e) { next(e); }
});

// Tasks Alicia and Caelia share. (The older /api/tasks list stays on this server and Caelia never sees it.)
caeliaRouter.get("/caelia/tasks", async (_req, res, next) => { try { relay(res, await brainCall("/api/brain/tasks")); } catch (e) { next(e); } });
caeliaRouter.post("/caelia/tasks", async (req, res, next) => {
  try {
    if (typeof req.body?.title !== "string" || !req.body.title.trim()) return res.status(400).json({ ok: false, error: "Say what needs doing." });
    safeAudit("task-add", {});
    relay(res, await brainCall("/api/brain/tasks", "POST", { title: req.body.title.slice(0, 300) }));
  } catch (e) { next(e); }
});
caeliaRouter.post("/caelia/tasks/:id/:action", async (req, res, next) => {
  try {
    const { id, action } = req.params;
    if (!SKILL_ID.test(id) || !["start", "check", "back", "remove"].includes(action)) return res.status(400).json({ ok: false, error: "BAD_REQUEST" });
    safeAudit("task-" + action, { id });
    relay(res, await brainCall(`/api/brain/tasks/${id}/${action}`, "POST", typeof req.body?.note === "string" ? { note: req.body.note.slice(0, 500) } : {}));
  } catch (e) { next(e); }
});

// POST /api/caelia/speak { text, style, next } — her spoken voice as an MP3 (base64), made by the brain.
caeliaRouter.post("/caelia/speak", async (req, res, next) => {
  try {
    const text = req.body?.text;
    if (typeof text !== "string" || !text.trim()) return res.status(400).json({ ok: false, error: "TEXT_REQUIRED" });
    if (text.length > 1000) return res.status(413).json({ ok: false, error: "TEXT_TOO_LONG" });
    safeAudit("speak", { len: text.length });
    const style = /^[a-z]{1,20}$/.test(req.body.style || "") ? req.body.style : undefined;
    relay(res, await brainCall("/api/brain/speak", "POST", { text, style, next: req.body.next === true }));
  } catch (e) { next(e); }
});
