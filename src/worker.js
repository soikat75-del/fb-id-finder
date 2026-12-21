const ALLOWED_HOSTS = /(^|\.)(facebook\.com|fb\.com|fb\.me|fb\.watch)$/i;
const URL_RX = [
  /profile\.php\?(?:[^#\s]*?&)?id=(\d{5,})/,
  /facebook\.com\/people\/[^\/\s?#]+\/(\d{5,})/,
  /fb:\/\/(?:profile|page|group)\/(\d{5,})/
];
const HTML_RX = [
  /"userID":"(\d{5,})"/, /"entity_id":"(\d{5,})"/, /"profile_id":"(\d{5,})"/,
  /"pageID":"(\d{5,})"/, /"page_id":"(\d{5,})"/, /fb:\/\/(?:profile|page|group)\/(\d{5,})/,
  /"owner":\{"__typename":"User","id":"(\d{5,})"/, /"actorID":"(\d{5,})"/
];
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
  let url = target, status = 0, title = "";
  for (let hop = 0; hop < 8; hop++) {
    const id = fromUrl(url);
    if (id) return { id, method: "redirect থেকে", finalUrl: url };
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "user-agent": ua, "accept": "text/html,application/xhtml+xml", "accept-language": "en-US,en;q=0.9" }
    });
    status = res.status;
    const loc = res.headers.get("location");
    if (status >= 300 && status < 400 && loc) {
      url = new URL(loc, url).toString();
      if (!allowed(url)) return { finalUrl: url, status, note: "অন্য ডোমেইনে চলে গেছে" };
      continue;
    }
    const html = await res.text();
    const i0 = fromUrl(url);
    if (i0) return { id: i0, method: "শেষ ঠিকানা থেকে", finalUrl: url };
    for (const rx of [/rel="canonical" href="([^"]+)"/, /property="og:url" content="([^"]+)"/,
                      /property="al:android:url" content="([^"]+)"/, /property="al:ios:url" content="([^"]+)"/]) {
      const m = rx.exec(html); const i = m && fromUrl(m[1]);
      if (i) return { id: i, method: "পেজের meta থেকে", finalUrl: url };
    }
    for (const rx of HTML_RX) {
      const m = rx.exec(html);
      if (m) return { id: m[1], method: "পেজের কোড থেকে", finalUrl: url };
    }
    const t = /<title[^>]*>([^<]*)/i.exec(html); title = t ? t[1].trim().slice(0, 60) : "";
    return { finalUrl: url, status, title };
  }
  return { finalUrl: url, status, note: "অনেক বেশি redirect" };
}

async function handle(req) {
  const target = new URL(req.url).searchParams.get("url");
  if (!target || !allowed(target)) return out({ error: "অবৈধ বা অনুমোদিত নয় এমন লিংক" }, 400);
  let last = null;
  try {
    for (const ua of AGENTS) {
      last = await attempt(target, ua);
      if (last.id) return out(last);
    }
  } catch (e) {
    return out({ error: "ত্রুটি: " + e.message }, 500);
  }
  const login = /\/login|checkpoint/i.test(last.finalUrl || "");
  const why = login ? "Facebook লগইন চাইছে" : "পেজে ID মেলেনি";
  return out({
    error: why + " (সার্ভার থেকে খোলা হয়েছে)। শেষ ঠিকানা: " + last.finalUrl +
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
