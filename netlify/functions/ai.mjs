// Cloud answers (tasks, code, photos, files) through Netlify AI Gateway, so the phone does no heavy work.
// The gateway spends the team's Netlify credits, hence the daily cap and the per-visitor rate limit.
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";

const MODEL = "gemini-3.5-flash-lite";
const DAILY_LIMIT = 20; // requests per day for everyone except the owner
const OWNER_HASH = "42575b130b893c31b882f893dcb3ab140a6da70fa8f433f7b7a1051ba428e889"; // sha-256 of the owner key; the key itself is not in the repo
const MAX_BODY = 4_500_000; // bytes; Netlify rejects bodies over ~6 MB
const SYSTEM = "Ты помощник Секрет. Отвечай по-русски, по делу. На просьбу о коде давай полный рабочий код в блоке ``` и коротко объясняй, как запустить. Домашние задания решай по шагам с ответом; на фото или в файле сначала прочитай задание, потом реши все пункты. Если что-то не читается, так и скажи. Не используй заголовки и таблицы markdown.";

const reply = (status, data) => Response.json(data, { status });

// Sign-in is enforced only once Google is switched on in Netlify Identity.
async function signedIn(req) {
  const id = new URL("/.netlify/identity/", req.url);
  try {
    const s = await fetch(new URL("settings", id), { signal: AbortSignal.timeout(5000) });
    if (s.status === 404) return true;
    if (!(await s.json()).external?.google) return true;
    const auth = req.headers.get("authorization");
    if (!auth) return false;
    const u = await fetch(new URL("user", id), { headers: { Authorization: auth }, signal: AbortSignal.timeout(5000) });
    return u.ok;
  } catch (e) {
    console.log("identity", e.message);
    return false;
  }
}

export default async (req) => {
  if (req.method !== "POST") return reply(405, { error: "Только POST." });
  const key = process.env.GEMINI_API_KEY, base = process.env.GOOGLE_GEMINI_BASE_URL;
  if (!key || !base) return reply(503, { error: "Облачный мозг не подключён: в Netlify выключен AI Gateway." });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return reply(413, { error: "Файл слишком большой." });
  let body;
  try { body = JSON.parse(raw); } catch { return reply(400, { error: "Кривой запрос." }); }

  const text = String(body.q ?? "").slice(0, 60_000);
  const parts = [{ text: text || "Разбери файл. Если это задание, реши." }];
  const f = body.file;
  if (f) {
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.mime) || typeof f.data !== "string")
      return reply(415, { error: "Такой файл не читаю." });
    parts.push({ inlineData: { mimeType: f.mime, data: f.data } });
  }
  const past = (Array.isArray(body.past) ? body.past : []).slice(-6).map((m) => ({
    role: m.me ? "user" : "model",
    parts: [{ text: String(m.t ?? "").slice(0, 3000) }],
  }));

  const owner = createHash("sha256").update(req.headers.get("x-owner") ?? "").digest("hex") === OWNER_HASH;
  if (!owner && !(await signedIn(req))) return reply(401, { error: "Сначала войди через Google." });
  const store = getStore("secret");
  const day = "ai-" + new Date().toISOString().slice(0, 10);
  const used = owner ? 0 : ((await store.get(day, { type: "json" })) ?? 0);
  if (used >= DAILY_LIMIT) return reply(429, { error: "Дневной лимит облачного мозга кончился, завтра снова заработает." });
  if (!owner) await store.setJSON(day, used + 1);

  try {
    const res = await fetch(`${base}/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [...past, { role: "user", parts }],
        generationConfig: { maxOutputTokens: 4000, temperature: 0.3 },
      }),
      signal: AbortSignal.timeout(50_000),
    });
    if (!res.ok) {
      console.log("gateway", res.status, (await res.text()).slice(0, 500));
      return reply(502, { error: "Облачный мозг не ответил (HTTP " + res.status + ")." });
    }
    const data = await res.json();
    const a = (data.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("").trim();
    return a ? reply(200, { a }) : reply(502, { error: "Пустой ответ, спроси иначе." });
  } catch (e) {
    console.log("gateway", e.message);
    return reply(504, { error: "Облачный мозг думал слишком долго." });
  }
};

export const config = {
  path: "/ai",
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
