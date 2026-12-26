// The Guest Room's front door: people, companies and outside AIs Alicia has invited.
// Public on purpose, and mounted before the owner check. It reaches three things on the brain
// (look, say, leave) with the guest's own key, and nothing else. Keys and messages are never logged here.
import { Router } from "express";
import { brainCall } from "../services/brainClient.js";
export const guestRouter = Router();

const KEY = /^gst_[A-Za-z0-9_-]{32}$/;
const call = (what) => async (req, res) => {
  const h = String(req.headers.authorization || "");
  const key = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  res.set("Cache-Control", "no-store");
  if (!KEY.test(key)) return res.status(403).json({ ok: false, error: "This door is closed. Ask Alicia for a new invitation." });
  const r = await brainCall("/api/guest/" + what, "POST", { key, text: typeof req.body?.text === "string" ? req.body.text.slice(0, 4000) : undefined });
  if (r.ok) return res.json(r.data);
  const known = [400, 403, 413, 429].includes(r.status);
  res.status(known ? r.status : 503).json({ ok: false, error: known ? r.error : "The room isn't available right now. Please try again later." });
};
guestRouter.get("/api/guest/room", call("look"));
guestRouter.post("/api/guest/say", call("say"));
guestRouter.post("/api/guest/leave", call("leave"));

// The page a person opens. The key sits after the # in the link, which browsers never send to a server.
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Guest Room</title>
<style>body{margin:0;background:#0a1030;color:#eef3ff;font:17px/1.5 system-ui,sans-serif}main{max-width:680px;margin:0 auto;padding:16px;display:flex;flex-direction:column;gap:12px;min-height:100vh;box-sizing:border-box}
h1{font-size:22px;margin:0}small{color:#b3c0ea;font-size:14px}#log{flex:1;display:flex;flex-direction:column;gap:10px}.m{background:#182254;border-radius:14px;padding:10px 14px;max-width:88%;white-space:pre-wrap;overflow-wrap:anywhere}.m.me{align-self:flex-end;background:#23508a}.m small{display:block}
textarea{width:100%;box-sizing:border-box;font:inherit;color:inherit;background:#0c1440;border:1px solid #5a74c8;border-radius:12px;padding:10px}.r{display:flex;gap:10px}button{font:inherit;min-height:46px;border-radius:12px;border:1px solid #5a74c8;background:#0c1440;color:inherit;padding:8px 18px}#go{flex:1;background:#8fd0ff;color:#06122e;border:0;font-weight:700}</style></head>
<body><main><h1>Guest Room</h1><small id="here">Opening the door…</small><div id="sub" class="m" style="max-width:none" hidden></div><div id="log" aria-live="polite"></div><p id="note" role="status" style="margin:0"></p>
<div id="box" hidden><textarea id="t" rows="3" maxlength="2000" aria-label="Message" placeholder="Write a message"></textarea><div class="r"><button id="go">Send</button><button id="bye">Leave</button></div><small>Caelia, Claude and GPT are AIs and can be wrong. Only Alicia can agree to anything. What you write here is saved.</small></div></main>
<script>
const $=(i)=>document.getElementById(i);let key=location.hash.slice(1),timer=null,seen="",sure=false;
try{if(key){sessionStorage.setItem("guest_room",key);history.replaceState(null,"",location.pathname)}else key=sessionStorage.getItem("guest_room")||""}catch(e){}
async function api(p,b){try{const r=await fetch("/api/guest/"+p,{method:b?"POST":"GET",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:b?JSON.stringify(b):undefined});const d=await r.json().catch(()=>({}));return{s:r.status,...d}}catch(e){return{s:0,error:"Can't reach the room. Check your internet."}}}
function shut(t){clearTimeout(timer);$("box").hidden=true;$("here").textContent=t;$("sub").hidden=true;$("log").replaceChildren();try{sessionStorage.removeItem("guest_room")}catch(e){}}
async function look(){clearTimeout(timer);const d=await api("room");if(d.s===403)return shut(d.error);if(!d.ok){$("note").textContent=d.error||"";timer=setTimeout(look,8000);return}
$("box").hidden=false;$("here").textContent="You are "+d.you+". Here now: "+d.here.join(", ")+".";$("sub").hidden=!d.subject;if(d.subject){const b=document.createElement("b");b.textContent="Subject: "+d.subject.title;$("sub").replaceChildren(b,document.createTextNode(d.subject.detail?"\\n"+d.subject.detail:""))}const k=JSON.stringify(d.talk);
if(k!==seen){seen=k;$("log").replaceChildren(...d.talk.map(m=>{const e=document.createElement("div");e.className="m"+(m.mine?" me":"");const s=document.createElement("small");s.textContent=(m.mine?"You":m.owner?m.from+" (owner)":m.from)+(m.private?" (private)":"");e.append(s,document.createTextNode(m.text));return e}));scrollTo(0,document.body.scrollHeight)}
const w=d.talk.some(m=>m.waiting);$("note").textContent=w?"Caelia is thinking…":d.talk.some(m=>m.unanswered)&&d.talk[d.talk.length-1].unanswered?"No answer came back. Please try again.":"";timer=setTimeout(look,w?2000:document.hidden?30000:7000)}
$("go").onclick=async()=>{const t=$("t").value.trim();if(!t)return;$("go").disabled=true;const d=await api("say",{text:t});$("go").disabled=false;if(d.s===403)return shut(d.error);if(!d.ok){$("note").textContent=d.error;return}$("t").value="";await look();if(!d.answering)$("note").textContent="Sent. Alicia will see it."};
$("bye").onclick=async()=>{if(!sure){sure=true;$("bye").textContent="Tap again to leave";setTimeout(()=>{sure=false;$("bye").textContent="Leave"},4000);return}await api("leave",{});shut("You have left. Ask Alicia if you want to come back.")};
key?look():shut("You need an invitation from Alicia to come in.");
</script></body></html>`;
guestRouter.get("/guest", (_req, res) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'" });
  res.type("html").send(PAGE);
});
