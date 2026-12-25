// Visitor chat — public, no sign-in. Whoever comes in here is a visitor, even with a pass or a name.
// Mounted before the owner check. It can only reach the brain's two visitor routes, never /api/brain/*.
// Nothing a visitor types is logged here.
import { Router } from "express";
import { brainCall } from "../services/brainClient.js";
import { clientIp } from "../services/session.js";
export const visitorRouter = Router();

const id = (v) => (typeof v === "string" && /^v_[A-Za-z0-9_-]{32}$/.test(v) ? v : undefined);
const send = (res, r) => {
  const d = r.data || {};
  if (r.ok) return res.json({ ok: true, reply: d.reply, guest: id(d.guest), remembers: d.remembers === true });
  const status = [400, 413, 429].includes(r.status) ? r.status : 503;
  // Never pass on why the brain could not be reached: that is private.
  res.status(status).json({ ok: false, error: status === 503 ? "NOT_AVAILABLE" : String(d.error || "REFUSED"), guest: id(d.guest),
    note: typeof d.note === "string" ? d.note : "Caelia can't talk right now. Please try again in a little while." });
};

visitorRouter.post("/visitor/chat", async (req, res) => {
  const { message, guest, keep } = req.body || {};
  if (typeof message !== "string" || !message.trim()) return res.status(400).json({ ok: false, error: "EMPTY_MESSAGE" });
  if (message.length > 1000) return res.status(413).json({ ok: false, error: "MESSAGE_TOO_LONG", note: "That is a little long for me. Please keep it under 1000 characters." });
  send(res, await brainCall("/api/visitor/chat", "POST", { message, guest: id(guest), keep: keep !== false, ip: clientIp(req) }));
});
visitorRouter.post("/visitor/forget", async (req, res) => {
  const guest = id(req.body?.guest);
  if (!guest) return res.status(400).json({ ok: false, error: "BAD_REQUEST" });
  send(res, await brainCall("/api/visitor/forget", "POST", { guest }));
});
