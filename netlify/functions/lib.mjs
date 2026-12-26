// Read-only shared library. /lib?q=term -> one article, /lib?count -> size, /lib -> everything.
import { getStore } from "@netlify/blobs";

const TTL = 300_000;
const norm = (s) => s.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const STOP = new Set("а и в на о об по у ли же бы мне ты расскажи скажи пожалуйста это такой такая".split(" "));
const toks = (s) => new Set(norm(s).split(" ").filter((w) => w && !STOP.has(w)).map((w) => w.slice(0, 5)));

let cache = null; // survives between calls while the function is warm

async function load() {
  if (cache && Date.now() - cache.at < TTL) return cache;
  const lib = (await getStore("secret").get("lib", { type: "json" })) ?? {};
  const rows = Object.keys(lib).map((title) => ({ title, name: norm(title), t: toks(title) }));
  const exact = new Map(rows.map((r) => [r.name, r.title]));
  cache = { at: Date.now(), lib, rows, exact };
  return cache;
}

function find({ rows, exact }, q) {
  const hit = exact.get(norm(q));
  if (hit) return hit;
  const x = toks(q);
  let best = null, top = 0.85;
  for (const { title, t } of rows) {
    if (!x.size || !t.size) continue;
    let n = 0;
    for (const w of x) if (t.has(w)) n++;
    const s = (2 * n) / (x.size + t.size);
    if (s > top) { top = s; best = title; }
  }
  return best;
}

const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "public, max-age=300",
  "Netlify-Vary": "query",
};

export default async (req) => {
  const params = new URL(req.url).searchParams;
  const q = params.get("q");
  if (q !== null) {
    const c = await load();
    const title = find(c, q.slice(0, 200));
    return new Response(JSON.stringify(title ? { title, a: c.lib[title].a } : {}), { headers });
  }
  if (params.has("count")) {
    return new Response(JSON.stringify({ n: (await load()).rows.length }), { headers });
  }
  const all = await getStore("secret").get("lib", { type: "stream" });
  return new Response(all ?? "{}", { headers });
};

export const config = { path: "/lib" };
