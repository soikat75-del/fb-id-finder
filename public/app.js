"use strict";
const $ = id => document.getElementById(id);
let items = [], running = false, stopFlag = false;
const STATE_TEXT = { ok: "পাওয়া গেছে", bad: "পাওয়া যায়নি", run: "চলছে…", wait: "অপেক্ষায়", dup: "ডুপ্লিকেট" };

// ---------- লিংক দেখেই ID বের করা (ফলব্যাক)
const URL_RX = [
  [/profile\.php\?(?:[^#\s]*?&)?id=(\d{5,})/, "profile.php?id="],
  [/facebook\.com\/people\/[^\/\s?#]+\/(\d{5,})/, "/people/নাম/ID"],
  [/facebook\.com\/(\d{5,})(?:[\/?#]|$)/, "facebook.com/ID"],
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
  return found.map(u => u.replace(/[),.;]+$/, ""));
}
// একই লিংক চেনার জন্য: ট্র্যাকিং প্যারামিটার, শেষের স্ল্যাশ, # আর www/m বাদ
function normKey(u) {
  try {
    const x = new URL(u);
    ["mibextid", "fbclid", "rdid", "ref", "__tn__"].forEach(k => x.searchParams.delete(k));
    const host = x.hostname.toLowerCase().replace(/^(www|m|web|mbasic)\./, "");
    const q = [...x.searchParams.entries()].sort().map(e => e[0] + "=" + e[1]).join("&");
    return host + x.pathname.replace(/\/+$/, "") + (q ? "?" + q : "");
  } catch (e) { return u; }
}

// ---------- সার্ভার দিয়ে খোলা ও যাচাই
async function resolveLink(url) {
  const direct = fromUrl(url);
  try {
    const res = await fetch("/api?url=" + encodeURIComponent(url));
    const j = await res.json();
    if (j.id) return { id: j.id, method: j.method, unavailable: !!j.unavailable };
    return { id: null, error: j.error || "ID পাওয়া যায়নি", unavailable: !!j.unavailable };
  } catch (e) {
    if (direct) return { id: direct.id, method: direct.method + " (লিংকেই ছিল)", error: "অনুপলব্ধ কিনা যাচাই করা যায়নি (সার্ভার সাড়া দেয়নি)" };
    return { id: null, error: "সার্ভারে পৌঁছানো যায়নি। সাইটটা Cloudflare-এ চালু আছে কিনা দেখুন।" };
  }
}

// ---------- UI
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// প্রতিটা সারির ফাইনাল ID, "মেইন" সারি (প্রথম যেখানে এই ID এসেছে) আর অনুপলব্ধ কিনা ঠিক করা
function analyze() {
  const firstId = {}, goneId = {};
  items.forEach((it, i) => {
    const o = it.state === "dup" ? (items[it.linkOf] || {}) : it;
    it.eid = o.id || null;
    it.rawGone = !!o.unavailable;
    if (it.eid) {
      if (firstId[it.eid] === undefined) firstId[it.eid] = i;
      if (it.rawGone) goneId[it.eid] = true;
    }
  });
  items.forEach((it, i) => {
    it.egone = it.eid ? !!goneId[it.eid] : it.rawGone;
    it.main = null;
    if (it.eid && firstId[it.eid] !== i) it.main = firstId[it.eid] + 1;
    else if (it.state === "dup") it.main = it.linkOf + 1;
  });
}

function render() {
  analyze();
  const list = $("list");
  list.textContent = "";
  if (!items.length) list.appendChild(el("span", "stat", "লিংক পেস্ট করে শুরু করুন।"));
  items.forEach((it, i) => {
    const box = el("div", "item");
    box.appendChild(el("span", "num", i + 1));
    const l = el("span", "link", it.url); l.title = it.url; box.appendChild(l);
    if (it.eid) {
      const d = el("span", "id", it.eid);
      if (it.method) d.title = it.method;
      const b = el("button", "copy", "কপি");
      b.title = it.main ? "কপি করলে DUPLICATE লেখা কপি হবে" : "ID কপি";
      b.addEventListener("click", () => copy(it.main ? "DUPLICATE" : it.eid, b));
      d.appendChild(b); box.appendChild(d);
    }
    if (it.main) box.appendChild(el("span", "pill wait", "ডুপ্লিকেট #" + it.main));
    else if (it.state === "ok") { if (!it.egone) box.appendChild(el("span", "pill ok", STATE_TEXT.ok)); }
    else if (it.state === "bad") { if (!(it.egone && !it.eid)) box.appendChild(el("span", "pill bad", STATE_TEXT.bad)); }
    else box.appendChild(el("span", "pill wait", STATE_TEXT[it.state] || ""));
    if (it.egone) {
      const g = el("span", "pill bad", "সাসপেন্ড");
      g.title = "This content isn't available right now। ডিলিট বা ব্লকের ক্ষেত্রেও এই বার্তা আসতে পারে।";
      box.appendChild(g);
    }
    const msg = (it.egone && !it.eid) ? "" : (it.error || "");
    if (msg) {
      const n = el("div", "note", msg); n.title = msg;
      n.addEventListener("click", () => n.classList.toggle("open"));
      box.appendChild(n);
    }
    list.appendChild(box);
  });

  const done = items.filter(x => x.state === "ok" || x.state === "bad" || x.state === "dup").length;
  const ok = items.filter(x => x.eid).length;
  const failed = items.filter(x => x.state === "bad").length;
  const dups = items.filter(x => x.main).length;
  $("bar").style.width = (items.length ? done / items.length * 100 : 0) + "%";
  $("stat").textContent = items.length
    ? done + "/" + items.length + " শেষ, " + ok + "টি ID" + (dups ? ", " + dups + "টি ডুপ্লিকেট" : "") : "";
  $("copyAll").disabled = !done; $("csv").disabled = !done; $("retry").disabled = running || !failed;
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
  list.forEach(it => {
    if (it.state === "dup") return;
    it.state = "wait"; it.id = null; it.error = ""; it.method = ""; it.unavailable = false;
  });
  render();
  const work = list.filter(it => it.state !== "dup");
  for (let i = 0; i < work.length; i++) {
    if (stopFlag) break;
    const it = work[i];
    it.state = "run"; render();
    let r;
    try { r = await resolveLink(it.url); } catch (e) { r = { id: null, error: "ত্রুটি: " + (e && e.message) }; }
    it.id = r.id; it.method = r.method || ""; it.error = r.error || ""; it.unavailable = !!r.unavailable;
    it.state = r.id ? "ok" : "bad"; render();
    if (!stopFlag && i < work.length - 1) await sleep(+$("delay").value);
  }
  work.forEach(it => { if (it.state === "wait" || it.state === "run") { it.state = "bad"; it.error = "থামানো হয়েছে"; } });
  running = false; $("start").disabled = false; $("stop").disabled = true; render();
}

$("start").addEventListener("click", () => {
  const links = extractLinks($("input").value);
  if (!links.length) { $("stat").textContent = "কোনো লিংক পাওয়া যায়নি।"; return; }
  const seen = {};
  items = links.map((url, i) => {
    const k = normKey(url);
    if (seen[k] !== undefined) return { url, state: "dup", linkOf: seen[k] };
    seen[k] = i;
    return { url, state: "wait" };
  });
  processItems(items);
});
$("retry").addEventListener("click", () => processItems(items.filter(x => x.state === "bad")));
$("stop").addEventListener("click", () => { stopFlag = true; });
$("clear").addEventListener("click", () => { if (running) return; items = []; $("input").value = ""; render(); });
$("copyAll").addEventListener("click", e => {
  analyze();
  copy(items.map(x => x.main ? "DUPLICATE" : (x.eid || "পাওয়া যায়নি")).join("\n"), e.target);
});
$("csv").addEventListener("click", () => {
  analyze();
  const q = s => '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"';
  const rows = items.map((x, i) => {
    const status = x.main ? "duplicate"
      : x.eid ? (x.egone ? "found_but_unavailable" : "found")
      : (x.egone ? "unavailable" : "not_found");
    const note = (x.main ? "duplicate of #" + x.main + "; " : "") + (x.egone ? "unavailable; " : "") + (x.error || "");
    return [i + 1, q(x.url), q(x.main ? "DUPLICATE" : x.eid), q(status), q(note)].join(",");
  });
  const blob = new Blob(["\ufeff" + ["no,link,user_id,status,note"].concat(rows).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "facebook_ids.csv"; a.click();
});
render();
