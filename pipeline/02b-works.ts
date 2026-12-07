/**
 * Steg 2b: Berika "Kända verk & bedrifter" för personer som saknar P800 i Wikidata.
 *
 * Hämtar via QLever SPARQL:
 *   1. Omvända verk-kopplingar (P175 artist, P50 författare, P57 regissör, P170 skapare, P86 kompositör, P161 skådespelare)
 *   2. Strukturerade bedrifter & tillhörigheter som fallback (P166 utmärkelser, P54 idrottslag, P463 medlem i, P39 ämbete)
 *
 * Filtrerar bort självsvar (titlar som innehåller personens eget namn) samt diskografier/listor.
 * Ut: data/cache/works-enriched.json
 */

import { join } from 'node:path';
import type { EntityRef, LocalizedText } from '../src/types/person.ts';
import type { Selection } from './01-candidates.ts';
import type { RawEntities } from './02-entities.ts';
import { qid, sparql, values } from './lib/sparql.ts';
import { CACHE_DIR, DATA_DIR, chunk, readJson, readJsonIfExists, writeJson } from './lib/util.ts';

export interface WorksEnrichedCache {
  generatedAt: string;
  people: Record<string, EntityRef[]>;
}

const NOISE_RE =
  /\b(discography|diskografi|filmography|filmografi|bibliography|bibliografi|videography|list of|lista över|songs recorded by|awards and nominations|category:|kategori:|template:|mall:)\b/i;

const GENERIC_AWARD_RE =
  /^(member|fellow|knight|doctor|honoris causa|honorary|hedersdoktor|riddare|kommendör|ledamot)$/i;

const PRIMARY_WORK_PROPS = new Set(['P175', 'P50', 'P57', 'P170', 'P86']);

function extractNameTokens(labels: { sv?: string; en?: string; mul?: string }): string[] {
  const raw = [labels.sv, labels.en, labels.mul].filter(Boolean) as string[];
  const tokens = new Set<string>();
  for (const name of raw) {
    const clean = name.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
    if (clean.length >= 4) tokens.add(clean.toLowerCase());
    for (const part of clean.split(/[\s\-.'’]+/)) {
      const p = part.toLowerCase().replace(/[^a-zåäöéèüñç]/gi, '');
      if (p.length >= 4) tokens.add(p);
    }
  }
  return [...tokens];
}

function containsSelfName(label: string, nameTokens: string[]): boolean {
  const lower = label.toLowerCase();
  for (const tok of nameTokens) {
    if (lower.includes(tok)) return true;
  }
  return false;
}

function makeRef(id: string, sv?: string, en?: string): EntityRef | null {
  const name: LocalizedText = {};
  if (sv) name.sv = sv;
  if (en) name.en = en;
  if (!name.sv && !name.en) return null;
  return { id, name };
}

interface CandidateItem {
  id: string;
  sv?: string;
  en?: string;
  sitelinks: number;
  prop: string;
}

async function fetchReverseWorksBatch(ids: string[]): Promise<Map<string, CandidateItem[]>> {
  const query = `
SELECT ?person ?work ?prop ?sl ?labelSv ?labelEn WHERE {
  VALUES ?person { ${values(ids)} }
  VALUES ?prop { wdt:P175 wdt:P50 wdt:P57 wdt:P170 wdt:P86 wdt:P161 }
  ?work ?prop ?person .
  ?work wikibase:sitelinks ?sl .
  OPTIONAL { ?work rdfs:label ?labelSv . FILTER(LANG(?labelSv) = "sv") }
  OPTIONAL { ?work rdfs:label ?labelEn . FILTER(LANG(?labelEn) = "en") }
}
`;
  const rows = await sparql(query);
  const byPerson = new Map<string, Map<string, CandidateItem>>();

  for (const row of rows) {
    const pUri = row.person?.value;
    const wUri = row.work?.value;
    const propUri = row.prop?.value;
    if (!pUri || !wUri || !propUri) continue;
    const pId = qid(pUri);
    const wId = qid(wUri);
    const prop = qid(propUri);
    const sl = Number(row.sl?.value ?? 0);
    if (sl < 3) continue; // Hoppa över obskyra verk utan spridning

    const sv = row.labelSv?.value;
    const en = row.labelEn?.value;
    if (!sv && !en) continue;

    let pMap = byPerson.get(pId);
    if (!pMap) {
      pMap = new Map();
      byPerson.set(pId, pMap);
    }
    const existing = pMap.get(wId);
    if (!existing || (PRIMARY_WORK_PROPS.has(prop) && !PRIMARY_WORK_PROPS.has(existing.prop))) {
      pMap.set(wId, { id: wId, sv, en, sitelinks: sl, prop });
    }
  }

  const result = new Map<string, CandidateItem[]>();
  for (const [pId, pMap] of byPerson.entries()) {
    result.set(pId, [...pMap.values()]);
  }
  return result;
}

async function fetchAchievementsBatch(ids: string[]): Promise<Map<string, CandidateItem[]>> {
  const query = `
SELECT ?person ?item ?prop ?sl ?labelSv ?labelEn WHERE {
  VALUES ?person { ${values(ids)} }
  VALUES ?prop { wdt:P166 wdt:P54 wdt:P463 wdt:P39 }
  ?person ?prop ?item .
  ?item wikibase:sitelinks ?sl .
  OPTIONAL { ?item rdfs:label ?labelSv . FILTER(LANG(?labelSv) = "sv") }
  OPTIONAL { ?item rdfs:label ?labelEn . FILTER(LANG(?labelEn) = "en") }
}
`;
  const rows = await sparql(query);
  const byPerson = new Map<string, Map<string, CandidateItem>>();

  for (const row of rows) {
    const pUri = row.person?.value;
    const iUri = row.item?.value;
    const propUri = row.prop?.value;
    if (!pUri || !iUri || !propUri) continue;
    const pId = qid(pUri);
    const iId = qid(iUri);
    const prop = qid(propUri);
    const sl = Number(row.sl?.value ?? 0);
    if (sl < 4) continue;

    const sv = row.labelSv?.value;
    const en = row.labelEn?.value;
    if (!sv && !en) continue;

    let pMap = byPerson.get(pId);
    if (!pMap) {
      pMap = new Map();
      byPerson.set(pId, pMap);
    }
    if (!pMap.has(iId)) {
      pMap.set(iId, { id: iId, sv, en, sitelinks: sl, prop });
    }
  }

  const result = new Map<string, CandidateItem[]>();
  for (const [pId, pMap] of byPerson.entries()) {
    result.set(pId, [...pMap.values()]);
  }
  return result;
}

function selectCleanItems(
  items: CandidateItem[],
  nameTokens: string[],
  maxItems: number,
  seenLabels: Set<string>,
  isAchievements: boolean
): EntityRef[] {
  const sorted = [...items].sort((a, b) => {
    const scoreA = a.sitelinks + (PRIMARY_WORK_PROPS.has(a.prop) ? 15 : 0);
    const scoreB = b.sitelinks + (PRIMARY_WORK_PROPS.has(b.prop) ? 15 : 0);
    return scoreB - scoreA;
  });

  const picked: EntityRef[] = [];
  for (const item of sorted) {
    if (picked.length >= maxItems) break;
    const primary = item.sv ?? item.en ?? '';
    const secondary = item.en ?? item.sv ?? '';
    if (!primary) continue;
    if (NOISE_RE.test(primary) || NOISE_RE.test(secondary)) continue;
    if (isAchievements && (GENERIC_AWARD_RE.test(primary.trim()) || GENERIC_AWARD_RE.test(secondary.trim()))) {
      continue;
    }
    if (containsSelfName(primary, nameTokens) || containsSelfName(secondary, nameTokens)) continue;

    const normKey = primary.toLowerCase().replace(/[^a-zåäö0-9]/gi, '');
    if (!normKey || seenLabels.has(normKey)) continue;
    seenLabels.add(normKey);

    const ref = makeRef(item.id, item.sv, item.en);
    if (ref) picked.push(ref);
  }
  return picked;
}

async function main() {
  const selection = readJson<Selection>(join(DATA_DIR, 'selection.json'));
  const raw = readJson<RawEntities>(join(CACHE_DIR, 'entities.json'));
  const cacheFile = join(CACHE_DIR, 'works-enriched.json');
  const cache = readJsonIfExists<WorksEnrichedCache>(cacheFile, {
    generatedAt: new Date().toISOString(),
    people: {},
  });

  const targetIds: string[] = [];
  for (const { id } of selection.people) {
    const p = raw.people[id];
    if (!p) continue;
    const existingWorks = p.claims.P800 ?? [];
    if (existingWorks.length > 0) continue; // Har redan P800
    if (cache.people[id] !== undefined) continue; // Redan berikad
    targetIds.push(id);
  }

  console.log(
    `Berikar verk & bedrifter för ${targetIds.length} personer som saknar P800 (redan cachade: ${Object.keys(cache.people).length})...`
  );

  const batches = chunk(targetIds, 200);
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i]!;
    const t0 = Date.now();
    const worksMap = await fetchReverseWorksBatch(batch);

    const needFallback: string[] = [];
    const partialByPerson = new Map<string, { refs: EntityRef[]; seen: Set<string>; tokens: string[] }>();

    for (const id of batch) {
      const p = raw.people[id]!;
      const tokens = extractNameTokens(p.labels);
      const seen = new Set<string>();
      const works = selectCleanItems(worksMap.get(id) ?? [], tokens, 5, seen, false);
      partialByPerson.set(id, { refs: works, seen, tokens });
      if (works.length < 2) {
        needFallback.push(id);
      }
    }

    if (needFallback.length > 0) {
      const achMap = await fetchAchievementsBatch(needFallback);
      for (const id of needFallback) {
        const entry = partialByPerson.get(id)!;
        const needed = 4 - entry.refs.length;
        if (needed > 0) {
          const extra = selectCleanItems(achMap.get(id) ?? [], entry.tokens, needed, entry.seen, true);
          entry.refs.push(...extra);
        }
      }
    }

    let filledInBatch = 0;
    for (const id of batch) {
      const refs = partialByPerson.get(id)?.refs ?? [];
      cache.people[id] = refs;
      if (refs.length > 0) filledInBatch++;
    }

    cache.generatedAt = new Date().toISOString();
    writeJson(cacheFile, cache, false);

    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(
      `  [Batch ${i + 1}/${batches.length}] +${filledInBatch}/${batch.length} fick verk/bedrifter [${sec}s]`
    );
  }

  const totalEnriched = Object.values(cache.people).filter((list) => list.length > 0).length;
  console.log(`Klart! ${totalEnriched}/${Object.keys(cache.people).length} personer utan P800 har nu verk/bedrifter.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
