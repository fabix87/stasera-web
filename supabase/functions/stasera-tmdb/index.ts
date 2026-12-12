// Cosa guardo stasera: ponte verso TMDB.
// La chiave TMDB resta qui (segreto TMDB_TOKEN), il browser non la vede mai.
// Solo utenti con accesso (token Supabase valido) e solo le azioni elencate sotto.

const TMDB = "https://api.themoviedb.org/3";
const TOKEN = (Deno.env.get("TMDB_TOKEN") || "").trim();
const SB_URL = Deno.env.get("SUPABASE_URL") || "";
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const REGION = "IT";
const LANG = "it-IT";

const ORIGINS = [/^https:\/\/fabix87\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
function cors(origin: string | null) {
  const ok = origin && ORIGINS.some((r) => r.test(origin));
  return {
    "Access-Control-Allow-Origin": ok ? origin! : "https://fabix87.github.io",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// ---------- accesso ----------
const seen = new Map<string, number>();
async function authorized(auth: string | null) {
  if (!auth || !auth.startsWith("Bearer ")) return false;
  const now = Date.now();
  if ((seen.get(auth) || 0) > now) return true;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_ANON, Authorization: auth } });
  if (!r.ok) return false;
  seen.set(auth, now + 5 * 60_000);
  if (seen.size > 500) for (const [k, v] of seen) if (v < now) seen.delete(k);
  return true;
}

// ---------- TMDB ----------
async function tm(path: string, params: Record<string, string | number | undefined> = {}) {
  const u = new URL(TMDB + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") u.searchParams.set(k, String(v));
  const headers: Record<string, string> = { accept: "application/json" };
  if (TOKEN.length > 40) headers.Authorization = `Bearer ${TOKEN}`; // token di lettura v4
  else u.searchParams.set("api_key", TOKEN); // chiave v3
  for (let i = 0; i < 3; i++) {
    const r = await fetch(u, { headers });
    if (r.status === 429) { await new Promise((s) => setTimeout(s, 600 * (i + 1))); continue; }
    if (!r.ok) throw new Error(`TMDB ${r.status} su ${path}`);
    return await r.json();
  }
  throw new Error("TMDB occupato, riprova tra poco");
}

// Piattaforme dell'abbonamento: Netflix, Disney+, Prime Video (solo inclusi), Paramount+
const WANT: Record<string, RegExp> = {
  N: /^netflix( (standard|basic) with ads)?$/i,
  D: /^disney ?(\+|plus)$/i,
  P: /^amazon prime video( with ads)?$/i,
  X: /^paramount ?(\+|plus)( premium| basic with ads| essential)?$/i,
};
let PROV: { at: number; map: Record<string, number[]>; names: Record<number, string> } | null = null;
async function providers() {
  if (PROV && PROV.at > Date.now()) return PROV;
  const [m, t] = await Promise.all([
    tm("/watch/providers/movie", { watch_region: REGION, language: LANG }),
    tm("/watch/providers/tv", { watch_region: REGION, language: LANG }),
  ]);
  const map: Record<string, number[]> = { N: [], D: [], P: [], X: [] };
  const names: Record<number, string> = {};
  for (const p of [...(m.results || []), ...(t.results || [])]) {
    for (const [k, re] of Object.entries(WANT)) {
      if (re.test(p.provider_name) && !map[k].includes(p.provider_id)) { map[k].push(p.provider_id); names[p.provider_id] = k; }
    }
  }
  PROV = { at: Date.now() + 12 * 3600_000, map, names };
  return PROV;
}

const year = (d?: string) => (d ? +d.slice(0, 4) || null : null);
function compact(x: any, media: string) {
  return {
    id: x.id, media,
    t: x.title || x.name || "",
    ot: x.original_title || x.original_name || "",
    y: year(x.release_date || x.first_air_date),
    poster: x.poster_path || null,
    ov: x.overview || "",
    g: x.genre_ids || [],
    v: x.vote_average || 0, n: x.vote_count || 0, pop: x.popularity || 0,
  };
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>) {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch { out[k] = null as R; } }
  }));
  return out;
}

// ---------- azioni ----------
async function pick(b: any) {
  const P = await providers();
  const medias: string[] = (b.media || ["movie", "tv"]).filter((m: string) => m === "movie" || m === "tv");
  const plats: string[] = (b.plats || Object.keys(WANT)).filter((p: string) => WANT[p]);
  const pages = Math.min(+b.pages || 2, 3);
  const jobs: any[] = [];
  for (const media of medias) for (const pl of plats) for (let page = 1; page <= pages; page++) jobs.push({ media, pl, page });
  const res = await pool(jobs, 8, async (j) => {
    const ids = P.map[j.pl];
    if (!ids.length) return [];
    const d = await tm(`/discover/${j.media}`, {
      language: LANG, watch_region: REGION,
      with_watch_providers: ids.join("|"), with_watch_monetization_types: "flatrate",
      with_genres: b.genres?.[j.media], without_genres: b.without?.[j.media],
      "with_runtime.lte": b.runtime?.[j.media], "with_runtime.gte": b.runtime?.[j.media] ? 15 : undefined,
      "vote_count.gte": j.media === "movie" ? 150 : 60, "vote_average.gte": 6,
      sort_by: "popularity.desc", include_adult: "false", page: j.page,
    });
    return (d.results || []).map((x: any) => ({ ...compact(x, j.media), plats: [j.pl] }));
  });
  const byKey = new Map<string, any>();
  for (const list of res) for (const c of list || []) {
    const k = c.media + ":" + c.id, o = byKey.get(k);
    if (o) { if (!o.plats.includes(c.plats[0])) o.plats.push(c.plats[0]); } else byKey.set(k, c);
  }
  return { items: [...byKey.values()] };
}

async function details(b: any) {
  const P = await providers();
  const items = (b.items || []).slice(0, 10);
  const out = await pool(items, 5, async (it: any) => {
    const media = it.media === "tv" ? "tv" : "movie";
    const d = await tm(`/${media}/${+it.id}`, { language: LANG, append_to_response: "watch/providers,credits" });
    let ov = d.overview || "";
    if (!ov) { try { ov = (await tm(`/${media}/${+it.id}`, { language: "en-US" })).overview || ""; } catch { /* niente */ } }
    const wp = d["watch/providers"]?.results?.[REGION] || {};
    const plats = [...new Set((wp.flatrate || []).map((p: any) => P.names[p.provider_id]).filter(Boolean))];
    return {
      id: d.id, media,
      runtime: media === "movie" ? d.runtime || null : (d.episode_run_time || [])[0] || d.last_episode_to_air?.runtime || null,
      seasons: d.number_of_seasons || null,
      ov, genres: (d.genres || []).map((g: any) => g.name), link: wp.link || null, plats,
      t: d.title || d.name || "", ot: d.original_title || d.original_name || "", y: year(d.release_date || d.first_air_date),
      date: d.release_date || d.first_air_date || null, poster: d.poster_path || null, v: d.vote_average || 0, n: d.vote_count || 0,
      tagline: d.tagline || "", g: (d.genres || []).map((g: any) => g.id),
      dir: media === "movie"
        ? (d.credits?.crew || []).filter((c: any) => c.job === "Director").map((c: any) => c.name).slice(0, 3)
        : (d.created_by || []).map((c: any) => c.name).slice(0, 3),
      cast: (d.credits?.cast || []).slice(0, 5).map((c: any) => c.name),
    };
  });
  return { items: out.filter(Boolean) };
}

async function search(b: any) {
  const q = String(b.q || "").slice(0, 100);
  if (!q.trim()) return { items: [] };
  const d = await tm("/search/multi", { query: q, language: LANG, include_adult: "false", region: REGION });
  return { items: (d.results || []).filter((x: any) => x.media_type === "movie" || x.media_type === "tv").slice(0, 12).map((x: any) => compact(x, x.media_type)) };
}

const norm = (s: string) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " e ").replace(/[^a-z0-9]+/g, " ").trim();
async function match(b: any) {
  const titles = (b.titles || []).slice(0, 25);
  const out = await pool(titles, 8, async (q: any) => {
    const d = await tm("/search/multi", { query: String(q.t).slice(0, 100), language: LANG, include_adult: "false" });
    const c = (d.results || []).filter((x: any) => x.media_type === "movie" || x.media_type === "tv").slice(0, 4).map((x: any) => compact(x, x.media_type));
    const n = norm(q.t);
    const exact = c.filter((x: any) => (norm(x.t) === n || norm(x.ot) === n) && (!q.y || !x.y || Math.abs(x.y - q.y) <= 1));
    const sure = exact.length === 1 || (exact.length > 1 && exact[0] === c[0] && (exact[0].pop > 3 * (exact[1].pop || 0)));
    return { q, sure: sure ? exact[0] : null, cand: sure ? [] : c.slice(0, 3) };
  });
  return { items: out.map((x, i) => x || { q: titles[i], sure: null, cand: [] }) };
}

async function popular(b: any) {
  const P = await providers();
  const plats: string[] = (b.plats || Object.keys(WANT)).filter((p: string) => WANT[p]);
  const ids = plats.flatMap((p) => P.map[p]);
  const media = b.media === "tv" ? "tv" : "movie";
  const d = await tm(`/discover/${media}`, {
    language: LANG, watch_region: REGION, with_watch_providers: ids.join("|"),
    with_watch_monetization_types: "flatrate", sort_by: "popularity.desc", page: Math.min(+b.page || 1, 20),
    "vote_count.gte": media === "movie" ? 100 : 40,
  });
  return { items: (d.results || []).map((x: any) => compact(x, media)) };
}

// generi (e anno) per i titoli già salvati: fino a 40 per volta
async function genres(b: any) {
  const items = (b.items || []).slice(0, 40);
  const out = await pool(items, 8, async (it: any) => {
    const media = it.media === "tv" ? "tv" : "movie";
    const d = await tm(`/${media}/${+it.id}`, { language: LANG });
    return { id: d.id, media, g: (d.genres || []).map((g: any) => g.id), y: year(d.release_date || d.first_air_date), poster: d.poster_path || null };
  });
  return { items: out.filter(Boolean) };
}

const ACTIONS: Record<string, (b: any) => Promise<any>> = {
  providers: async () => { const P = await providers(); return { map: P.map }; },
  pick, details, search, match, popular, genres,
};

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...h, "Content-Type": "application/json" } });
  try {
    if (req.method !== "POST") return json({ error: "Solo POST" }, 405);
    if (!TOKEN) return json({ error: "Manca la chiave TMDB (segreto TMDB_TOKEN)" }, 500);
    if (!(await authorized(req.headers.get("authorization")))) return json({ error: "Accesso richiesto" }, 401);
    const b = await req.json().catch(() => ({}));
    const fn = ACTIONS[b.action];
    if (!fn) return json({ error: "Azione sconosciuta" }, 400);
    return json(await fn(b));
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});
