// Classroom, Strategy Room and Guest Room, for the Motherboard.
// Mounted under /api after the owner check: only Alicia, signed in, gets here.
// The backend holds the brain's key; the browser never sees it.
import { Router } from "express";
import { brainCall } from "../services/brainClient.js";
export const roomsRouter = Router();

const ROOMS = ["classroom", "strategy", "guest"];
const DO = ["say", "retry", "door", "away", "cards", "invite", "uninvite", "introduce", "subject", "through"];
const CARD = ["work", "move", "yes", "no", "notyet", "keep", "shrink", "delete"];
const relay = (res, r) => res.status(r.ok ? 200 : (r.status || 502)).json(r.ok ? r.data : { ok: false, ...(r.data || {}), error: r.error });
const go = (allowed, path) => async (req, res, next) => {
  const p = req.params;
  if (!ROOMS.includes(p.room) || !allowed(p)) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
  try { relay(res, await brainCall("/api/brain/rooms/" + p.room + path(p), req.method, req.method === "GET" ? undefined : req.body || {})); } catch (e) { next(e); }
};
// The names of her private rooms. The public page does not know them until she is signed in.
roomsRouter.get("/rooms", async (req, res, next) => { try { relay(res, await brainCall("/api/brain/rooms", "GET")); } catch (e) { next(e); } });
roomsRouter.get("/rooms/:room", go(() => true, () => ""));
roomsRouter.get("/rooms/:room/workbook", go(() => true, () => "/workbook"));
roomsRouter.post("/rooms/:room/:what", go((p) => DO.includes(p.what), (p) => "/" + p.what));
roomsRouter.post("/rooms/:room/cards/:id/:action", go((p) => /^[A-Za-z0-9_-]+$/.test(p.id) && CARD.includes(p.action), (p) => "/cards/" + p.id + "/" + p.action));
