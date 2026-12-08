/**
 * Steg 4: Bygg den färdiga databasen som spelet läser.
 *
 * In:  data/selection.json, data/cache/entities.json, data/cache/media.json, data/overrides.json
 * Ut:  public/data/people.json  (kompakt, laddas av spelet)
 *      data/report.json         (statistik + datakvalitetsproblem)
 */
import { join } from 'node:path';
import { config } from './config.ts';
import { cleanDescription } from './lib/clean.ts';
import { bestDate } from './lib/dates.ts';
import { CACHE_DIR, DATA_DIR, PUBLIC_DATA_DIR, readJson, readJsonIfExists, writeJson } from './lib/util.ts';
import { pickImage } from './03-media.ts';
import type { PageviewsCache } from './03b-pageviews.ts';
import type { WorksEnrichedCache } from './02b-works.ts';
import type { Overrides, Selection } from './01-candidates.ts';
import type { RawClaim, RawEntities, Texts } from './02-entities.ts';
import type { EntityRef, Gender, ImageInfo, LocalizedText, PeopleDataset, Person, Place, Tier } from '../src/types/person.ts';
import { determineTier, classifyCategories } from '../src/engine/classification.ts';
import { encodeCompactDataset } from '../src/engine/dataset.ts';

interface PlaceOverridesFile {
  labels: Record<string, LocalizedText>;
  coords: Record<string, [number, number]>;
}

const GENDERS: Record<string, Gender> = { Q6581097: 'male', Q6581072: 'female' };
const SWEDISH = new Set<string>(config.swedishCountries);

/** sv/en med fallback till språkneutral "mul"-etikett. */
function localize(t: Texts): LocalizedText {
  const out: LocalizedText = {};
  const sv = t.sv ?? t.mul;
  const en = t.en ?? t.mul;
  if (sv) out.sv = sv;
  if (en) out.en = en;
  return out;
}

const hasText = (t: LocalizedText) => !!(t.sv || t.en);

/** Preferred-rankade värden först, därefter övriga i källans ordning. */
const ordered = (claims: RawClaim[] | undefined) =>
  [...(claims ?? [])].sort((a, b) => (a.rank === b.rank ? 0 : a.rank === 'preferred' ? -1 : 1));

function deepMerge<T>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch)) {
    const cur = out[k];
    out[k] = cur && typeof cur === 'object' && !Array.isArray(cur) && v && typeof v === 'object' && !Array.isArray(v)
      ? deepMerge(cur, v)
      : v;
  }
  return out as T;
}

function main() {
  const selection = readJson<Selection>(join(DATA_DIR, 'selection.json'));
  const raw = readJson<RawEntities>(join(CACHE_DIR, 'entities.json'));
  const media = readJsonIfExists<Record<string, ImageInfo | null>>(join(CACHE_DIR, 'media.json'), {});
  const pageviews = readJsonIfExists<PageviewsCache>(join(CACHE_DIR, 'pageviews.json'), {});
  const worksEnriched = readJsonIfExists<WorksEnrichedCache>(join(CACHE_DIR, 'works-enriched.json'), {
    generatedAt: '',
    people: {},
  });
  const overrides = readJson<Overrides>(join(DATA_DIR, 'overrides.json'));
  const candidates = readJson<{ id: string; sitelinks: number }[]>(join(CACHE_DIR, 'candidates.json'));
  const sitelinks = new Map(candidates.map((c) => [c.id, c.sitelinks]));

  const ref = (id: string): EntityRef | null => {
    const r = raw.refs[id];
    const name = r ? localize(r.labels) : {};
    return hasText(name) ? { id, name } : null;
  };
  const refs = (claims: RawClaim[] | undefined, max = 99) =>
    ordered(claims).map((c) => ref(c.value)).filter((r): r is EntityRef => !!r).slice(0, max);

  const placeOverrides = readJson<PlaceOverridesFile>(join(DATA_DIR, 'place-overrides.json'));
  const PLACE_LABEL_OVERRIDES = placeOverrides.labels;
  const PLACE_COORD_FALLBACKS = placeOverrides.coords;

  const BUILDING_OR_SPOILER_RE =
    /birthplace|birth house|birthsite|födelsehus|historic site|national monument|sterbehaus|maison natale|homestead|memorial|house museum|bunker|compound|ashram|bhawan|haveli|hammarby|smriti|nursing center|family home|little white house|hospital|sjukhus|lasarett|medical center|clinic|clinique|maternity|infirmary|sanatorium|hospice|församling|parish|\broad\b|\bstreet\b/i;

  const place = (claims: RawClaim[] | undefined, personName: LocalizedText): Place | null => {
    if (!claims || claims.length === 0) return null;
    const pTokens = [personName.sv, personName.en]
      .filter(Boolean)
      .flatMap((n) =>
        n!
          .toLowerCase()
          .replace(/[^a-zåäöéèüñç\s-]/gi, '')
          .split(/[\s-]+/)
          .filter((w) => w.length >= 4 && !['från', 'store', 'äldre', 'yngre', 'helige', 'saint'].includes(w))
      );

    // Rangordna kandidater: föredra riktiga städer/orter framför sjukhus, födelsehus och platser med personens eget namn
    const scored = ordered(claims)
      .map((c, idx) => {
        if (c.value === 'Q24238356') return null; // "okänd" / "unknown" som platsentitet
        const base = ref(c.value);
        if (!base) return null;
        const r = raw.refs[c.value]!;
        const hasCoord = !!(r.coord || PLACE_COORD_FALLBACKS[c.value]);
        const combined = `${base.name.sv ?? ''} ${base.name.en ?? ''}`.toLowerCase();
        let score = idx === 0 ? 10 : 0;
        if (hasCoord) score += 25;
        if (base.name.sv) score += 15;
        if (BUILDING_OR_SPOILER_RE.test(combined)) score -= 100;
        if (pTokens.some((w) => combined.includes(w))) score -= 120;
        return { claim: c, base, r, score };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.score - a.score);

    const best = scored[0];
    if (!best) return null;
    const overrideName = PLACE_LABEL_OVERRIDES[best.claim.value];
    const p: Place = {
      id: best.claim.value,
      name: overrideName ? { ...best.base.name, ...overrideName } : best.base.name,
    };
    const coord = best.r.coord ?? PLACE_COORD_FALLBACKS[best.claim.value];
    if (coord) p.coord = coord;
    const country = best.r.country ? ref(best.r.country) : null;
    if (country) p.country = country;
    return p;
  };

  const people: Person[] = [];
  const problems: Record<string, string[]> = {};
  const note = (kind: string, id: string) => (problems[kind] ??= []).push(id);

  for (const { id } of selection.people) {
    const r = raw.people[id];
    if (!r) { note('saknar data', id); continue; }

    const birthDate = bestDate(r.dates.P569);
    if (!birthDate) { note('uteslutna: osäkert födelsedatum', id); continue; }
    const deathDate = bestDate(r.dates.P570);
    if (!deathDate && (r.dates.P570.length > 0 || birthDate.year <= config.livingBornAfter)) {
      note('uteslutna: osäkert dödsdatum', id);
      continue;
    }
    if (deathDate && deathDate.year < birthDate.year) { note('uteslutna: död före födsel', id); continue; }

    const name = localize(r.labels);
    if (!name.sv && r.wiki.sv) name.sv = r.wiki.sv.replace(/ \(.*\)$/, '');
    if (!name.en && r.wiki.en) name.en = r.wiki.en.replace(/ \(.*\)$/, '');
    if (!hasText(name)) { note('uteslutna: namn saknas', id); continue; }

    const description: LocalizedText = {};
    const dsv = cleanDescription(r.descriptions.sv, name);
    const den = cleanDescription(r.descriptions.en, name);
    if (dsv) description.sv = dsv;
    if (den) description.en = den;

    const citizenship = refs(r.claims.P27).filter((c) => c.id !== 'Q223050'); // filtrera bort "statslöshet"
    const imageFile = pickImage(r.claims.P18);
    const genderId = ordered(r.claims.P21)[0]?.value;
    const birthPlaceObj = place(r.claims.P19, name);
    const deathPlaceObj = deathDate ? place(r.claims.P20, name) : null;
    const isSwedish = citizenship.some((c) => SWEDISH.has(c.id));
    const personViews = pageviews[id];

    const personSitelinks = r.sitelinksCount ?? sitelinks.get(id) ?? 0;

    let person: Person = {
      id,
      name,
      description,
      gender: genderId ? (GENDERS[genderId] ?? 'other') : undefined,
      birthDate,
      deathDate,
      birthPlace: birthPlaceObj,
      deathPlace: deathPlaceObj,
      sitelinks: personSitelinks,
      tier: 'hard',
      categories: classifyCategories({
        occupations: refs(r.claims.P106, 6),
        description,
      }),
      swedish: isSwedish,
      occupations: refs(r.claims.P106, 6),
      citizenship,
      causeOfDeath: refs(r.claims.P509, 3),
      mannerOfDeath: refs(r.claims.P1196, 2),
      notableWorks: (() => {
        const cap = (s?: string) => {
          if (!s) return s;
          const t = s.trim();
          if (!t || /^[a-z][A-Z]/.test(t)) return t;
          const first = t[0]!;
          return first === first.toLowerCase() && first !== first.toUpperCase()
            ? first.toUpperCase() + t.slice(1)
            : t;
        };
        const direct = refs(r.claims.P800, 6);
        const rawList = direct.length > 0 ? direct : (worksEnriched.people[id] ?? []).slice(0, 6);
        return rawList.map((w) => ({
          id: w.id,
          name: {
            ...(w.name.sv ? { sv: cap(w.name.sv) } : {}),
            ...(w.name.en ? { en: cap(w.name.en) } : {}),
          },
        }));
      })(),
      image: imageFile ? (media[imageFile] ?? null) : null,
      wiki: { ...(r.wiki.sv ? { sv: r.wiki.sv } : {}), ...(r.wiki.en ? { en: r.wiki.en } : {}) },
      ...(personViews ? { pageviews: personViews } : {}),
    };
    if (overrides.patches[id]) person = deepMerge(person, overrides.patches[id]);
    person.tier = determineTier({
      sitelinks: person.sitelinks,
      swedish: person.swedish,
      citizenship: person.citizenship,
      birthPlace: person.birthPlace,
      deathPlace: person.deathPlace,
      birthDate: person.birthDate,
      deathDate: person.deathDate,
      pageviews: person.pageviews,
    });

    if (!name.sv) note('info: svenskt namn saknas', id);
    if (!description.sv) note('info: svensk beskrivning saknas', id);
    if (!person.birthPlace) note('info: födelseort saknas', id);
    if (person.deathDate && !person.deathPlace) note('info: dödsort saknas', id);
    if (!person.image) note('info: bild saknas', id);
    if (!person.occupations.length) note('info: yrke saknas', id);
    people.push(person);
  }

  people.sort((a, b) => b.sitelinks - a.sitelinks);
  const counts: Record<string, number> = {
    total: people.length,
    easy: people.filter((p) => p.tier === 'easy').length,
    standard: people.filter((p) => p.tier === 'standard').length,
    hard: people.filter((p) => p.tier === 'hard').length,
    very_hard: people.filter((p) => p.tier === 'very_hard').length,
    swedish: people.filter((p) => p.swedish).length,
    living: people.filter((p) => !p.deathDate).length,
    withImage: people.filter((p) => p.image).length,
  };
  const dataset: PeopleDataset = {
    version: 1,
    generatedAt: new Date().toISOString(),
    source: 'Wikidata (https://www.wikidata.org), via QLever',
    license: 'Data: CC0 1.0 (Wikidata). Bilder: Wikimedia Commons, licens per bild (se image.license/artist).',
    counts,
    people,
  };
  writeJson(join(PUBLIC_DATA_DIR, 'people.json'), encodeCompactDataset(dataset), false);
  const personTiers: Record<string, Tier> = Object.fromEntries(people.map((p) => [p.id, p.tier]));
  writeJson(join(PUBLIC_DATA_DIR, 'person-tiers.json'), personTiers, false);

  const perCentury: Record<string, Record<Tier, number>> = {};
  for (const p of people) {
    const c = String(Math.floor(p.birthDate.year / 100) * 100);
    (perCentury[c] ??= { easy: 0, standard: 0, hard: 0, very_hard: 0 })[p.tier]++;
  }
  writeJson(join(DATA_DIR, 'report.json'), {
    generatedAt: dataset.generatedAt,
    counts,
    perCentury,
    problemCounts: Object.fromEntries(Object.entries(problems).map(([k, v]) => [k, v.length])),
    problems,
  });

  console.log('Antal:', counts);
  console.log('Per sekel (födelse):', perCentury);
  console.log('Problem:', Object.fromEntries(Object.entries(problems).map(([k, v]) => [k, v.length])));
  console.log('Klart: public/data/people.json, public/data/person-tiers.json, data/report.json');
}

main();
