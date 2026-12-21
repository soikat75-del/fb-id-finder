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
function render() {
  const list = $("list");
  list.textContent = "";
  if (!items.length) {
    const s = document.createElement("span"); s.className = "stat";
    s.textContent = "লিংক পেস্ট করে শুরু করুন।"; list.appendChild(s);
  }
  const idFirst = {};
  items.forEach((it, i) => {
    it.idDup = 0;
    if (it.id) { if (idFirst[it.id] === undefined) idFirst[it.id] = i; else it.idDup = idFirst[it.id] + 1; }
  });

  items.forEach((it, i) => {
    const box = document.createElement("div"); box.className = "item";
    const top = document.createElement("div"); top.className = "top";
    const n = document.createElement("span"); n.className = "num"; n.textContent = i + 1;
    const l = document.createElement("span"); l.className = "link"; l.textContent = it.url;
    const pill = document.createElement("span");
    pill.className = "pill " + (it.state === "ok" ? "ok" : it.state === "bad" ? "bad" : "wait");
    pill.textContent = (it.state === "bad" && it.unavailable && !it.id) ? "অনুপলব্ধ" : (STATE_TEXT[it.state] || "");
    top.append(n, l, pill);
    if (it.unavailable && it.id) {
      const p2 = document.createElement("span"); p2.className = "pill bad"; p2.textContent = "অনুপলব্ধ"; top.appendChild(p2);
    }
    box.appendChild(top);
    if (it.id) {
      const d = document.createElement("div"); d.className = "id"; d.textContent = it.id;
      const b = document.createElement("button"); b.className = "copy"; b.textContent = "কপি";
      b.addEventListener("click", () => copy(it.id, b));
      d.appendChild(b); box.appendChild(d);
    }
    const note = (t, cls) => { const m = document.createElement("div"); m.className = "note" + (cls ? " " + cls : ""); m.textContent = t; box.appendChild(m); };
    if (it.state === "dup") note("ডুপ্লিকেট: #" + it.dupOf + "-এর সাথে একই লিংক। আলাদা করে চালানো হয়নি।", "warnnote");
    if (it.idDup) note("ডুপ্লিকেট: এই ID #" + it.idDup + "-এর সাথেও মিলেছে (লিংক আলাদা, ব্যক্তি একই)।", "warnnote");
    if (it.unavailable) note("পেজ খুলেছে কিন্তু কনটেন্ট অনুপলব্ধ (This content isn't available right now)। আইডি সম্ভবত সাসপেন্ড, তবে ডিলিট বা ব্লকও হতে পারে।", "warnnote");
    if (it.method) note(it.method);
    if (it.error) note(it.error);
    list.appendChild(box);
  });

  const done = items.filter(x => x.state === "ok" || x.state === "bad" || x.state === "dup").length;
  const ok = items.filter(x => x.id).length;
  const failed = items.filter(x => x.state === "bad").length;
  const dups = items.filter(x => x.state === "dup" || x.idDup).length;
  $("bar").style.width = (items.length ? done / items.length * 100 : 0) + "%";
  $("stat").textContent = items.length
    ? done + "/" + items.length + " শেষ, " + ok + "টি ID পাওয়া গেছে" + (dups ? ", " + dups + "টি ডুপ্লিকেট" : "") : "";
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
    if (seen[k] !== undefined) return { url, state: "dup", dupOf: seen[k] + 1 };
    seen[k] = i;
    return { url, state: "wait" };
  });
  processItems(items);
});
$("retry").addEventListener("click", () => processItems(items.filter(x => x.state === "bad")));
$("stop").addEventListener("click", () => { stopFlag = true; });
$("clear").addEventListener("click", () => { if (running) return; items = []; $("input").value = ""; render(); });
$("copyAll").addEventListener("click", e => {
  const ids = [...new Set(items.filter(x => x.id).map(x => x.id))];
  copy(ids.join("\n"), e.target);
});
$("csv").addEventListener("click", () => {
  const q = s => '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"';
  const rows = items.map((x, i) => {
    const src = x.state === "dup" ? items[x.dupOf - 1] : x;
    const id = src && src.id;
    const status = x.state === "dup" ? "duplicate"
      : x.id ? (x.unavailable ? "found_but_unavailable" : "found")
      : (x.unavailable ? "unavailable" : "not_found");
    const note = x.state === "dup" ? "duplicate of #" + x.dupOf : (x.idDup ? "same id as #" + x.idDup + "; " : "") + (x.error || x.method || "");
    return [i + 1, q(x.url), q(id), q(status), q(note)].join(",");
  });
  const blob = new Blob(["\ufeff" + ["no,link,user_id,status,note"].concat(rows).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "facebook_ids.csv"; a.click();
});
render();
