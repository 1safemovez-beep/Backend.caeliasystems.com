import { Router } from "express";
import { auditLog } from "../middleware/audit.js";
import { brainThink, replyText, reasoningMode } from "../services/brainClient.js";
import { caeliaRouter } from "./caelia.js";
export const chatRouter = Router();
// Caelia overview + tutor queue (same /api mount, so owner sign-in is required).
chatRouter.use(caeliaRouter);

// POST /api/chat { message } -> { reply, actions, brainConnected, note }
// Used by the Motherboard dashboard and the Caelia avatar.
// Forwards to the Caelia Brain service (/api/brain/think). Never fakes her words:
// if the brain returns no text, reply is null and `note` says why.
chatRouter.post("/chat", async (req, res, next) => {
  try {
    const { message, source } = req.body || {};
    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ ok: false, error: "EMPTY_MESSAGE" });
    }
    if (message.length > 4000) return res.status(413).json({ ok: false, error: "MESSAGE_TOO_LONG" });
    auditLog("chat", "", "message", { len: message.length, source: String(source || "motherboard").slice(0, 32) });

    const r = await brainThink(message.trim(), String(source || "motherboard").slice(0, 32));
    if (!r.ok) {
      return res.json({
        ok: true,
        reply: null,
        brainConnected: false,
        error: r.error,
        note: r.error === "BRAIN_URL_NOT_SET" || r.error === "BRAIN_TOKEN_NOT_SET"
          ? "Caelia's brain is not connected yet: set CAELIA_BRAIN_URL and CAELIA_BRAIN_TOKEN on the backend service."
          : r.status === 401
            ? "Caelia's brain refused the backend's key: CAELIA_BRAIN_TOKEN on the backend must match OWNER_TOKEN on the brain service."
            : `Couldn't reach Caelia's brain (${r.error}). Your message was logged.`,
      });
    }
    const result = r.data?.result ?? null;
    const reply = replyText(result);
    const mode = reasoningMode(result);
    res.json({
      ok: true,
      brainConnected: true,
      reply,
      actions: Array.isArray(result?.actions) ? result.actions : [],
      reasoning: mode,
      // What she looked up and the web pages she used (for showing sources).
      research: Array.isArray(result?.research) ? result.research : [],
      sources: Array.isArray(result?.sources) ? result.sources : [],
      note: reply
        ? undefined
        : result?.held
          ? "Caelia held that message for safety, so she didn't answer. Try saying it another way."
          : result?.modelError
            ? `Caelia got your message, but her answer failed (${String(result.modelError).slice(0, 60)}). Please try again.`
            : "Caelia got your message but couldn't answer it. Please try again.",
    });
  } catch (e) { next(e); }
});
