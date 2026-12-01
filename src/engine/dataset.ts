import type {
  EntityRef,
  Gender,
  HistDate,
  ImageInfo,
  LocalizedText,
  PeopleDataset,
  Person,
  Place,
  QuizCategory,
  Tier,
} from '../types/person.ts';
import { normalizeTier } from './filters.ts';

const THUMB_TEMPLATES = [
  {
    code: '0:',
    prefix: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/',
    suffix: '?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  },
  {
    code: '1:',
    prefix: 'https://upload.wikimedia.org/wikipedia/commons/',
    suffix: '?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail_unscaled',
  },
] as const;

export function compressThumbUrl(url: string): string {
  for (const tpl of THUMB_TEMPLATES) {
    if (url.startsWith(tpl.prefix) && url.endsWith(tpl.suffix)) {
      return tpl.code + url.slice(tpl.prefix.length, url.length - tpl.suffix.length);
    }
  }
  return url;
}

export function expandThumbUrl(encoded: string): string {
  for (const tpl of THUMB_TEMPLATES) {
    if (encoded.startsWith(tpl.code)) {
      return tpl.prefix + encoded.slice(tpl.code.length) + tpl.suffix;
    }
  }
  return encoded;
}

export interface CompactPlace {
  id: string;
  coord?: [number, number];
  country?: string;
}

export interface CompactImageInfo {
  thumb: string;
  artist?: string;
  license?: string;
}

export interface CompactPerson {
  id: string;
  name: LocalizedText;
  description: LocalizedText;
  gender?: Gender;
  birthDate: HistDate;
  deathDate: HistDate | null;
  birthPlace: CompactPlace | null;
  deathPlace: CompactPlace | null;
  sitelinks: number;
  tier: Tier;
  categories?: QuizCategory[];
  swedish?: boolean;
  occupations?: string[];
  citizenship?: string[];
  causeOfDeath?: string[];
  mannerOfDeath?: string[];
  notableWorks?: string[];
  image?: CompactImageInfo | null;
  wiki: LocalizedText;
  pageviews?: Record<string, number>;
}

export interface CompactPeopleDataset {
  version: 2;
  generatedAt: string;
  source: string;
  license: string;
  counts: Record<string, number>;
  refs: Record<string, LocalizedText>;
  people: CompactPerson[];
}

function roundCoord(coord: [number, number]): [number, number] {
  return [Math.round(coord[0] * 1e4) / 1e4, Math.round(coord[1] * 1e4) / 1e4];
}

export function encodeCompactDataset(dataset: PeopleDataset): CompactPeopleDataset {
  const refs: Record<string, LocalizedText> = {};

  const regRef = (r: EntityRef): string => {
    if (!refs[r.id]) refs[r.id] = r.name;
    return r.id;
  };

  const encodePlace = (p: Place | null): CompactPlace | null => {
    if (!p) return null;
    regRef(p);
    const out: CompactPlace = { id: p.id };
    if (p.coord) out.coord = roundCoord(p.coord);
    if (p.country) out.country = regRef(p.country);
    return out;
  };

  const encodeRefs = (list: EntityRef[]): string[] | undefined =>
    list.length > 0 ? list.map(regRef) : undefined;

  const compactPeople: CompactPerson[] = dataset.people.map((p) => {
    const cp: CompactPerson = {
      id: p.id,
      name: p.name,
      description: p.description,
      ...(p.gender ? { gender: p.gender } : {}),
      birthDate: p.birthDate,
      deathDate: p.deathDate,
      birthPlace: encodePlace(p.birthPlace),
      deathPlace: encodePlace(p.deathPlace),
      sitelinks: p.sitelinks,
      tier: p.tier,
      ...(p.categories && p.categories.length > 0 ? { categories: p.categories } : {}),
      ...(p.swedish ? { swedish: true } : {}),
      wiki: p.wiki,
    };

    const occs = encodeRefs(p.occupations);
    if (occs) cp.occupations = occs;
    const cits = encodeRefs(p.citizenship);
    if (cits) cp.citizenship = cits;
    const cod = encodeRefs(p.causeOfDeath);
    if (cod) cp.causeOfDeath = cod;
    const mod = encodeRefs(p.mannerOfDeath);
    if (mod) cp.mannerOfDeath = mod;
    const works = encodeRefs(p.notableWorks);
    if (works) cp.notableWorks = works;

    if (p.image) {
      cp.image = {
        thumb: compressThumbUrl(p.image.thumb),
        ...(p.image.artist ? { artist: p.image.artist } : {}),
        ...(p.image.license ? { license: p.image.license } : {}),
      };
    }

    if (p.pageviews) cp.pageviews = p.pageviews;
    return cp;
  });

  return {
    version: 2,
    generatedAt: dataset.generatedAt,
    source: dataset.source,
    license: dataset.license,
    counts: dataset.counts,
    refs,
    people: compactPeople,
  };
}

export function hydratePeopleDataset(raw: PeopleDataset | CompactPeopleDataset): PeopleDataset {
  if (raw.version === 1) {
    for (const p of raw.people) {
      p.tier = normalizeTier(p.tier as string);
    }
    return raw;
  }

  const compact = raw as CompactPeopleDataset;
  const refs = compact.refs ?? {};
  const expandRef = (id: string): EntityRef => ({ id, name: refs[id] ?? {} });
  const expandRefs = (ids?: string[]): EntityRef[] => (ids ? ids.map(expandRef) : []);
  const expandPlace = (cp: CompactPlace | null): Place | null => {
    if (!cp) return null;
    const place: Place = {
      id: cp.id,
      name: refs[cp.id] ?? {},
    };
    if (cp.coord) place.coord = cp.coord;
    if (cp.country) place.country = expandRef(cp.country);
    return place;
  };
  const expandImage = (img?: CompactImageInfo | null): ImageInfo | null => {
    if (!img) return null;
    return {
      thumb: expandThumbUrl(img.thumb),
      ...(img.artist ? { artist: img.artist } : {}),
      ...(img.license ? { license: img.license } : {}),
    };
  };

  const people: Person[] = compact.people.map((cp) => ({
    id: cp.id,
    name: cp.name,
    description: cp.description,
    ...(cp.gender ? { gender: cp.gender } : {}),
    birthDate: cp.birthDate,
    deathDate: cp.deathDate,
    birthPlace: expandPlace(cp.birthPlace),
    deathPlace: expandPlace(cp.deathPlace),
    sitelinks: cp.sitelinks,
    tier: normalizeTier(cp.tier as string),
    ...(cp.categories ? { categories: cp.categories } : {}),
    swedish: Boolean(cp.swedish),
    occupations: expandRefs(cp.occupations),
    citizenship: expandRefs(cp.citizenship),
    causeOfDeath: expandRefs(cp.causeOfDeath),
    mannerOfDeath: expandRefs(cp.mannerOfDeath),
    notableWorks: expandRefs(cp.notableWorks),
    image: expandImage(cp.image),
    wiki: cp.wiki,
    ...(cp.pageviews ? { pageviews: cp.pageviews } : {}),
  }));

  return {
    version: 2,
    generatedAt: compact.generatedAt,
    source: compact.source,
    license: compact.license,
    counts: compact.counts,
    people,
  };
}
