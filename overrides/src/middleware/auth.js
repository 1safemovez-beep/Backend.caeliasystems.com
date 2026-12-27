// Owner-only auth. Accepts either:
//   - the long OWNER_TOKEN (servers and tools), or
//   - a device pass from signing in with OWNER_PASSWORD (Motherboard, avatar).
// All /api/* routes require: Authorization: Bearer <token or pass>
import { timingSafeEqual } from "node:crypto";
import { config } from "../config.js";
import { verifySession } from "../services/session.js";

function tokenMatches(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Caelia's own limited pass (CAELIA_TOOL_TOKEN). It is NOT the owner token. It can read the
// Motherboard, add tasks and notes, mark a task done, and start or check an evaluation.
// It can never delete, upload, run automations, change settings, chat as Alicia or read secrets.
const CAELIA_ALLOWED = [
  ["GET", /^\/(tasks|notes|files|automations|agents|agents\/delegations|engines|engines\/readiness|engines\/evaluations|engines\/evaluations\/[A-Za-z0-9_-]+|memory\/facts|memory\/counts|analytics\/overview|analytics\/satellites|analytics\/caelia)$/],
  ["POST", /^\/(tasks|notes|engines\/evaluate)$/],
  ["PATCH", /^\/tasks\/[0-9]+$/],
];
export function caeliaMayDo(method, path) {
  const p = String(path || "").replace(/\/+$/, "") || "/";
  return CAELIA_ALLOWED.some(([m, re]) => m === method && re.test(p));
}
function caeliaToken() {
  const t = String(process.env.CAELIA_TOOL_TOKEN || "").trim();
  return t.length >= 24 ? t : "";
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (tokenMatches(token, config.ownerToken)) {
    req.actor = "alicia";
    return next();
  }
  if (tokenMatches(token, caeliaToken())) {
    if (!caeliaMayDo(req.method, req.path)) {
      return res.status(403).json({ ok: false, error: "CAELIA_PASS_CANNOT_DO_THIS", note: "Caelia's tool pass cannot do that. Ask Alicia." });
    }
    req.actor = "caelia";
    req.authVia = "caelia-tool-pass";
    return next();
  }
  const session = verifySession(token);
  if (session) {
    req.actor = "alicia";
    req.session = session;
    return next();
  }
  return res.status(401).json({ ok: false, error: "UNAUTHORIZED" });
}
