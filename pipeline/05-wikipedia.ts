/**
 * Steg 5: Hämta och förbereda biografiska Wikipedia-sammanfattningar i 64 shardeade filer.
 *
 * In:  public/data/people.json
 * Ut:  public/data/wiki/<00..3f>.json (kompakta shardar som laddas on-demand av spelet)
 *      data/cache/wikipedia_raw.json (persistent cache)
 */
import { existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import {
  CACHE_DIR,
  PUBLIC_DATA_DIR,
  chunk,
  httpFetch,
  readJson,
  readJsonIfExists,
  sleep,
  writeJson,
} from './lib/util.ts';
import type { PeopleDataset } from '../src/types/person.ts';
import { hydratePeopleDataset, type CompactPeopleDataset } from '../src/engine/dataset.ts';
import {
  WIKI_SHARD_COUNT,
  cleanExtractParagraphs,
  getWikiShardKey,
  type CompactWikiEntry,
} from '../src/engine/wikipedia.ts';

interface ActionQueryPage {
  pageid: number;
  ns: number;
  title: string;
  extract?: string;
  missing?: boolean;
}

interface ActionQueryResponse {
  query?: {
    pages?: Record<string, ActionQueryPage>;
    redirects?: { from: string; to: string }[];
    normalized?: { from: string; to: string }[];
  };
}

async function fetchWikiBatch(
  titles: string[],
  lang: 'sv' | 'en'
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (titles.length === 0) return result;

  const domain = lang === 'sv' ? 'sv.wikipedia.org' : 'en.wikipedia.org';
  const url = `https://${domain}/w/api.php?action=query&prop=extracts&exintro=true&explaintext=true&exlimit=max&redirects=1&format=json&titles=${encodeURIComponent(
    titles.join('|')
  )}`;

  try {
    const res = await httpFetch(url, {}, 3, 1000);
    if (!res.ok) {
      console.warn(`  ! Wikipedia API ${domain} returnerade HTTP ${res.status}`);
      return result;
    }
    const data = (await res.json()) as ActionQueryResponse;
    const pages = Object.values(data.query?.pages ?? {});

    const redirectMap = new Map<string, string>();
    for (const r of data.query?.redirects ?? []) {
      redirectMap.set(r.from, r.to);
    }
    for (const n of data.query?.normalized ?? []) {
      redirectMap.set(n.from, n.to);
    }

    const titleToExtract = new Map<string, string>();
    for (const p of pages) {
      if (p.missing || !p.extract) continue;
      const clean = cleanExtractParagraphs(p.extract);
      if (clean) {
        titleToExtract.set(p.title, clean);
      }
    }

    for (const requestedTitle of titles) {
      const normalizedOrRedirected = redirectMap.get(requestedTitle) || requestedTitle;
      const extract =
        titleToExtract.get(normalizedOrRedirected) ||
        titleToExtract.get(requestedTitle);
      if (extract) {
        result.set(requestedTitle, extract);
      }
    }
  } catch (err) {
    console.warn(`  ! Fel vid hämtning av batch från ${domain}:`, err);
  }

  return result;
}

async function main() {
  const localOnly = process.argv.includes('--local-only');
  console.log(`📖 Steg 5: Wikipedia-sammanfattningar${localOnly ? ' (endast lokal shard-generering)' : ''}`);

  const rawDataset = readJson<PeopleDataset | CompactPeopleDataset>(join(PUBLIC_DATA_DIR, 'people.json'));
  const dataset = hydratePeopleDataset(rawDataset);
  const cachePath = join(CACHE_DIR, 'wikipedia_raw.json');
  const cache = readJsonIfExists<Record<string, { title: string; extract: string; lang: 'sv' | 'en' }>>(
    cachePath,
    {}
  );

  console.log(`  Totalt ${dataset.people.length} personer i databasen.`);
  console.log(`  ${Object.keys(cache).length} redan cachade.`);

  if (!localOnly) {
    const svToFetch: { personId: string; title: string }[] = [];
    const enFallbackCandidates: { personId: string; title: string }[] = [];

    for (const p of dataset.people) {
      const existing = cache[p.id];
      if (existing && existing.lang === 'sv') continue;

      if (p.wiki?.sv) {
        svToFetch.push({ personId: p.id, title: p.wiki.sv });
      } else if (p.wiki?.en && !existing) {
        enFallbackCandidates.push({ personId: p.id, title: p.wiki.en });
      }
    }

    if (svToFetch.length > 0) {
      console.log(`  Hämtar ${svToFetch.length} artiklar från sv.wikipedia.org...`);
      const batches = chunk(svToFetch, 20);

      for (let i = 0; i < batches.length; i++) {
        const batch = batches[i]!;
        const titles = batch.map((b) => b.title);
        const results = await fetchWikiBatch(titles, 'sv');

        for (const item of batch) {
          const extract = results.get(item.title);
          if (extract) {
            cache[item.personId] = { title: item.title, extract, lang: 'sv' };
          } else {
            const person = dataset.people.find((p) => p.id === item.personId);
            if (person?.wiki?.en) {
              enFallbackCandidates.push({ personId: item.personId, title: person.wiki.en });
            }
          }
        }

        if ((i + 1) % 2 === 0 || i === batches.length - 1) {
          console.log(`    [Sv Wiki ${i + 1}/${batches.length}] (${Object.keys(cache).length} sparade i cache)`);
          writeJson(cachePath, cache, false);
        }
        await sleep(500);
      }
    }

    const neededEn = enFallbackCandidates.filter((item) => !cache[item.personId] || cache[item.personId]?.lang !== 'sv');
    if (neededEn.length > 0) {
      console.log(`  Hämtar ${neededEn.length} artiklar från en.wikipedia.org (fallback)...`);
      const batches = chunk(neededEn, 20);

      for (let i = 0; i < batches.length; i++) {
        const batch = batches[i]!;
        const titles = batch.map((b) => b.title);
        const results = await fetchWikiBatch(titles, 'en');

        for (const item of batch) {
          const extract = results.get(item.title);
          if (extract) {
            cache[item.personId] = { title: item.title, extract, lang: 'en' };
          }
        }

        if ((i + 1) % 2 === 0 || i === batches.length - 1) {
          console.log(`    [En Wiki ${i + 1}/${batches.length}] (${Object.keys(cache).length} sparade i cache)`);
          writeJson(cachePath, cache, false);
        }
        await sleep(500);
      }
    }

    writeJson(cachePath, cache, false);
  }

  // Bygg 64 kompakta shardar utan duplicerat "sanitized"-fält (tvättas on-the-fly i klienten)
  const shards: Record<string, Record<string, CompactWikiEntry>> = {};
  for (let i = 0; i < WIKI_SHARD_COUNT; i++) {
    shards[i.toString(16).padStart(2, '0')] = {};
  }

  let countSv = 0;
  let countEn = 0;
  let totalWritten = 0;

  for (const person of dataset.people) {
    const cached = cache[person.id];
    if (!cached || !cached.extract) continue;

    const shardKey = getWikiShardKey(person.id);
    shards[shardKey]![person.id] = {
      raw: cached.extract,
      title: cached.title,
      lang: cached.lang,
    };
    totalWritten++;
    if (cached.lang === 'sv') countSv++;
    else countEn++;
  }

  const wikiDir = join(PUBLIC_DATA_DIR, 'wiki');
  mkdirSync(wikiDir, { recursive: true });
  if (existsSync(wikiDir)) {
    for (const file of readdirSync(wikiDir)) {
      if (file.endsWith('.json')) unlinkSync(join(wikiDir, file));
    }
  }

  for (const [shardKey, entries] of Object.entries(shards)) {
    writeJson(join(wikiDir, `${shardKey}.json`), entries, false);
  }

  console.log(`\n✅ Färdigt! Sparade ${totalWritten} sammanfattningar i ${WIKI_SHARD_COUNT} shardar under public/data/wiki/`);
  console.log(`   - Svenska: ${countSv}`);
  console.log(`   - Engelska (fallback): ${countEn}`);
  console.log(`   - Saknas: ${dataset.people.length - totalWritten}`);
}

main().catch((err) => {
  console.error('Kritiskt fel i pipeline/05-wikipedia.ts:', err);
  process.exit(1);
});
