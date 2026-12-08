import { loc, type LocalizedText, type Person, type Tier } from '../types/person.ts';
import { determineTier, type FamiliarityLocale } from './classification.ts';
import {
  CANONICAL_COUNTRY_NAMES,
  COUNTRY_FLAGS,
  QUICK_COUNTRY_IDS,
  canonicalizeCountryId,
} from './countries.ts';

export { COUNTRY_FLAGS, QUICK_COUNTRY_IDS, canonicalizeCountryId };

export type LifeStatusOption = 'historical' | 'living';
export type CountryMatchMode = 'any' | 'citizenship' | 'birth' | 'death';

export interface GameFilters {
  tiers: Tier[];
  centuries: string[];
  lifeStatuses: LifeStatusOption[];
  countries: string[];
  countryMatchMode: CountryMatchMode;
  requireBothCoords: boolean;
}

export function filterPlayablePeople(people: Person[], filters: GameFilters): Person[] {
  return people.filter((p) => {
    if (!matchesTiers(p, filters.tiers)) return false;
    if (!matchesCenturies(p, filters.centuries)) return false;
    if (!matchesLifeStatuses(p, filters.lifeStatuses)) return false;
    if (!matchesCountries(p, filters.countries, filters.countryMatchMode)) return false;
    if (!p.birthPlace?.coord && !p.deathPlace?.coord) return false;
    if (filters.requireBothCoords && (!p.birthPlace?.coord || (!p.deathPlace?.coord && p.deathDate))) return false;
    return true;
  });
}

export interface CenturyOption {
  value: string;
  label: string;
  labelEn: string;
  shortLabel: string;
  shortLabelEn: string;
}

export const CENTURY_OPTIONS: CenturyOption[] = [
  { value: 'antiquity', label: 'Antiken & forntid (< 500)', labelEn: 'Antiquity (< 500)', shortLabel: '< 500', shortLabelEn: '< 500' },
  { value: 'early', label: '500–1200-talet', labelEn: '500–1200s', shortLabel: '500–1200', shortLabelEn: '500–1200' },
  { value: '1300', label: '1300-talet', labelEn: '1300s', shortLabel: '1300', shortLabelEn: '1300s' },
  { value: '1400', label: '1400-talet', labelEn: '1400s', shortLabel: '1400', shortLabelEn: '1400s' },
  { value: '1500', label: '1500-talet', labelEn: '1500s', shortLabel: '1500', shortLabelEn: '1500s' },
  { value: '1600', label: '1600-talet', labelEn: '1600s', shortLabel: '1600', shortLabelEn: '1600s' },
  { value: '1700', label: '1700-talet', labelEn: '1700s', shortLabel: '1700', shortLabelEn: '1700s' },
  { value: '1800', label: '1800-talet', labelEn: '1800s', shortLabel: '1800', shortLabelEn: '1800s' },
  { value: '1900', label: '1900-talet', labelEn: '1900s', shortLabel: '1900', shortLabelEn: '1900s' },
  { value: '2000', label: '2000-talet', labelEn: '2000s', shortLabel: '2000', shortLabelEn: '2000s' },
];

/**
 * 1. Spelläge (Historiska / Nu levande):
 * Flerval utan separat "Båda"-ruta. Minst ett alternativ hålls alltid aktivt.
 */
export function toggleLifeStatus(
  current: LifeStatusOption[],
  clicked: LifeStatusOption
): LifeStatusOption[] {
  const has = current.includes(clicked);
  if (has) {
    if (current.length <= 1) return current;
    return current.filter((s) => s !== clicked);
  }
  const next = [...current, clicked];
  const order: LifeStatusOption[] = ['historical', 'living'];
  return order.filter((s) => next.includes(s));
}

export function matchesLifeStatuses(person: Person, statuses: LifeStatusOption[]): boolean {
  if (statuses.length === 0 || (statuses.includes('historical') && statuses.includes('living'))) {
    return true;
  }
  if (statuses.includes('historical')) return !!person.deathDate;
  if (statuses.includes('living')) return !person.deathDate;
  return true;
}

/**
 * 2. Epok / Århundrade:
 * Flerval där en person matchar om ANTINGEN födelseår ELLER dödsår ligger i någon av de valda epokerna.
 * Exempel: Om 1400 och 1600 är valda matchar 1384–1456 (död på 1400-talet) och 1567–1604 (död på 1600-talet),
 * men INTE 1503–1578 (både född och död på 1500-talet).
 */
export function yearInCentury(year: number, century: string): boolean {
  if (century === 'all') return true;
  if (century === 'antiquity') return year < 500;
  if (century === 'early') return year >= 500 && year < 1300;
  const cNum = parseInt(century, 10);
  if (Number.isNaN(cNum)) return true;
  return year >= cNum && year < cNum + 100;
}

export function matchesPersonCentury(person: Person, century: string): boolean {
  if (century === 'all') return true;
  if (yearInCentury(person.birthDate.year, century)) return true;
  if (person.deathDate && yearInCentury(person.deathDate.year, century)) return true;
  return false;
}

export function matchesCenturies(person: Person, centuries: string[]): boolean {
  if (centuries.length === 0 || centuries.includes('all')) return true;
  return centuries.some((c) => matchesPersonCentury(person, c));
}

export function toggleCentury(current: string[], clicked: string): string[] {
  if (clicked === 'all') return [];
  const clean = current.filter((c) => c !== 'all');
  if (clean.includes(clicked)) {
    return clean.filter((c) => c !== clicked);
  }
  const next = [...clean, clicked];
  const order = CENTURY_OPTIONS.map((c) => c.value);
  return order.filter((c) => next.includes(c));
}

/**
 * 3. Svårighetsgrad (Lätt / Standard / Svår / Mycket svår):
 * Flerval utan separat "Alla"-knapp.
 * Om man utgår från startläget ['easy', 'standard'] och klickar på 'very_hard' markeras alla fyra,
 * varpå man kan avmarkera valfria nivåer.
 */
export const ALL_TIERS: Tier[] = ['easy', 'standard', 'hard', 'very_hard'];
export const DEFAULT_TIERS: Tier[] = ['easy', 'standard'];

export function normalizeTier(tier: string): Tier {
  if (tier === 'easy') return 'easy';
  if (tier === 'standard') return 'standard';
  if (tier === 'medium' || tier === 'hard') return 'hard';
  if (tier === 'very_hard') return 'very_hard';
  return 'standard';
}

export function normalizeTierList(tiers?: string[], legacySingle?: string): Tier[] {
  if (tiers && tiers.length > 0) {
    const mapped = new Set<Tier>(tiers.map(normalizeTier));
    const result = ALL_TIERS.filter((t) => mapped.has(t));
    if (result.length > 0) return result;
  }
  if (legacySingle === 'all') return [...ALL_TIERS];
  if (legacySingle === 'standard') return [...DEFAULT_TIERS];
  if (legacySingle) return [normalizeTier(legacySingle)];
  return [...DEFAULT_TIERS];
}

export function toggleTier(current: Tier[], clicked: Tier): Tier[] {
  const normalizedCurrent = normalizeTierList(current);
  const normalizedClicked = normalizeTier(clicked);
  const has = normalizedCurrent.includes(normalizedClicked);
  if (has) {
    if (normalizedCurrent.length <= 1) return normalizedCurrent;
    return normalizedCurrent.filter((t) => t !== normalizedClicked);
  }
  // Om man står på startvalet ['easy', 'standard'] och klickar på 'very_hard', markera alla fyra
  if (
    normalizedClicked === 'very_hard' &&
    normalizedCurrent.length === 2 &&
    normalizedCurrent[0] === 'easy' &&
    normalizedCurrent[1] === 'standard'
  ) {
    return [...ALL_TIERS];
  }
  const next = [...normalizedCurrent, normalizedClicked];
  return ALL_TIERS.filter((t) => next.includes(t));
}

export function matchesTiers(person: Person, tiers: Tier[], locale?: FamiliarityLocale): boolean {
  if (tiers.length === 0) return true;
  const normalizedTiers = tiers.map(normalizeTier);
  if (ALL_TIERS.every((t) => normalizedTiers.includes(t))) return true;
  const effectiveTier = locale ? determineTier(person, locale) : normalizeTier(person.tier);
  return normalizedTiers.includes(effectiveTier);
}

/**
 * 4. Länder (Countries):
 * Avgör vilka länder en person är kopplad till utifrån vald kopplingstyp:
 * - 'any': Medborgarskap ELLER född i landet ELLER död i landet
 * - 'citizenship': Medborgarskap (Wikidata P27, inkl. person.swedish för Q34)
 * - 'birth': Födelseortens land (birthPlace.country)
 * - 'death': Dödsortens land (deathPlace.country)
 */
export function getPersonCountryIds(person: Person, mode: CountryMatchMode = 'any'): Set<string> {
  const ids = new Set<string>();

  if (mode === 'any' || mode === 'citizenship') {
    if (person.swedish) ids.add('Q34');
    for (const c of person.citizenship || []) {
      ids.add(canonicalizeCountryId(c.id));
    }
  }

  if (mode === 'any' || mode === 'birth') {
    if (person.birthPlace?.country?.id) {
      ids.add(canonicalizeCountryId(person.birthPlace.country.id));
    }
  }

  if (mode === 'any' || mode === 'death') {
    if (person.deathPlace?.country?.id) {
      ids.add(canonicalizeCountryId(person.deathPlace.country.id));
    }
  }

  return ids;
}

export function matchesCountries(
  person: Person,
  selectedCountries: string[],
  mode: CountryMatchMode = 'any'
): boolean {
  if (selectedCountries.length === 0) return true;
  const personCountries = getPersonCountryIds(person, mode);
  return selectedCountries.some((cId) => personCountries.has(canonicalizeCountryId(cId)));
}

export function toggleCountry(current: string[], clicked: string): string[] {
  const canonical = canonicalizeCountryId(clicked);
  if (current.includes(canonical)) {
    return current.filter((c) => c !== canonical);
  }
  return [...current, canonical];
}

export interface CountryOption {
  id: string;
  label: string;
  flag: string;
  count: number;
}

export function extractAvailableCountries(
  people: Person[],
  lang: 'sv' | 'en',
  mode: CountryMatchMode = 'any'
): CountryOption[] {
  const map = new Map<string, { names: LocalizedText; count: number }>();

  // Samla etiketter från alla personers länder
  const rawNames = new Map<string, LocalizedText>();
  for (const p of people) {
    for (const c of p.citizenship || []) {
      if (!rawNames.has(c.id)) rawNames.set(c.id, c.name);
    }
    if (p.birthPlace?.country) {
      const c = p.birthPlace.country;
      if (!rawNames.has(c.id)) rawNames.set(c.id, c.name);
    }
    if (p.deathPlace?.country) {
      const c = p.deathPlace.country;
      if (!rawNames.has(c.id)) rawNames.set(c.id, c.name);
    }
  }

  for (const p of people) {
    const ids = getPersonCountryIds(p, mode);
    for (const id of ids) {
      if (id === 'Q223050') continue; // hoppa över "statslöshet"
      const existing = map.get(id);
      if (existing) {
        existing.count++;
      } else {
        const names = CANONICAL_COUNTRY_NAMES[id] ?? rawNames.get(id) ?? { sv: id, en: id };
        map.set(id, { names, count: 1 });
      }
    }
  }

  const list: CountryOption[] = [];
  for (const [id, data] of map.entries()) {
    const label = loc(data.names, lang, id);
    list.push({
      id,
      label,
      flag: COUNTRY_FLAGS[id] ?? '🌍',
      count: data.count,
    });
  }

  return list.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, lang));
}
