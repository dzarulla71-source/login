// Scheduled: every 5 minutes, read Wikipedia and add articles to the shared library.
import { getStore } from "@netlify/blobs";

const TOPICS = ["программирование","язык программирования","алгоритм","структура данных","Python","JavaScript","базы данных","компьютерная сеть","операционная система","медицина","анатомия человека","заболевание","математика","геометрия","физика","химия","биология","история России","всемирная история","география","русский язык","литература","астрономия","экономика"];
const LIMIT = 20000;
const PER_RUN = 5;
const BUDGET_MS = 18000; // scheduled functions are stopped after 30 s

export default async () => {
  const store = getStore("secret");
  const lib = (await store.get("lib", { type: "json" })) ?? {};
  if (Object.keys(lib).length >= LIMIT) return; // full: don't rewrite the blob for nothing
  let step = (await store.get("step", { type: "json" })) ?? 0;

  const start = Date.now();
  for (let i = 0; i < PER_RUN && Object.keys(lib).length < LIMIT && Date.now() - start < BUDGET_MS; i++, step++) {
    const params = new URLSearchParams({
      format: "json", action: "query", generator: "search",
      gsrsearch: TOPICS[step % TOPICS.length],
      gsrlimit: "20", gsroffset: String(Math.floor(step / TOPICS.length) * 20),
      prop: "extracts", exintro: "1", explaintext: "1", exsentences: "3", exlimit: "20",
    });
    let res;
    try {
    res = await fetch("https://ru.wikipedia.org/w/api.php?" + params, {
      headers: { "User-Agent": "secret-chat/1.0 (https://github.com/dzarulla71-source/login)" },
      signal: AbortSignal.timeout(8000),
    });
    } catch (e) { console.log("Wikipedia:", e.message); break; }
    if (!res.ok) { console.log("Wikipedia HTTP", res.status); break; }
    const data = await res.json();
    for (const page of Object.values(data.query?.pages ?? {}))
      if (page.extract && Object.keys(lib).length < LIMIT) lib[page.title] = { a: page.extract.trim().slice(0, 600) };
  }

  await store.setJSON("lib", lib);
  await store.setJSON("step", step);
  console.log("library size:", Object.keys(lib).length);
};

export const config = { schedule: "*/5 * * * *" };
