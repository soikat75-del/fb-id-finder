"use strict";
const $ = id => document.getElementById(id);
let items = [], running = false, stopFlag = false;
const STATE_TEXT = { ok: "পাওয়া গেছে", bad: "পাওয়া যায়নি", run: "চলছে…", wait: "অপেক্ষায়" };

// ---------- ID বের করা (লিংক দেখেই)
const URL_RX = [
  [/profile\.php\?(?:[^#\s]*?&)?id=(\d{5,})/, "profile.php?id="],
  [/facebook\.com\/people\/[^\/\s?#]+\/(\d{5,})/, "/people/নাম/ID"],
  [/fb:\/\/(?:profile|page)\/(\d{5,})/, "fb://profile"]
];
function safeDecode(s) {
  let out = s;
  for (let i = 0; i < 2; i++) { try { out = decodeURIComponent(out); } catch (e) { break; } }
  return out;
}
function fromUrl(u) {
  const d = safeDecode(String(u || "").replace(/&amp;/g, "&"));
  for (const [rx, label] of URL_RX) { const m = rx.exec(d); if (m) return { id: m[1], method: label }; }
  return null;
}
function extractLinks(text) {
  const found = String(text).match(/https?:\/\/[^\s"'<>]+/g) || [];
  return [...new Set(found.map(u => u.replace(/[),.;]+$/, "")))];
}

// ---------- রিজলভার (Cloudflare Worker) দিয়ে
async function viaResolver(url) {
  const custom = $("resolver").value.trim().replace(/\/+$/, "");
  const endpoint = (custom ? custom + "/" : "/api") + "?url=" + encodeURIComponent(url);
  try {
    const res = await fetch(endpoint);
    let j;
    try { j = await res.json(); } catch (e) { j = null; }
    if (!j) return { id: null, error: "এই লিংকে ID নেই, আর এই হোস্টিংয়ে রিজলভার চালু নেই। Cloudflare Pages-এ সাইট চালালে কাজ করবে (README দেখুন)।" };
    return j.id ? { id: j.id, method: j.method } : { id: null, error: j.error || "ID পাওয়া যায়নি" };
  } catch (e) {
    return { id: null, error: "রিজলভারে পৌঁছানো যায়নি: " + (e && e.message) };
  }
}
async function resolveLink(url) {
  const d = fromUrl(url);
  if (d) return { id: d.id, method: d.method + " (লিংকেই ছিল)" };
  return viaResolver(url);
}

// ---------- UI
function render() {
  const list = $("list");
  list.textContent = "";
  if (!items.length) {
    const s = document.createElement("span"); s.className = "stat";
    s.textContent = "লিংক পেস্ট করে শুরু করুন।"; list.appendChild(s);
  }
  items.forEach((it, i) => {
    const box = document.createElement("div"); box.className = "item";
    const top = document.createElement("div"); top.className = "top";
    const n = document.createElement("span"); n.className = "num"; n.textContent = i + 1;
    const l = document.createElement("span"); l.className = "link"; l.textContent = it.url;
    const pill = document.createElement("span");
    pill.className = "pill " + (it.state === "ok" ? "ok" : it.state === "bad" ? "bad" : "wait");
    pill.textContent = STATE_TEXT[it.state] || "";
    top.append(n, l, pill); box.appendChild(top);
    if (it.id) {
      const d = document.createElement("div"); d.className = "id"; d.textContent = it.id;
      const b = document.createElement("button"); b.className = "copy"; b.textContent = "কপি";
      b.addEventListener("click", () => copy(it.id, b));
      d.appendChild(b); box.appendChild(d);
    }
    [it.method, it.error].forEach(t => {
      if (t) { const m = document.createElement("div"); m.className = "note"; m.textContent = t; box.appendChild(m); }
    });
    list.appendChild(box);
  });
  const done = items.filter(x => x.state === "ok" || x.state === "bad").length;
  const ok = items.filter(x => x.id).length;
  const failed = items.filter(x => x.state === "bad").length;
  $("bar").style.width = (items.length ? done / items.length * 100 : 0) + "%";
  $("stat").textContent = items.length ? done + "/" + items.length + " শেষ, " + ok + "টি ID পাওয়া গেছে" : "";
  $("copyAll").disabled = !ok; $("csv").disabled = !done; $("retry").disabled = running || !failed;
}

async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); }
  catch (e) {
    const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta);
    ta.select(); try { document.execCommand("copy"); } catch (e2) {} ta.remove();
  }
  if (btn) { const old = btn.textContent; btn.textContent = "কপি হয়েছে"; setTimeout(() => { btn.textContent = old; }, 1200); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function processItems(list) {
  running = true; stopFlag = false;
  $("start").disabled = true; $("stop").disabled = false;
  list.forEach(it => { it.state = "wait"; it.id = null; it.error = ""; it.method = ""; });
  render();
  for (let i = 0; i < list.length; i++) {
    if (stopFlag) break;
    const it = list[i];
    it.state = "run"; render();
    let r;
    try { r = await resolveLink(it.url); } catch (e) { r = { id: null, error: "ত্রুটি: " + (e && e.message) }; }
    it.id = r.id; it.method = r.method || ""; it.error = r.error || "";
    it.state = r.id ? "ok" : "bad"; render();
    // শুধু রিজলভার ব্যবহার হলে বিরতি দরকার
    if (!stopFlag && i < list.length - 1 && !fromUrl(it.url)) await sleep(+$("delay").value);
  }
  list.forEach(it => { if (it.state === "wait" || it.state === "run") { it.state = "bad"; it.error = "থামানো হয়েছে"; } });
  running = false; $("start").disabled = false; $("stop").disabled = true; render();
}

$("resolver").value = localStorage.getItem("fbid_resolver") || "";
$("resolver").addEventListener("change", () => localStorage.setItem("fbid_resolver", $("resolver").value.trim()));
$("start").addEventListener("click", () => {
  const links = extractLinks($("input").value);
  if (!links.length) { $("stat").textContent = "কোনো লিংক পাওয়া যায়নি।"; return; }
  items = links.map(url => ({ url, state: "wait" }));
  processItems(items);
});
$("retry").addEventListener("click", () => processItems(items.filter(x => x.state === "bad")));
$("stop").addEventListener("click", () => { stopFlag = true; });
$("clear").addEventListener("click", () => { if (running) return; items = []; $("input").value = ""; render(); });
$("copyAll").addEventListener("click", e => copy(items.filter(x => x.id).map(x => x.id).join("\n"), e.target));
$("csv").addEventListener("click", () => {
  const q = s => '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"';
  const lines = ["link,user_id,status,note"].concat(items.map(x =>
    [q(x.url), q(x.id), q(x.id ? "found" : "not_found"), q(x.error || x.method)].join(",")));
  const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "facebook_ids.csv"; a.click();
});
render();
