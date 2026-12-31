/**
 * Polymorf fråge- och batterimodell (`QuizPack`) för det samordnade Live-systemet (/live).
 *
 * Delas mellan klienten (src/) och API-servern (server/).
 * Kompatibel med Node 22 --experimental-strip-types (inga enums eller parameter properties).
 */

import {
  DEFAULT_PORTRAIT_STEP_SECONDS,
  MAX_TRUE_FALSE_POINTS,
  MIN_TRUE_FALSE_POINTS,
  buildDefaultIntro,
  type IntroTarget,
  type MatchPairItem,
  type MatchPublicWork,
  type TrueFalseStyle,
} from './partyMechanics.ts';
import type { MusicTrack } from './musicQuiz.ts';

export type LiveItemKind = 'intro' | 'geo' | 'music' | 'confidence' | 'portrait' | 'match' | 'true_false';

export interface IntroQuizItem {
  id: string;
  kind: 'intro';
  introFor: IntroTarget;
  eyebrow?: string;
  title: string;
  body: string;
  bullets?: string[];
  backgroundUrl?: string;
}

export interface GeoQuizItem {
  id: string;
  kind: 'geo';
  personId: string;
  isLiving?: boolean;
  roundDurationSeconds?: number;
  isTest?: boolean;
}

export interface MusicQuizItem extends MusicTrack {
  kind: 'music';
}

export interface ConfidenceQuizItem {
  id: string;
  kind: 'confidence';
  prompt: string;
  unit: string;
  answer: number;
  hint?: string;
  explanation?: string;
  allowNegative?: boolean;
  timeLimitSec?: number | null;
  isTest?: boolean;
}

export interface PortraitQuizItem {
  id: string;
  kind: 'portrait';
  personId?: string;
  name: string;
  aliases: string[];
  lifespan: string;
  memorialLabel?: string;
  imageUrl: string;
  clues: [string, string, string];
  summary: string;
  stepDurationSec?: number | null;
  isTest?: boolean;
}

export interface MatchQuizItem {
  id: string;
  kind: 'match';
  title: string;
  subtitle: string;
  pairs: MatchPairItem[];
  distractors?: MatchPublicWork[];
  timeLimitSec?: number | null;
  isTest?: boolean;
}

export interface TrueFalseQuizItem {
  id: string;
  kind: 'true_false';
  statement: string;
  style?: TrueFalseStyle;
  attribution?: string;
  answer: boolean;
  explanation?: string;
  points?: number;
  timeLimitSec?: number | null;
  isTest?: boolean;
}

export type LiveQuizItem =
  | IntroQuizItem
  | GeoQuizItem
  | MusicQuizItem
  | ConfidenceQuizItem
  | PortraitQuizItem
  | MatchQuizItem
  | TrueFalseQuizItem;

export interface QuizPack {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  source: 'builtin' | 'custom';
  extraSearchNames?: string[];
  items: LiveQuizItem[];
  createdAt: string;
  updatedAt: string;
}

export interface QuizPackSummary {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  source: 'builtin' | 'custom';
  totalQuestions: number;
  testQuestions?: number;
  countsByKind: Partial<Record<LiveItemKind, number>>;
  updatedAt: string;
}

export const MAX_PACK_ITEMS = 80;
export const MAX_PACK_NAME_LENGTH = 80;
export const MAX_PACK_SUBTITLE_LENGTH = 160;
export const MAX_PACK_DESCRIPTION_LENGTH = 400;
export const MAX_EXTRA_SEARCH_NAMES = 60;

const PERSON_ID_RE = /^Q\d{1,12}$/;
const PACK_ID_RE = /^[a-zA-Z0-9_-]{2,64}$/;

export function isValidPackId(raw: unknown): raw is string {
  return typeof raw === 'string' && PACK_ID_RE.test(raw);
}

function cleanStr(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function cleanMultiline(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function cleanUrl(raw: unknown, maxLen = 400): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, maxLen);
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  return '';
}

function cleanOptionalTimeLimit(raw: unknown, min = 5, max = 600): number | null | undefined {
  if (raw === null) return null;
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function makeItemId(raw: unknown, fallbackPrefix: string, index: number): string {
  const s = typeof raw === 'string' ? raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) : '';
  return s || `${fallbackPrefix}-${String(index + 1).padStart(2, '0')}`;
}

export function getQuizItemLabel(item: LiveQuizItem): string {
  switch (item.kind) {
    case 'intro':
      return item.title;
    case 'geo':
      return item.personId;
    case 'music':
      return `${item.artist} – ${item.title}`;
    case 'confidence':
      return item.prompt.length > 64 ? `${item.prompt.slice(0, 61).trimEnd()}…` : item.prompt;
    case 'portrait':
      return item.name;
    case 'match':
      return item.title;
    case 'true_false': {
      const compact = item.statement.replace(/\s+/g, ' ').trim();
      const text = compact.length > 64 ? `${compact.slice(0, 61).trimEnd()}…` : compact;
      return item.style === 'quote' && text ? `“${text}”` : text;
    }
  }
}

export function getQuizItemKindLabel(kind: LiveItemKind, lang: 'sv' | 'en' = 'sv'): string {
  const isSv = lang === 'sv';
  switch (kind) {
    case 'intro':
      return isSv ? 'Startsida' : 'Intro';
    case 'geo':
      return 'Livslinjen';
    case 'music':
      return isSv ? 'Musikquiz' : 'Music Quiz';
    case 'confidence':
      return isSv ? 'Intervallgissning' : 'Confidence Interval';
    case 'portrait':
      return isSv ? 'Vem är det?' : 'Who is it?';
    case 'match':
      return isSv ? 'Para ihop' : 'Match Up';
    case 'true_false':
      return isSv ? 'Sant eller falskt' : 'True or False';
  }
}

export function summarizeQuizPack(pack: QuizPack): QuizPackSummary {
  const countsByKind: Partial<Record<LiveItemKind, number>> = {};
  let totalQuestions = 0;
  let testQuestions = 0;
  for (const item of pack.items) {
    countsByKind[item.kind] = (countsByKind[item.kind] ?? 0) + 1;
    if (item.kind !== 'intro') {
      if (item.isTest) testQuestions += 1;
      else totalQuestions += 1;
    }
  }
  return {
    id: pack.id,
    name: pack.name,
    subtitle: pack.subtitle,
    description: pack.description,
    source: pack.source,
    totalQuestions,
    ...(testQuestions > 0 ? { testQuestions } : {}),
    countsByKind,
    updatedAt: pack.updatedAt,
  };
}

/**
 * Infogar automatiskt en quiz-startsida först (om ingen finns) samt en sektions-startsida
 * före varje nytt sammanhängande block av en frågetyp som saknar en föregående intro-sida.
 */
export function insertSectionIntros(
  items: LiveQuizItem[],
  quizTitle?: string,
  lang: 'sv' | 'en' = 'sv'
): LiveQuizItem[] {
  const out: LiveQuizItem[] = [];
  const usedIds = new Set(items.map((i) => i.id));
  const nextId = (prefix: string) => {
    let n = 1;
    while (usedIds.has(`${prefix}-${n}`)) n += 1;
    const id = `${prefix}-${n}`;
    usedIds.add(id);
    return id;
  };

  const hasQuizIntro = items.some((i) => i.kind === 'intro' && i.introFor === 'quiz');
  if (!hasQuizIntro && items.length > 0) {
    const def = buildDefaultIntro('quiz', lang, quizTitle);
    out.push({
      id: nextId('intro-quiz'),
      kind: 'intro',
      introFor: 'quiz',
      eyebrow: def.eyebrow,
      title: def.title,
      body: def.body,
      bullets: [...def.bullets],
    });
  }

  let prevQuestionKind: Exclude<LiveItemKind, 'intro'> | null = null;
  let lastWasIntroFor: IntroTarget | null = null;

  for (const item of items) {
    if (item.kind === 'intro') {
      out.push(item);
      lastWasIntroFor = item.introFor;
      continue;
    }

    if (item.kind !== prevQuestionKind && lastWasIntroFor !== item.kind) {
      const def = buildDefaultIntro(item.kind, lang);
      out.push({
        id: nextId(`intro-${item.kind}`),
        kind: 'intro',
        introFor: item.kind,
        eyebrow: def.eyebrow,
        title: def.title,
        body: def.body,
        bullets: [...def.bullets],
      });
    }

    out.push(item);
    prevQuestionKind = item.kind;
    lastWasIntroFor = null;
  }

  return out;
}

const VALID_INTRO_TARGETS = new Set<IntroTarget>([
  'quiz',
  'geo',
  'music',
  'confidence',
  'portrait',
  'match',
  'true_false',
  'custom',
]);

export function validateQuizItems(
  rawItems: unknown,
  options: { knownPersonIds?: Set<string>; maxItems?: number } = {}
): { ok: true; value: LiveQuizItem[] } | { ok: false; error: string } {
  const maxItems = options.maxItems ?? MAX_PACK_ITEMS;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, error: 'items must be a non-empty array' };
  }
  if (rawItems.length > maxItems) {
    return { ok: false, error: `At most ${maxItems} items are allowed` };
  }

  const out: LiveQuizItem[] = [];
  const usedIds = new Set<string>();

  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i] as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: `Item ${i + 1} must be an object` };
    }
    const kind = raw.kind;
    let id = makeItemId(raw.id, typeof kind === 'string' ? kind : 'item', i);
    while (usedIds.has(id)) {
      id = `${id}-${i + 1}`.slice(0, 48);
    }
    usedIds.add(id);

    if (kind === 'intro') {
      const introForRaw = typeof raw.introFor === 'string' ? raw.introFor : 'custom';
      const introFor: IntroTarget = VALID_INTRO_TARGETS.has(introForRaw as IntroTarget)
        ? (introForRaw as IntroTarget)
        : 'custom';
      const title = cleanStr(raw.title, 120);
      if (!title) return { ok: false, error: `Intro item ${i + 1} requires a title` };
      const body = cleanMultiline(raw.body, 600);
      const eyebrow = cleanStr(raw.eyebrow, 60);
      const backgroundUrl = cleanUrl(raw.backgroundUrl, 800) || undefined;
      const bullets = Array.isArray(raw.bullets)
        ? raw.bullets
            .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
            .map((b) => cleanStr(b, 180))
            .slice(0, 6)
        : undefined;
      out.push({
        id,
        kind: 'intro',
        introFor,
        ...(eyebrow ? { eyebrow } : {}),
        title,
        body,
        ...(bullets && bullets.length > 0 ? { bullets } : {}),
        ...(backgroundUrl ? { backgroundUrl } : {}),
      });
      continue;
    }

    if (kind === 'geo') {
      const personId = typeof raw.personId === 'string' ? raw.personId.trim() : '';
      if (!PERSON_ID_RE.test(personId)) {
        return { ok: false, error: `Geo item ${i + 1} has invalid personId: ${personId}` };
      }
      if (options.knownPersonIds && !options.knownPersonIds.has(personId)) {
        return { ok: false, error: `Geo item ${i + 1} references unknown personId: ${personId}` };
      }
      const roundDurationSeconds = cleanOptionalTimeLimit(raw.roundDurationSeconds, 15, 600);
      out.push({
        id,
        kind: 'geo',
        personId,
        ...(raw.isLiving === true ? { isLiving: true } : {}),
        ...(typeof roundDurationSeconds === 'number' ? { roundDurationSeconds } : {}),
        ...(raw.isTest === true ? { isTest: true } : {}),
      });
      continue;
    }

    if (kind === 'music') {
      const title = cleanStr(raw.title, 100);
      const artist = cleanStr(raw.artist, 100);
      if (!title || !artist) {
        return { ok: false, error: `Music item ${i + 1} requires both title and artist` };
      }
      const part1File = typeof raw.part1File === 'string' ? raw.part1File.trim().slice(0, 200) : undefined;
      const part2File = typeof raw.part2File === 'string' ? raw.part2File.trim().slice(0, 200) : undefined;
      const note = cleanStr(raw.note, 200) || undefined;
      const imageUrl = cleanUrl(raw.imageUrl, 240) || undefined;
      const rawSpotify = typeof raw.spotifyUrl === 'string' ? raw.spotifyUrl.trim().slice(0, 240) : '';
      const spotifyUrl = rawSpotify.startsWith('https://open.spotify.com/') ? rawSpotify : undefined;
      const acceptedTitles = Array.isArray(raw.acceptedTitles)
        ? raw.acceptedTitles
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => cleanStr(x, 100))
        : undefined;
      const acceptedArtists = Array.isArray(raw.acceptedArtists)
        ? raw.acceptedArtists
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => cleanStr(x, 100))
        : undefined;
      out.push({
        id,
        kind: 'music',
        title,
        artist,
        ...(part1File ? { part1File } : {}),
        ...(part2File ? { part2File } : {}),
        ...(note ? { note } : {}),
        ...(imageUrl ? { imageUrl } : {}),
        ...(spotifyUrl ? { spotifyUrl } : {}),
        ...(acceptedTitles && acceptedTitles.length > 0 ? { acceptedTitles } : {}),
        ...(acceptedArtists && acceptedArtists.length > 0 ? { acceptedArtists } : {}),
        ...(raw.isTest === true ? { isTest: true } : {}),
      });
      continue;
    }

    if (kind === 'confidence') {
      const prompt = cleanStr(raw.prompt, 260);
      const unit = cleanStr(raw.unit, 32) || 'st';
      const answer = Number(raw.answer);
      if (!prompt) return { ok: false, error: `Confidence item ${i + 1} requires a prompt` };
      if (!Number.isFinite(answer)) return { ok: false, error: `Confidence item ${i + 1} requires a numeric answer` };
      const hint = cleanStr(raw.hint, 200) || undefined;
      const explanation = cleanStr(raw.explanation, 320) || undefined;
      const timeLimitSec = cleanOptionalTimeLimit(raw.timeLimitSec, 10, 300);
      out.push({
        id,
        kind: 'confidence',
        prompt,
        unit,
        answer,
        ...(hint ? { hint } : {}),
        ...(explanation ? { explanation } : {}),
        ...(raw.allowNegative === true ? { allowNegative: true } : {}),
        ...(timeLimitSec !== undefined ? { timeLimitSec } : {}),
        ...(raw.isTest === true ? { isTest: true } : {}),
      });
      continue;
    }

    if (kind === 'portrait') {
      const name = cleanStr(raw.name, 100);
      if (!name) return { ok: false, error: `Portrait item ${i + 1} requires a name` };
      const imageUrl = cleanUrl(raw.imageUrl, 500);
      if (!imageUrl) return { ok: false, error: `Portrait item ${i + 1} requires a valid imageUrl` };
      const personId =
        typeof raw.personId === 'string' && PERSON_ID_RE.test(raw.personId.trim())
          ? raw.personId.trim()
          : undefined;
      const aliases = Array.isArray(raw.aliases)
        ? raw.aliases
            .filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
            .map((a) => cleanStr(a, 100))
            .slice(0, 12)
        : [];
      const lifespan = cleanStr(raw.lifespan, 40);
      const memorialLabel = cleanStr(raw.memorialLabel, 40) || undefined;
      const summary = cleanStr(raw.summary, 320);
      const rawClues = Array.isArray(raw.clues) ? raw.clues : [];
      const clues: [string, string, string] = [
        cleanStr(rawClues[0], 240) || 'Ledtråd 1',
        cleanStr(rawClues[1], 240) || 'Ledtråd 2',
        cleanStr(rawClues[2], 240) || 'Ledtråd 3',
      ];
      const stepDurationSec =
        raw.stepDurationSec === undefined
          ? DEFAULT_PORTRAIT_STEP_SECONDS
          : cleanOptionalTimeLimit(raw.stepDurationSec, 5, 120);
      out.push({
        id,
        kind: 'portrait',
        ...(personId ? { personId } : {}),
        name,
        aliases,
        lifespan,
        ...(memorialLabel ? { memorialLabel } : {}),
        imageUrl,
        clues,
        summary,
        ...(stepDurationSec !== undefined ? { stepDurationSec } : {}),
        ...(raw.isTest === true ? { isTest: true } : {}),
      });
      continue;
    }

    if (kind === 'match') {
      const title = cleanStr(raw.title, 120);
      if (!title) return { ok: false, error: `Match item ${i + 1} requires a title` };
      const subtitle = cleanStr(raw.subtitle, 180);
      if (!Array.isArray(raw.pairs) || raw.pairs.length < 2) {
        return { ok: false, error: `Match item ${i + 1} requires at least 2 pairs` };
      }
      if (raw.pairs.length > 10) {
        return { ok: false, error: `Match item ${i + 1} allows at most 10 pairs` };
      }
      const pairs: MatchPairItem[] = [];
      const pairIds = new Set<string>();
      for (let p = 0; p < raw.pairs.length; p++) {
        const rp = raw.pairs[p] as Record<string, unknown> | null;
        if (!rp || typeof rp !== 'object') {
          return { ok: false, error: `Match item ${i + 1} pair ${p + 1} must be an object` };
        }
        const pid = makeItemId(rp.id, `pair-${p + 1}`, p);
        if (pairIds.has(pid)) {
          return { ok: false, error: `Match item ${i + 1} has duplicate pair id: ${pid}` };
        }
        pairIds.add(pid);
        const pname = cleanStr(rp.name, 80);
        const workLabel = cleanStr(rp.workLabel, 120);
        const img = cleanUrl(rp.imageUrl, 500);
        if (!pname || !workLabel || !img) {
          return {
            ok: false,
            error: `Match item ${i + 1} pair ${p + 1} requires name, workLabel, and valid imageUrl`,
          };
        }
        const workHint = cleanStr(rp.workHint, 120) || undefined;
        pairs.push({
          id: pid,
          name: pname,
          lifespan: cleanStr(rp.lifespan, 40),
          imageUrl: img,
          workLabel,
          ...(workHint ? { workHint } : {}),
        });
      }

      const distractors: MatchPublicWork[] = [];
      if (Array.isArray(raw.distractors)) {
        for (let d = 0; d < Math.min(raw.distractors.length, 8); d++) {
          const rd = raw.distractors[d] as Record<string, unknown> | null;
          if (!rd || typeof rd !== 'object') continue;
          const workLabel = cleanStr(rd.workLabel, 120);
          if (!workLabel) continue;
          const workId = makeItemId(rd.workId, `fake-${d + 1}`, d);
          if (pairIds.has(workId)) continue;
          const workHint = cleanStr(rd.workHint, 120) || undefined;
          distractors.push({ workId, workLabel, ...(workHint ? { workHint } : {}) });
        }
      }
      const timeLimitSec = cleanOptionalTimeLimit(raw.timeLimitSec, 15, 300);
      out.push({
        id,
        kind: 'match',
        title,
        subtitle,
        pairs,
        ...(distractors.length > 0 ? { distractors } : {}),
        ...(timeLimitSec !== undefined ? { timeLimitSec } : {}),
        ...(raw.isTest === true ? { isTest: true } : {}),
      });
      continue;
    }

    if (kind === 'true_false') {
      const statement = cleanMultiline(raw.statement, 400);
      if (!statement) {
        return { ok: false, error: `True/False item ${i + 1} requires a statement` };
      }
      if (typeof raw.answer !== 'boolean') {
        return { ok: false, error: `True/False item ${i + 1} requires a boolean answer` };
      }
      const style: TrueFalseStyle = raw.style === 'quote' ? 'quote' : 'statement';
      const attribution = cleanStr(raw.attribution, 140) || undefined;
      const explanation = cleanMultiline(raw.explanation, 400) || undefined;
      let points: number | undefined;
      if (raw.points !== undefined && raw.points !== null && raw.points !== '') {
        const parsedPts = Number(raw.points);
        if (Number.isFinite(parsedPts)) {
          points = Math.min(
            MAX_TRUE_FALSE_POINTS,
            Math.max(MIN_TRUE_FALSE_POINTS, Math.round(parsedPts))
          );
        }
      }
      const timeLimitSec = cleanOptionalTimeLimit(raw.timeLimitSec, 5, 300);
      out.push({
        id,
        kind: 'true_false',
        statement,
        ...(style === 'quote' ? { style } : {}),
        ...(attribution ? { attribution } : {}),
        answer: raw.answer,
        ...(explanation ? { explanation } : {}),
        ...(points !== undefined ? { points } : {}),
        ...(timeLimitSec !== undefined ? { timeLimitSec } : {}),
        ...(raw.isTest === true ? { isTest: true } : {}),
      });
      continue;
    }

    return { ok: false, error: `Item ${i + 1} has unknown kind: ${String(kind)}` };
  }

  return { ok: true, value: out };
}

export interface ValidatedQuizPackPayload {
  name: string;
  subtitle: string;
  description: string;
  extraSearchNames: string[];
  items: LiveQuizItem[];
}

export function validateQuizPackPayload(
  raw: unknown,
  options: { knownPersonIds?: Set<string> } = {}
): { ok: true; value: ValidatedQuizPackPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Pack payload must be an object' };
  }
  const obj = raw as Record<string, unknown>;
  const name = cleanStr(obj.name, MAX_PACK_NAME_LENGTH);
  if (!name) return { ok: false, error: 'Pack name is required' };
  const subtitle = cleanStr(obj.subtitle, MAX_PACK_SUBTITLE_LENGTH);
  const description = cleanStr(obj.description, MAX_PACK_DESCRIPTION_LENGTH);
  const itemsRes = validateQuizItems(obj.items, options);
  if (!itemsRes.ok) return itemsRes;

  const extraSearchNames: string[] = [];
  if (Array.isArray(obj.extraSearchNames)) {
    const seen = new Set<string>();
    for (const n of obj.extraSearchNames) {
      if (typeof n !== 'string') continue;
      const cleaned = cleanStr(n, 80);
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      extraSearchNames.push(cleaned);
      if (extraSearchNames.length >= MAX_EXTRA_SEARCH_NAMES) break;
    }
  }

  return {
    ok: true,
    value: {
      name,
      subtitle,
      description,
      extraSearchNames,
      items: itemsRes.value,
    },
  };
}

/**
 * Skapar en färdig övnings-/testfråga (isTest: true) för valfri frågetyp.
 * Ger 0 riktiga poäng men fungerar exakt som en vanlig runda för att visa mekaniken.
 */
export function createSampleTestItem(
  kind: Exclude<LiveItemKind, 'intro'>,
  lang: 'sv' | 'en' = 'sv',
  fallbackGeoPersonId = 'Q302'
): Exclude<LiveQuizItem, IntroQuizItem> {
  const isSv = lang === 'sv';
  const suffix = Math.random().toString(36).slice(2, 6);
  const id = `test-${kind}-${suffix}`;
  const jesusImageUrl =
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3b/Spas_vsederzhitel_sinay_%28cropped1%29.jpg/500px-Spas_vsederzhitel_sinay_%28cropped1%29.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail';

  switch (kind) {
    case 'true_false':
      return {
        id,
        kind: 'true_false',
        isTest: true,
        style: 'statement',
        attribution: isSv ? 'Testfråga · Jesus' : 'Test question · Jesus',
        statement: isSv
          ? 'Jesus föddes enligt Nya testamentet i Betlehem.'
          : 'According to the New Testament, Jesus was born in Bethlehem.',
        answer: true,
        explanation: isSv
          ? 'Sant! Enligt Matteus- och Lukasevangeliet föddes Jesus i Betlehem — nu vet ni hur Sant eller falskt fungerar!'
          : 'True! According to the Gospels of Matthew and Luke, Jesus was born in Bethlehem — now you know how True or False works!',
        points: 10,
        timeLimitSec: 20,
      };
    case 'confidence':
      return {
        id,
        kind: 'confidence',
        isTest: true,
        prompt: isSv
          ? 'TESTFRÅGA: Hur många lärjungar (apostlar) hade Jesus?'
          : 'TEST QUESTION: How many apostles (disciples) did Jesus have?',
        unit: isSv ? 'lärjungar' : 'apostles',
        answer: 12,
        hint: isSv
          ? 'Öva på att skriva ett tal först och sedan justera intervallet.'
          : 'Practice entering a number first, then adjusting the interval.',
        explanation: isSv
          ? 'Jesus hade 12 lärjungar. Testfrågan ger inga riktiga poäng.'
          : 'Jesus had 12 apostles. This test question awards no real points.',
        timeLimitSec: 45,
      };
    case 'portrait':
      return {
        id,
        kind: 'portrait',
        isTest: true,
        personId: 'Q302',
        name: isSv ? 'Jesus' : 'Jesus Christ',
        aliases: ['Jesus', 'Jesus Kristus', 'Jesus Christ', 'Jesus från Nasaret', 'Kristus'],
        lifespan: isSv ? 'ca 7 f.Kr.–30 e.Kr.' : 'c. 7 BC–AD 30',
        imageUrl: jesusImageUrl,
        clues: isSv
          ? [
              'Testfråga: Sök fram personens namn i rutan och tryck Enter',
              'Född i Betlehem, växte upp i Nasaret och hade tolv lärjungar',
              'Gick på vattnet och förvandlade vatten till vin — kristendomens centralgestalt',
            ]
          : [
              'Test question: Search for the person’s name and press Enter',
              'Born in Bethlehem, raised in Nazareth, and had twelve apostles',
              'Walked on water and turned water into wine — central figure of Christianity',
            ],
        summary: isSv
          ? 'Testfråga avklarad! Bara ert sista svar räknas när ni gissar på riktigt.'
          : 'Test question complete! Only your final guess counts in the real game.',
        stepDurationSec: DEFAULT_PORTRAIT_STEP_SECONDS,
      };
    case 'match':
      return {
        id,
        kind: 'match',
        isTest: true,
        title: isSv ? 'Testfråga: Para ihop' : 'Test question: Match Up',
        subtitle: isSv
          ? 'Övningsrunda — 3 ansikten, 5 verk (två är villospår).'
          : 'Practice round — 3 faces, 5 works (two are distractors).',
        timeLimitSec: 60,
        pairs: [
          {
            id: 'test-jesus',
            name: isSv ? 'Jesus' : 'Jesus Christ',
            lifespan: isSv ? 'ca 7 f.Kr.–30 e.Kr.' : 'c. 7 BC–AD 30',
            imageUrl: jesusImageUrl,
            workLabel: isSv ? 'Nya testamentet' : 'The New Testament',
          },
          {
            id: 'test-dicaprio',
            name: 'Leonardo DiCaprio',
            lifespan: '1974–',
            imageUrl:
              'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d0/Leonardo_DiCaprio_-_BFI_Southbank_3_%28crop%29.jpg/500px-Leonardo_DiCaprio_-_BFI_Southbank_3_%28crop%29.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
            workLabel: 'Titanic',
          },
          {
            id: 'test-mercury',
            name: 'Freddie Mercury',
            lifespan: '1946–1991',
            imageUrl:
              'https://upload.wikimedia.org/wikipedia/commons/c/c3/Freddie_Mercury_at_Sheraton_Hotel_Buenos_Aires.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail_unscaled',
            workLabel: 'Bohemian Rhapsody',
          },
        ],
        distractors: [
          { workId: 'test-fake-terminator', workLabel: 'Terminator' },
          { workId: 'test-fake-christmas', workLabel: 'All I Want for Christmas' },
        ],
      };
    case 'music':
      return {
        id,
        kind: 'music',
        isTest: true,
        title: 'Personal Jesus',
        artist: 'Depeche Mode',
        imageUrl: jesusImageUrl,
        acceptedArtists: ['Johnny Cash', 'Marilyn Manson'],
        acceptedTitles: ['Own Personal Jesus'],
        note: isSv
          ? 'Testlåt om Jesus (0 p) — spela en snutt från Spotify/egen högtalare (eller ladda Lokal MP3) för att öva på intro, refräng och inlåsning!'
          : 'Test song about Jesus (0 pts) — play a snippet via Spotify/speakers (or load Local MP3) to practice intro, chorus and locking in!',
      };
    case 'geo':
      return {
        id,
        kind: 'geo',
        isTest: true,
        personId: fallbackGeoPersonId,
        roundDurationSeconds: 120,
      };
  }
}
