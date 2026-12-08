/**
 * Steg 2b: Berika "Kända verk" för personer som saknar P800 i Wikidata.
 *
 * Hämtar ENDAST äkta kreativa verk via QLever SPARQL:
 *   P175 artist, P50 författare, P57 regissör, P170 skapare, P86 kompositör,
 *   samt P161 medverkande ENDAST för skådespelare/film-/TV-personer (och ej idrottare/politiker).
 *
 * Ingen fallback till ämbeten/partier/ordnar — dessa hör inte hemma i Kända verk.
 * Filtrerar bort självsvar och listor/diskografier, och versaliserar första bokstaven.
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
  /\b(discography|diskografi|filmography|filmografi|bibliography|bibliografi|videography|list of|lista över|songs recorded by|awards and nominations|category:|kategori:|template:|mall:|wikipedia:)\b/i;

const ACTOR_OCCUPATION_IDS = new Set([
  'Q33999', // actor
  'Q10800557', // film actor
  'Q2259451', // stage actor
  'Q10798782', // television actor
  'Q2405480', // voice actor
  'Q245068', // comedian
  'Q2526255', // film director
  'Q3282637', // film producer
  'Q28389', // screenwriter
  'Q947873', // television presenter
]);

const NON_ACTOR_OCCUPATION_IDS = new Set([
  'Q82955', // politician
  'Q937857', // association football player
  'Q10833314', // tennis player
  'Q2066131', // athlete
  'Q3665646', // basketball player
  'Q11774891', // ice hockey player
  'Q10871364', // baseball player
  'Q12299841', // cricketer
  'Q11513337', // athletics competitor
  'Q10843402', // swimmer
  'Q19204627', // American football player
  'Q13382576', // rower
  'Q2309784', // sport cyclist
]);

const ACTOR_DESC_RE = /\b(skådespelare|skådespelerska|actor|actress|comedian|komiker|regissör|film director)\b/i;
const PRIMARY_WORK_PROPS = new Set(['P175', 'P50', 'P57', 'P170', 'P86']);

export function capitalizeFirst(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  if (/^[a-z][A-Z]/.test(trimmed)) return trimmed;
  const first = trimmed[0]!;
  if (first === first.toLowerCase() && first !== first.toUpperCase()) {
    return first.toUpperCase() + trimmed.slice(1);
  }
  return trimmed;
}

function isCastEligible(person: RawEntities['people'][string]): boolean {
  const occs = person.claims.P106 ?? [];
  if (occs.some((c) => NON_ACTOR_OCCUPATION_IDS.has(c.value))) return false;
  if (occs.some((c) => ACTOR_OCCUPATION_IDS.has(c.value))) return true;
  const desc = `${person.descriptions.sv ?? ''} ${person.descriptions.en ?? ''}`;
  return ACTOR_DESC_RE.test(desc);
}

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
  if (sv) name.sv = capitalizeFirst(sv);
  if (en) name.en = capitalizeFirst(en);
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
    if (sl < 4) continue;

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

function selectCleanWorks(
  items: CandidateItem[],
  nameTokens: string[],
  maxItems: number,
  allowCast: boolean
): EntityRef[] {
  const filtered = items.filter((item) => item.prop !== 'P161' || allowCast);
  const sorted = [...filtered].sort((a, b) => {
    const scoreA = a.sitelinks + (PRIMARY_WORK_PROPS.has(a.prop) ? 20 : 0) + (a.sv ? 5 : 0);
    const scoreB = b.sitelinks + (PRIMARY_WORK_PROPS.has(b.prop) ? 20 : 0) + (b.sv ? 5 : 0);
    return scoreB - scoreA;
  });

  const seenLabels = new Set<string>();
  const picked: EntityRef[] = [];
  for (const item of sorted) {
    if (picked.length >= maxItems) break;
    const primary = (item.sv ?? item.en ?? '').trim();
    const secondary = (item.en ?? item.sv ?? '').trim();
    if (!primary) continue;
    if (NOISE_RE.test(primary) || NOISE_RE.test(secondary)) continue;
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
  const forceRefresh = process.argv.includes('--force');
  const cache = forceRefresh
    ? { generatedAt: new Date().toISOString(), people: {} as Record<string, EntityRef[]> }
    : readJsonIfExists<WorksEnrichedCache>(cacheFile, {
        generatedAt: new Date().toISOString(),
        people: {},
      });

  const targetIds: string[] = [];
  for (const { id } of selection.people) {
    const p = raw.people[id];
    if (!p) continue;
    const existingWorks = p.claims.P800 ?? [];
    if (existingWorks.length > 0) continue;
    if (cache.people[id] !== undefined) continue;
    targetIds.push(id);
  }

  console.log(
    `Berikar äkta verk för ${targetIds.length} personer som saknar P800 (redan cachade: ${Object.keys(cache.people).length})...`
  );

  const batches = chunk(targetIds, 200);
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i]!;
    const t0 = Date.now();
    const worksMap = await fetchReverseWorksBatch(batch);

    let filledInBatch = 0;
    for (const id of batch) {
      const p = raw.people[id]!;
      const tokens = extractNameTokens(p.labels);
      const allowCast = isCastEligible(p);
      const works = selectCleanWorks(worksMap.get(id) ?? [], tokens, 5, allowCast);
      cache.people[id] = works;
      if (works.length > 0) filledInBatch++;
    }

    cache.generatedAt = new Date().toISOString();
    writeJson(cacheFile, cache, false);

    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(`  [Batch ${i + 1}/${batches.length}] +${filledInBatch}/${batch.length} fick verk [${sec}s]`);
  }

  const totalEnriched = Object.values(cache.people).filter((list) => list.length > 0).length;
  console.log(`Klart! ${totalEnriched}/${Object.keys(cache.people).length} personer utan P800 har nu rena verk.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
