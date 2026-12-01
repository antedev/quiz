/**
 * Steg 3b: Hämta tidlösa sidvisningar (pageviews) från Wikipedia (sv, en, m.fl.)
 * via Wikimedias officiella REST API (monthly, 36 månader / 3 år, agent=user).
 *
 * Genom att beräkna median-månadsvisningar över 3 fulla år (36 månader)
 * elimineras tillfälliga nyhetsspikar, dödsfallsintresse, virala händelser
 * och förstasidesplaceringar (t.ex. "Utvald artikel" på sv.wikipedia).
 * Resultatet speglar stabil, tidlös allmänbildning (som i Trivial Pursuit).
 *
 * Följer Wikimedias API-etikett:
 * - Tydlig User-Agent med kontaktuppgifter
 * - Max ~50 förfrågningar/sekund via reglerad arbetarpool (Wikimedia tillåter 100/s)
 * - Exponentiell backoff vid 429 / 5xx
 * - Inkrementell cache i data/cache/pageviews.json
 *
 * In:  data/cache/entities.json
 * Ut:  data/cache/pageviews.json
 */
import { join } from 'node:path';
import { CACHE_DIR, httpFetch, readJson, readJsonIfExists, sleep, writeJson } from './lib/util.ts';
import type { RawEntities } from './02-entities.ts';

export type PageviewsCache = Record<string, Record<string, number>>;

const WIKI_LANGS = ['sv', 'en'] as const;
const CONCURRENCY = 6;
const WORKER_DELAY_MS = 70;

/** Beräknar rullande N hela avslutade kalendermånader (t.ex. 36 månader bakåt från föregående månad). */
export function getRollingPageviewWindow(months = 36, now = new Date()): { startMonth: string; endMonth: string } {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (months - 1), 1));
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}0100`;
  return { startMonth: fmt(start), endMonth: fmt(end) };
}

const { startMonth: START_MONTH, endMonth: END_MONTH } = getRollingPageviewWindow(36);

export function computeMedianMonthlyViews(viewsList: number[]): number {
  if (!viewsList.length) return 0;
  const sorted = [...viewsList].filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

// Bakåtkompatibel alias för äldre tester
export const computeSpikeResistantViews = (dailyMap?: Record<string, number | null>): number => {
  if (!dailyMap) return 0;
  const vals = Object.values(dailyMap).filter((v): v is number => typeof v === 'number');
  return computeMedianMonthlyViews(vals) * 30;
};

async function fetchArticleMonthlyMedian(lang: string, title: string): Promise<number> {
  const encoded = encodeURIComponent(title.replace(/ /g, '_'));
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${lang}.wikipedia/all-access/user/${encoded}/monthly/${START_MONTH}/${END_MONTH}`;

  try {
    const res = await httpFetch(url, {}, 3, 1000);
    if (!res.ok) {
      if (res.status === 404) return 0;
      return 0;
    }
    const json = (await res.json()) as { items?: { views: number }[] };
    const viewsList = (json.items ?? []).map((it) => it.views);
    return computeMedianMonthlyViews(viewsList);
  } catch (err) {
    return 0;
  }
}

async function main() {
  const entities = readJson<RawEntities>(join(CACHE_DIR, 'entities.json'));
  const cachePath = join(CACHE_DIR, 'pageviews.json');
  const isForce = process.argv.includes('--force');
  const cache = isForce ? {} : readJsonIfExists<PageviewsCache>(cachePath, {});

  const limitArg = process.argv.find((a) => a.startsWith('--limit='));
  const maxToFetch = limitArg ? parseInt(limitArg.split('=')[1] ?? '', 10) || undefined : undefined;

  for (const lang of WIKI_LANGS) {
    const todo: { id: string; title: string }[] = [];
    for (const [id, person] of Object.entries(entities.people)) {
      const title = person.wiki?.[lang];
      if (!title) continue;
      if (!isForce && cache[id] && typeof cache[id][lang] === 'number') continue;
      todo.push({ id, title });
    }

    const slice = maxToFetch ? todo.slice(0, maxToFetch) : todo;
    console.log(`[${lang}.wikipedia] ${slice.length} artiklar att hämta 3-årsmedian för (av ${todo.length} som saknas i cache)...`);
    if (slice.length === 0) continue;

    const queue = [...slice];
    let completed = 0;
    const total = slice.length;
    const t0 = Date.now();

    async function worker() {
      while (queue.length > 0) {
        const item = queue.shift();
        if (!item) break;
        const median = await fetchArticleMonthlyMedian(lang, item.title);
        cache[item.id] ??= {};
        cache[item.id]![lang] = median;

        completed++;
        if (completed % 250 === 0 || completed === total) {
          const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
          const rate = Math.round(completed / ((Date.now() - t0) / 1000));
          console.log(`  [${lang}.wiki] ${completed}/${total} klara (${rate} art/s) [${elapsed}s]`);
          writeJson(cachePath, cache, false);
        }
        await sleep(WORKER_DELAY_MS);
      }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    writeJson(cachePath, cache, false);
  }

  writeJson(cachePath, cache, false);
  console.log(`Klart: ${cachePath} (${Object.keys(cache).length} personer med tidlösa sidvisningar)`);
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('pipeline/03b-pageviews.ts');
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
