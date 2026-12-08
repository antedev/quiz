import { loc, type HistDate, type Lang, type Person, type Place } from '../types/person.ts';
import { computeKandisScore, type FamiliarityLocale } from './classification.ts';

export interface ContemporaryMatch {
  person: Person;
  relationship: string; // t.ex. "Levde samtidigt som X. När vår person föddes var X ca 45 år gammal."
}

/**
 * Escapar HTML-specialtecken för säker interpolering i råa HTML-strängar (t.ex. Leaflet L.divIcon).
 */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const NOBLE_PARTICLES = new Set([
  'von',
  'van',
  'af',
  'de',
  'da',
  'di',
  'del',
  'della',
  'du',
  'la',
  'le',
  'el',
  'al',
  'bin',
  'ibn',
  'den',
  'der',
  'ten',
  'ter',
  'zu',
  'dos',
  'das',
]);

/**
 * Tar fram initialer (endast förnamn och efternamn, utan bokstavslängd).
 * Rensar bort kungliga landssuffix ("av Frankrike"), epitet ("den store"),
 * romerska siffror ("XIV") och adelspartiklar ("von", "van", "da").
 */
export function getPersonInitials(
  person: Pick<Person, 'name'>,
  lang: Lang
): { initials: string; isSingleName: boolean } {
  const raw = loc(person.name, lang, '').trim();
  if (!raw) return { initials: '?', isSingleName: true };

  let s = raw
    .replace(/\s*\([^)]*\)/g, ' ')
    .replace(/\s+(?:av|of)\s+.+$/i, '')
    .replace(
      /\s+(?:den\s+(?:store|stora|yngre|äldre|helige|heliga|gode|vise|förskräcklige|djärve|vackre)|the\s+(?:great|elder|younger|terrible|bold|fair|wise|good|conqueror|confessor|magnificent|pious|silent))$/i,
      ''
    )
    .replace(
      /^(?:sankt|sankta|saint|st\.?|helige|heliga|påve|pope|drottning|kung|kejsare|prins|prinsessa|king|queen|emperor|prince|princess|sir|lord|lady)\s+/i,
      ''
    )
    .trim();

  const rawTokens = s
    .split(/\s+/)
    .map((t) => t.replace(/^[.,'"«»]+|[.,'"«»]+$/g, ''))
    .filter((t) => t.length > 0 && !/^[IVX]+$/.test(t));

  const withoutParticles = rawTokens.filter((t) => !NOBLE_PARTICLES.has(t.toLowerCase()));
  const tokens = withoutParticles.length > 0 ? withoutParticles : rawTokens;

  if (tokens.length === 0) return { initials: '?', isSingleName: true };

  const firstChar = (word: string) => {
    const m = /[a-zåäöæøéèêëáàâäíìîïóòôöúùûüýÿñçčšžłńśźżA-ZÅÄÖÆØÉÈÊËÁÀÂÄÍÌÎÏÓÒÔÖÚÙÛÜÝŸÑÇČŠŽŁŃŚŹŻ0-9]/.exec(word);
    return (m ? m[0] : word[0] ?? '?').toUpperCase();
  };

  if (tokens.length === 1) {
    return { initials: `${firstChar(tokens[0]!)}.`, isSingleName: true };
  }

  return {
    initials: `${firstChar(tokens[0]!)}. ${firstChar(tokens[tokens.length - 1]!)}.`,
    isSingleName: false,
  };
}

const SOVEREIGN_OR_COMMON_PLACES = new Set([
  'sverige',
  'sweden',
  'danmark',
  'denmark',
  'norge',
  'norway',
  'frankrike',
  'france',
  'england',
  'storbritannien',
  'spanien',
  'spain',
  'portugal',
  'italien',
  'italy',
  'tyskland',
  'germany',
  'ryssland',
  'russia',
  'österrike',
  'austria',
  'polen',
  'poland',
  'ungern',
  'hungary',
  'grekland',
  'greece',
  'egypten',
  'egypt',
  'moskva',
  'moscow',
  'konstantinopel',
  'constantinople',
  'parma',
  'orléans',
  'orleans',
]);

/**
 * Returnerar ortsnamnet för visning på kartan/HUD.
 * Under pågående gissning (!isRevealed) maskeras ortsnamn som innehåller personens eget namn
 * eller toponymiska epitet (t.ex. "Vinci" för Leonardo da Vinci, "Rotterdam" för Erasmus av Rotterdam,
 * "Assisi" för Franciskus av Assisi, "Berings ö" för Vitus Bering) så att nålen visar var på kartan
 * händelsen skedde utan att avslöja namnet i klartext.
 */
export function getSafePlaceName(
  place: Place | null | undefined,
  person: Person,
  lang: Lang = 'sv',
  isRevealed = false,
  fallback = ''
): string {
  const isSv = lang === 'sv';
  const defaultFallback = fallback || (isSv ? 'Okänd ort' : 'Unknown');
  if (!place) return defaultFallback;

  const rawName = loc(place.name, lang, defaultFallback);
  if (isRevealed || !rawName) return rawName;

  const lowerPlace = rawName.toLowerCase();
  const nameTokens = [person.name.sv, person.name.en]
    .filter(Boolean)
    .flatMap((n) =>
      n!
        .toLowerCase()
        .replace(/[^a-zåäöéèüñç\s-]/gi, '')
        .split(/[\s-]+/)
        .filter(
          (w) =>
            w.length >= 4 &&
            !['från', 'store', 'äldre', 'yngre', 'helige', 'saint', 'markis', 'earl', 'hertig'].includes(w) &&
            !SOVEREIGN_OR_COMMON_PLACES.has(w)
        )
    );

  const hasNameLeak = nameTokens.some((token) => lowerPlace.includes(token));
  const hasMonumentLeak = /birthplace|birth house|födelsehus|sterbehaus|maison natale/i.test(rawName);

  if (hasNameLeak || hasMonumentLeak) {
    const countryName = loc(place.country?.name, lang, '') || loc(person.citizenship?.[0]?.name, lang, '');
    if (countryName && !nameTokens.some((t) => countryName.toLowerCase().includes(t))) {
      return isSv ? `Ort i ${countryName}` : `Place in ${countryName}`;
    }
    return isSv ? 'Hemlig ort' : 'Secret place';
  }

  return rawName;
}

/** Formaterar ett historiskt datum för spelaren (år eller fullt datum om känd dag). */
export function formatDate(d: HistDate | null, lang: 'sv' | 'en' = 'sv'): string {
  if (!d) return lang === 'sv' ? 'nu levande' : 'alive today';
  if (d.year < 0) {
    return `${Math.abs(d.year)} ${lang === 'sv' ? 'f.Kr.' : 'BC'}`;
  }
  if (d.precision === 'year') {
    return `${d.year}`;
  }
  const dateObj = new Date(d.iso);
  if (isNaN(dateObj.getTime())) return `${d.year}`;
  const locale = lang === 'sv' ? 'sv-SE' : 'en-US';
  return dateObj.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: d.precision === 'day' ? 'numeric' : undefined,
  });
}

/**
 * Hittar 1–3 samtida kända personer ("tidskompisar") vars liv överlappade med målet.
 */
export function findContemporaries(
  target: Person,
  pool: Person[],
  maxCount = 2,
  lang: 'sv' | 'en' = 'sv'
): ContemporaryMatch[] {
  const tBirth = target.birthDate.year;
  const tDeath = target.deathDate?.year ?? new Date().getFullYear();

  // Filtrera fram personer som levde samtidigt och har hög sitelinks-rankning
  const candidates = pool.filter((p) => {
    if (p.id === target.id) return false;
    const pBirth = p.birthDate.year;
    const pDeath = p.deathDate?.year ?? new Date().getFullYear();
    // Överlappar de i minst 15 år?
    const overlapStart = Math.max(tBirth, pBirth);
    const overlapEnd = Math.min(tDeath, pDeath);
    return overlapEnd - overlapStart >= 15;
  });

  // Sortera efter generaliserat kändisskapsindex (förberäknat utanför .sort())
  const locale: FamiliarityLocale = lang === 'sv' ? { lang: 'sv', country: 'Q34' } : { lang: 'en', country: 'Q30' };
  const scored = candidates.map((p) => ({ person: p, score: computeKandisScore(p, locale) }));
  scored.sort((a, b) => b.score - a.score || b.person.sitelinks - a.person.sitelinks);

  const selected = scored.slice(0, maxCount).map((entry) => entry.person);

  return selected.map((p) => {
    const pName = loc(p.name, lang, lang === 'sv' ? 'En samtida gestalt' : 'A contemporary figure');
    const pBirth = p.birthDate.year;
    const pDeath = p.deathDate?.year ?? new Date().getFullYear();

    let relationship = '';
    if (lang === 'sv') {
      if (tBirth > pBirth && tBirth < pDeath) {
        const pAgeAtTargetBirth = tBirth - pBirth;
        relationship = `Levde samtidigt som ${pName}. När personen föddes var ${pName} ca ${pAgeAtTargetBirth} år gammal.`;
      } else if (pBirth > tBirth && pBirth < tDeath) {
        const targetAgeAtPBirth = pBirth - tBirth;
        relationship = `Levde samtidigt som ${pName} och var ca ${targetAgeAtPBirth} år gammal när ${pName} föddes.`;
      } else {
        relationship = `Levde under samma epok som ${pName} (${pBirth}–${p.deathDate ? pDeath : 'nu'}).`;
      }
    } else {
      if (tBirth > pBirth && tBirth < pDeath) {
        const pAgeAtTargetBirth = tBirth - pBirth;
        relationship = `Lived at the same time as ${pName}. When this person was born, ${pName} was about ${pAgeAtTargetBirth} years old.`;
      } else if (pBirth > tBirth && pBirth < tDeath) {
        const targetAgeAtPBirth = pBirth - tBirth;
        relationship = `Lived at the same time as ${pName} and was about ${targetAgeAtPBirth} years old when ${pName} was born.`;
      } else {
        relationship = `Lived during the same era as ${pName} (${pBirth}–${p.deathDate ? pDeath : 'now'}).`;
      }
    }

    return { person: p, relationship };
  });
}
