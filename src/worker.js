// Cloudflare Worker: Facebook লিংকের redirect অনুসরণ করে numeric ID বের করে।
const ALLOWED_HOSTS = /(^|\.)(facebook\.com|fb\.com|fb\.me|fb\.watch)$/i;
const URL_RX = [
  /profile\.php\?(?:[^#\s]*?&)?id=(\d{5,})/,
  /facebook\.com\/people\/[^\/\s?#]+\/(\d{5,})/,
  /fb:\/\/(?:profile|page)\/(\d{5,})/
];
const HTML_RX = [
  /"userID":"(\d{5,})"/, /"entity_id":"(\d{5,})"/, /"profile_id":"(\d{5,})"/,
  /"pageID":"(\d{5,})"/, /fb:\/\/(?:profile|page)\/(\d{5,})/, /"owner":\{"__typename":"User","id":"(\d{5,})"/
];
const cors = { "access-control-allow-origin": "*", "content-type": "application/json; charset=utf-8" };
const out = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: cors });

function fromUrl(u) {
  let d = u.replace(/&amp;/g, "&");
  try { d = decodeURIComponent(decodeURIComponent(d)); } catch (e) {}
  for (const rx of URL_RX) { const m = rx.exec(d); if (m) return m[1]; }
  return null;
}
function allowed(u) { try { const x = new URL(u); return x.protocol === "https:" && ALLOWED_HOSTS.test(x.hostname); } catch (e) { return false; } }

const worker = {
  async fetch(req) {
    if (req.method === "OPTIONS") return new Response(null, { headers: { ...cors, "access-control-allow-headers": "*" } });
    const target = new URL(req.url).searchParams.get("url");
    if (!target || !allowed(target)) return out({ error: "অবৈধ বা অনুমোদিত নয় এমন লিংক" }, 400);

    let url = target;
    const headers = {
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      "accept": "text/html,application/xhtml+xml", "accept-language": "en-US,en;q=0.9"
    };
    try {
      for (let hop = 0; hop < 8; hop++) {
        const id = fromUrl(url);
        if (id) return out({ id, method: "redirect থেকে", finalUrl: url });
        const res = await fetch(url, { redirect: "manual", headers });
        const loc = res.headers.get("location");
        if (res.status >= 300 && res.status < 400 && loc) {
          url = new URL(loc, url).toString();
          if (!allowed(url)) return out({ error: "অন্য ডোমেইনে redirect হয়েছে", finalUrl: url });
          continue;
        }
        const html = await res.text();
        const id2 = fromUrl(url);
        if (id2) return out({ id: id2, method: "শেষ ঠিকানা থেকে", finalUrl: url });
        for (const rx of [/rel="canonical" href="([^"]+)"/, /property="og:url" content="([^"]+)"/]) {
          const m = rx.exec(html); const i = m && fromUrl(m[1]); if (i) return out({ id: i, method: "পেজের meta থেকে", finalUrl: url });
        }
        for (const rx of HTML_RX) { const m = rx.exec(html); if (m) return out({ id: m[1], method: "পেজের কোড থেকে", finalUrl: url }); }
        const login = /\/login|checkpoint/i.test(url);
        return out({ error: login ? "Facebook লগইন চাইছে (সার্ভার থেকে খোলা যায়নি)" : "ID পাওয়া যায়নি", finalUrl: url });
      }
      return out({ error: "অনেক বেশি redirect", finalUrl: url });
    } catch (e) {
      return out({ error: "ত্রুটি: " + e.message }, 500);
    }
  }
};


export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === "/api") return worker.fetch(req);
    return env.ASSETS.fetch(req);
  }
};
