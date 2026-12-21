const ALLOWED_HOSTS = /(^|\.)(facebook\.com|fb\.com|fb\.me|fb\.watch)$/i;
const URL_RX = [
  /profile\.php\?(?:[^#\s]*?&)?id=(\d{5,})/,
  /facebook\.com\/people\/[^\/\s?#]+\/(\d{5,})/,
  /facebook\.com\/(\d{5,})(?:[\/?#]|$)/,
  /fb:\/\/(?:profile|page|group)\/(\d{5,})/
];
const HTML_RX = [
  /"userID":"(\d{5,})"/, /"entity_id":"(\d{5,})"/, /"profile_id":"(\d{5,})"/,
  /"pageID":"(\d{5,})"/, /"page_id":"(\d{5,})"/, /fb:\/\/(?:profile|page|group)\/(\d{5,})/,
  /"owner":\{"__typename":"User","id":"(\d{5,})"/, /"actorID":"(\d{5,})"/
];
// "এই কনটেন্ট এখন নেই" ধরনের পেজ চেনার বাক্য
const GONE_RX = /This content isn(?:'|’|&#039;|&#x27;)t available right now|This (?:page|content) isn(?:'|’|&#039;|&#x27;)t available|Content Not Found|The link you followed may be broken/i;
const AGENTS = [
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
];
const cors = { "access-control-allow-origin": "*", "content-type": "application/json; charset=utf-8" };
const out = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: cors });

function fromUrl(u) {
  let d = String(u || "").replace(/&amp;/g, "&");
  try { d = decodeURIComponent(decodeURIComponent(d)); } catch (e) {}
  for (const rx of URL_RX) { const m = rx.exec(d); if (m) return m[1]; }
  return null;
}
function allowed(u) {
  try { const x = new URL(u); return x.protocol === "https:" && ALLOWED_HOSTS.test(x.hostname); } catch (e) { return false; }
}

async function attempt(target, ua) {
  let url = target, status = 0, html = "", id = null, method = "";
  for (let hop = 0; hop < 8; hop++) {
    if (!id) { const i = fromUrl(url); if (i) { id = i; method = hop ? "redirect থেকে" : "লিংকেই ছিল"; } }
    let res;
    try {
      res = await fetch(url, {
        redirect: "manual",
        headers: { "user-agent": ua, "accept": "text/html,application/xhtml+xml", "accept-language": "en-US,en;q=0.9" }
      });
    } catch (e) { if (id) break; throw e; }
    status = res.status;
    const loc = res.headers.get("location");
    if (status >= 300 && status < 400 && loc) {
      url = new URL(loc, url).toString();
      if (!allowed(url)) break;
      continue;
    }
    html = await res.text();
    break;
  }
  if (!id) { const i = fromUrl(url); if (i) { id = i; method = "শেষ ঠিকানা থেকে"; } }
  if (!id) {
    for (const rx of [/rel="canonical" href="([^"]+)"/, /property="og:url" content="([^"]+)"/,
                      /property="al:android:url" content="([^"]+)"/, /property="al:ios:url" content="([^"]+)"/]) {
      const m = rx.exec(html); const i = m && fromUrl(m[1]);
      if (i) { id = i; method = "পেজের meta থেকে"; break; }
    }
  }
  if (!id) for (const rx of HTML_RX) { const m = rx.exec(html); if (m) { id = m[1]; method = "পেজের কোড থেকে"; break; } }
  const t = /<title[^>]*>([^<]*)/i.exec(html);
  return { id, method, finalUrl: url, status, title: t ? t[1].trim().slice(0, 60) : "", unavailable: GONE_RX.test(html) };
}

async function handle(req) {
  let target = new URL(req.url).searchParams.get("url") || "";
  target = target.replace(/^http:/i, "https:");
  if (!target || !allowed(target)) return out({ error: "অবৈধ বা অনুমোদিত নয় এমন লিংক" }, 400);
  let best = null, gone = false, last = null, err = null;
  for (const ua of AGENTS) {
    try {
      last = await attempt(target, ua);
      if (last.id && !best) best = last;
      if (last.unavailable) gone = true;
    } catch (e) { err = e; }
    if (gone && best) break;
    if (gone && !best) break;
  }
  // লিংকের ধরন ভেদে Facebook ভিন্ন পেজ দেখায়, তাই ID পেলে profile.php?id= ঠিকানাতেও অনুপলব্ধতা যাচাই করা হয়
  if (best && !gone && !/profile\.php\?(?:[^#\s]*&)?id=/.test(target)) {
    const canon = "https://www.facebook.com/profile.php?id=" + best.id;
    for (const ua of AGENTS) {
      try { const r = await attempt(canon, ua); if (r.unavailable) { gone = true; break; } } catch (e) {}
    }
  }
  if (best) return out({ id: best.id, method: best.method, finalUrl: best.finalUrl, unavailable: gone });
  if (!last) return out({ error: "ত্রুটি: " + (err && err.message) }, 500);
  if (gone) return out({ unavailable: true, error: "পেজ খুলেছে কিন্তু কনটেন্ট অনুপলব্ধ, তাই ID পাওয়া যায়নি।" });
  const login = /\/login|checkpoint/i.test(last.finalUrl || "");
  return out({
    error: (login ? "Facebook লগইন চাইছে" : "পেজে ID মেলেনি") + " (সার্ভার থেকে খোলা হয়েছে)। শেষ ঠিকানা: " + last.finalUrl +
           " | স্ট্যাটাস: " + (last.status || "?") + (last.title ? " | শিরোনাম: " + last.title : "")
  });
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === "/api") {
      if (req.method === "OPTIONS") return new Response(null, { headers: { ...cors, "access-control-allow-headers": "*" } });
      return handle(req);
    }
    return env.ASSETS.fetch(req);
  }
};
