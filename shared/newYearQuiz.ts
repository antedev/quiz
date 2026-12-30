/**
 * Delade typer, konstanter och valideringshjälpare för Nyårsquiz (/nyar).
 * Inkluderar spelmekaniken för Intervallgissning ("Confidence Interval").
 */

export type NewYearRole = 'screen' | 'team' | 'admin';

export type NewYearPhase = 'lobby' | 'active' | 'paused' | 'finished';

export type NewYearQuestionKind =
  | 'confidence'
  | 'portrait'
  | 'match'
  | 'placeholder'
  | 'map'
  | 'reveal'
  | 'scale'
  | 'order'
  | 'trap'
  | 'audio';

export type ConfidenceMarginPct = 0 | 5 | 10 | 20 | 35 | 50 | 75;

export interface ConfidenceMarginTier {
  marginPct: ConfidenceMarginPct;
  points: number;
  label: string;
}

export const CONFIDENCE_MARGIN_TIERS: readonly ConfidenceMarginTier[] = [
  { marginPct: 0, points: 15, label: 'Exakt' },
  { marginPct: 5, points: 10, label: '±5%' },
  { marginPct: 10, points: 8, label: '±10%' },
  { marginPct: 20, points: 6, label: '±20%' },
  { marginPct: 35, points: 4, label: '±35%' },
  { marginPct: 50, points: 2, label: '±50%' },
  { marginPct: 75, points: 1, label: '±75%' },
] as const;

export function isValidConfidenceMargin(raw: unknown): raw is ConfidenceMarginPct {
  return CONFIDENCE_MARGIN_TIERS.some((t) => t.marginPct === raw);
}

export function getConfidenceMarginPoints(marginPct: ConfidenceMarginPct): number {
  return CONFIDENCE_MARGIN_TIERS.find((t) => t.marginPct === marginPct)?.points ?? 0;
}

export interface ConfidenceInterval {
  low: number;
  high: number;
  marginPct: ConfidenceMarginPct;
  points: number;
}

/**
 * Beräknar avrundat konfidensintervall [low, high] kring ett gissat tal.
 * - 0% kräver exakt träff.
 * - >0% rundar utåt till heltal (floor/ceil) så även små tal (t.ex. 5 med 5%) får ett synligt spann.
 * - Kläms till >= 0 för icke-negativa kvantiteter om allowNegative inte är true.
 */
export function computeConfidenceInterval(
  value: number,
  marginPct: ConfidenceMarginPct,
  options: { allowNegative?: boolean } = {}
): ConfidenceInterval {
  const points = getConfidenceMarginPoints(marginPct);
  const roundedValue = Math.round(value);
  if (marginPct === 0) {
    return { low: roundedValue, high: roundedValue, marginPct, points };
  }

  const rawDelta = Math.abs(roundedValue) * (marginPct / 100);
  const effectiveDelta = rawDelta === 0 ? 1 : rawDelta;
  let low = Math.floor(roundedValue - effectiveDelta);
  const high = Math.ceil(roundedValue + effectiveDelta);
  if (!options.allowNegative && roundedValue >= 0 && low < 0) {
    low = 0;
  }

  return { low, high, marginPct, points };
}

export function isConfidenceHit(answer: number, interval: Pick<ConfidenceInterval, 'low' | 'high'>): boolean {
  return answer >= interval.low && answer <= interval.high;
}

export const CONFIDENCE_EXACT_BONUS = 1;

export function scoreConfidenceGuess(
  value: number,
  marginPct: ConfidenceMarginPct,
  answer: number,
  options: { allowNegative?: boolean } = {}
): { interval: ConfidenceInterval; hit: boolean; exactHit: boolean; points: number } {
  const interval = computeConfidenceInterval(value, marginPct, options);
  const hit = isConfidenceHit(answer, interval);
  const exactHit = Math.round(value) === Math.round(answer);
  const points = hit ? interval.points + (exactHit ? CONFIDENCE_EXACT_BONUS : 0) : 0;
  return { interval, hit, exactHit, points };
}

export function formatNyarNumber(n: number): string {
  return new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 }).format(n);
}

export interface NewYearConfidenceQuestion {
  id: string;
  kind: 'confidence';
  prompt: string;
  unit: string;
  answer: number;
  hint?: string;
  explanation?: string;
  allowNegative?: boolean;
}

export type NewYearConfidenceStatus = 'answering' | 'locked' | 'guesses_revealed' | 'revealed';

export interface ConfidenceSubmission {
  teamId: string;
  value: number;
  marginPct: ConfidenceMarginPct;
  submittedAt: number;
}

export interface ConfidenceTeamResult {
  teamId: string;
  teamName: string;
  teamColor: string;
  value: number;
  marginPct: ConfidenceMarginPct;
  low: number;
  high: number;
  hit?: boolean;
  exactHit?: boolean;
  points: number;
}

export interface NewYearConfidenceRoundView {
  questionId: string;
  prompt: string;
  unit: string;
  hint?: string;
  allowNegative?: boolean;
  status: NewYearConfidenceStatus;
  startedAt: number;
  endsAt: number | null;
  revealNonce: number;
  /** Tidpunkt (ms epoch) då TV-animationen har avslöjat facit, så mobilen väntar tills dess. */
  revealAnswerAt: number | null;
  answeredTeamIds: string[];
  /** Endast tillgängligt för det egna laget i team-vyn. */
  mySubmission?: ConfidenceSubmission | null;
  /** Endast ifyllt för admin, eller för alla när status === 'revealed'. */
  answer?: number;
  explanation?: string;
  /** Ifyllt när status === 'guesses_revealed' (utan hit) eller 'revealed' (med hit & poäng). */
  results?: ConfidenceTeamResult[];
}

/* --- Porträtt-klarnaren (3 steg) --- */

export type PortraitStep = 1 | 2 | 3;

export interface PortraitStepConfig {
  step: PortraitStep;
  points: number;
  label: string;
  /** Antal mosaikpixlar i bredd för pixlingseffekten (fler = klarare bild). */
  pixelCols: number;
  /** Mjuk fallback-blur om CORS-pixling inte kan ritas. */
  blurPx: number;
  scale: number;
}

export const PORTRAIT_STEPS: readonly PortraitStepConfig[] = [
  { step: 1, points: 10, label: 'Steg 1', pixelCols: 13, blurPx: 12, scale: 1.06 },
  { step: 2, points: 6, label: 'Steg 2', pixelCols: 24, blurPx: 6, scale: 1.03 },
  { step: 3, points: 3, label: 'Steg 3', pixelCols: 44, blurPx: 2.5, scale: 1.01 },
] as const;

export function getPortraitStepPoints(step: PortraitStep): number {
  return PORTRAIT_STEPS.find((s) => s.step === step)?.points ?? 0;
}

export function normalizePortraitGuess(raw: string): string {
  return raw
    .toLocaleLowerCase('sv-SE')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array<number>(n + 1);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n]!;
}

/**
 * Förlåtande svensk svarskontroll för Porträtt-klarnaren:
 * Godkänner exakt namn, definierade alias samt mindre stavfel (Levenshtein <= 1–2).
 */
export function isPortraitGuessCorrect(
  rawGuess: string,
  answerName: string,
  aliases: readonly string[] = []
): boolean {
  const guess = normalizePortraitGuess(rawGuess);
  if (!guess || guess.length < 3) return false;

  const candidates = [answerName, ...aliases]
    .map(normalizePortraitGuess)
    .filter(Boolean);

  for (const cand of candidates) {
    if (guess === cand) return true;
    const maxDist = cand.length >= 10 ? 2 : cand.length >= 5 ? 1 : 0;
    if (maxDist > 0 && Math.abs(guess.length - cand.length) <= maxDist) {
      if (levenshtein(guess, cand) <= maxDist) return true;
    }
  }
  return false;
}

export interface NewYearPortraitQuestion {
  id: string;
  kind: 'portrait';
  name: string;
  aliases: string[];
  lifespan: string;
  /** Valfri rubriketikett vid avslöjande (t.ex. "In Memoriam"). Utelämnas/tom för bara årtal. */
  memorialLabel?: string;
  imageUrl: string;
  /** Exakt 3 korta ledtrådar, en per steg. */
  clues: [string, string, string];
  summary: string;
}

export type NewYearPortraitStatus = 'active' | 'revealed';

export interface PortraitSubmission {
  teamId: string;
  guess: string;
  lockedStep: PortraitStep;
  submittedAt: number;
}

export interface PortraitTeamResult {
  teamId: string;
  teamName: string;
  teamColor: string;
  guess: string;
  lockedStep: PortraitStep;
  correct: boolean;
  points: number;
}

export interface NewYearPortraitRoundView {
  questionId: string;
  imageUrl: string;
  status: NewYearPortraitStatus;
  step: PortraitStep;
  /** Ledtrådar avslöjade hittills (1..step, eller alla 3 vid revealed). */
  visibleClues: string[];
  startedAt: number;
  lockedTeams: { teamId: string; lockedStep: PortraitStep }[];
  /** Endast tillgängligt för det egna laget i team-vyn. */
  mySubmission?: PortraitSubmission | null;
  /** Endast ifyllt för admin, eller för alla när status === 'revealed'. */
  answerName?: string;
  lifespan?: string;
  memorialLabel?: string;
  summary?: string;
  /** Endast ifyllt när status === 'revealed' (eller för admin som förhandsvisning). */
  results?: PortraitTeamResult[];
}

export interface SubmitPortraitAnswerRequest {
  teamId: string;
  guess: string;
}

/* --- Para ihop (Porträtt <-> Verk) --- */

export const MATCH_POINTS_PER_PAIR = 2;
export const MATCH_FULL_SWEEP_BONUS = 2;

export interface MatchPairItem {
  id: string;
  name: string;
  lifespan: string;
  imageUrl: string;
  workLabel: string;
  workHint?: string;
}

export interface NewYearMatchSet {
  id: string;
  kind: 'match';
  title: string;
  subtitle: string;
  pairs: MatchPairItem[];
  /** Fejkade svarsalternativ (villospår) som blandas in bland verken. */
  distractors?: MatchPublicWork[];
}

export type NewYearMatchStatus = 'intro' | 'answering' | 'locked' | 'revealed';

export interface MatchPublicPortrait {
  id: string;
  imageUrl: string;
}

export interface MatchPublicWork {
  workId: string;
  workLabel: string;
  workHint?: string;
}

export interface MatchSubmission {
  teamId: string;
  /** Mappning portraitId -> workId (där rätt svar är workId === portraitId). */
  mapping: Record<string, string>;
  submittedAt: number;
}

export interface MatchTeamResult {
  teamId: string;
  teamName: string;
  teamColor: string;
  correctPairIds: string[];
  correctCount: number;
  totalPairs: number;
  fullSweep: boolean;
  points: number;
}

export interface NewYearMatchRoundView {
  setId: string;
  title: string;
  subtitle: string;
  status: NewYearMatchStatus;
  startedAt: number;
  endsAt: number | null;
  revealNonce: number;
  revealAnswerAt: number | null;
  pairCount: number;
  workCount: number;
  portraits: MatchPublicPortrait[];
  /** Blandad ordning på verken så ordningen inte avslöjar facit. */
  works: MatchPublicWork[];
  answeredTeamIds: string[];
  mySubmission?: MatchSubmission | null;
  /** Ifyllt för admin, eller för alla när status === 'revealed'. */
  solutionPairs?: MatchPairItem[];
  distractorLabels?: string[];
  results?: MatchTeamResult[];
}

export interface SubmitMatchAnswerRequest {
  teamId: string;
  mapping: Record<string, string>;
}

export function scoreMatchMapping(
  mapping: Record<string, string>,
  pairIds: readonly string[]
): { correctPairIds: string[]; correctCount: number; fullSweep: boolean; points: number } {
  const correctPairIds: string[] = [];
  for (const id of pairIds) {
    if (mapping[id] === id) {
      correctPairIds.push(id);
    }
  }
  const correctCount = correctPairIds.length;
  const fullSweep = pairIds.length > 0 && correctCount === pairIds.length;
  const points = correctCount * MATCH_POINTS_PER_PAIR + (fullSweep ? MATCH_FULL_SWEEP_BONUS : 0);
  return { correctPairIds, correctCount, fullSweep, points };
}

export function getMatchRevealDurationMs(pairCount: number): number {
  const count = Math.max(1, pairCount);
  // 450 ms start + 1450 ms per par + 650 ms slutsummering
  return 450 + count * 1450 + 650;
}

export interface NewYearTeam {
  id: string;
  name: string;
  color: string;
  score: number;
  /** Krok för framtida barnlagsläge. */
  isKidsTeam?: boolean;
  connected: boolean;
  joinedAt: number;
}

export interface NewYearAnnouncement {
  id: string;
  text: string;
  sentAt: number;
}

export interface NewYearSnapshot {
  code: string;
  version: number;
  title: string;
  subtitle: string;
  phase: NewYearPhase;
  teams: NewYearTeam[];
  announcement: NewYearAnnouncement | null;
  activeConfidenceRound: NewYearConfidenceRoundView | null;
  activePortraitRound: NewYearPortraitRoundView | null;
  activeMatchRound: NewYearMatchRoundView | null;
  /** Endast ifyllt i admin-snapshot så quizmaster kan välja/skapa frågor och se rummets PIN. */
  adminPin?: string;
  confidenceQuestions?: NewYearConfidenceQuestion[];
  portraitQuestions?: NewYearPortraitQuestion[];
  matchSets?: NewYearMatchSet[];
  connectedScreens: number;
  createdAt: number;
  updatedAt: number;
}

export interface NewYearGamePublicInfo {
  code: string;
  title: string;
  subtitle: string;
  phase: NewYearPhase;
  teamCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface CreateNewYearGameRequest {
  title?: string;
  subtitle?: string;
  adminPin?: string;
}

export interface CreateNewYearGameResponse {
  code: string;
  adminPin: string;
  hostToken: string;
  snapshot: NewYearSnapshot;
}

export interface JoinNewYearTeamRequest {
  name: string;
  color?: string;
  isKidsTeam?: boolean;
}

export interface JoinNewYearTeamResponse {
  team: NewYearTeam;
  teamToken: string;
  snapshot: NewYearSnapshot;
}

export interface SubmitConfidenceAnswerRequest {
  teamId: string;
  value: number;
  marginPct: ConfidenceMarginPct;
}

export type NewYearAdminAction =
  | { type: 'set_phase'; phase: NewYearPhase }
  | { type: 'set_meta'; title?: string; subtitle?: string }
  | { type: 'announce'; text: string }
  | { type: 'clear_announcement' }
  | { type: 'adjust_score'; teamId: string; delta: number }
  | { type: 'remove_team'; teamId: string }
  | { type: 'reset'; keepTeams?: boolean }
  | { type: 'start_confidence_round'; questionId: string; timeLimitSec?: number | null }
  | { type: 'lock_confidence_round' }
  | { type: 'reveal_confidence_guesses' }
  | { type: 'reveal_confidence_round' }
  | { type: 'close_confidence_round' }
  | {
      type: 'add_confidence_question';
      prompt: string;
      unit: string;
      answer: number;
      hint?: string;
      explanation?: string;
    }
  | { type: 'start_portrait_round'; questionId: string }
  | { type: 'advance_portrait_step' }
  | { type: 'reveal_portrait_round' }
  | { type: 'close_portrait_round' }
  | { type: 'start_match_round'; setId: string; timeLimitSec?: number | null }
  | { type: 'begin_match_answering' }
  | { type: 'lock_match_round' }
  | { type: 'reveal_match_round' }
  | { type: 'close_match_round' };

export interface ConfidenceRevealTimings {
  firstDotMs: number;
  dotStepMs: number;
  firstGrowthMs: number;
  growthStepMs: number;
  answerLineMs: number;
  scorePopMs: number;
}

/**
 * Gemensam koreografi-tidslinje för stegvis växande staplar:
 * - När quizmaster kör 2-stegs reveal ("Visa gissningar" -> paus -> "Avslöja facit"):
 *   Fas 1 (guesses_revealed): Prickar dyker upp -> staplar växer stegvis (0% -> 5% -> 10% -> ...) och stannar där.
 *   Fas 2 (revealed): Facitlinjen faller direkt (efter 300 ms) och poängen tänds efter 950 ms!
 * - Om quizmaster hoppar direkt till "Avslöja facit" utan att först visa gissningarna används hela sekvensen.
 */
export function getConfidenceRevealTimings(
  teamCount: number,
  maxTierIndex = 6,
  guessesAlreadyShown = false
): ConfidenceRevealTimings {
  if (guessesAlreadyShown) {
    return {
      firstDotMs: 0,
      dotStepMs: 0,
      firstGrowthMs: 0,
      growthStepMs: 0,
      answerLineMs: 250,
      scorePopMs: 1100,
    };
  }
  const count = Math.max(1, teamCount);
  const firstDotMs = 350;
  const dotStepMs = 420;
  const lastDotMs = firstDotMs + (count - 1) * dotStepMs;
  const firstGrowthMs = lastDotMs + 950;
  const growthStepMs = 950;
  const tiers = Math.max(0, maxTierIndex);
  const growthEndMs = firstGrowthMs + tiers * growthStepMs;
  const answerLineMs = growthEndMs + 1100;
  const scorePopMs = answerLineMs + 850;
  return {
    firstDotMs,
    dotStepMs,
    firstGrowthMs,
    growthStepMs,
    answerLineMs,
    scorePopMs,
  };
}

export const NEW_YEAR_TEAM_COLORS = [
  '#fbbf24', // Klart guld
  '#00d4ff', // Elektrisk cyan
  '#ff4d79', // Vivid nyårsrosa
  '#10e89b', // Lysande smaragd
  '#b37cff', // Klar ametist
  '#ff8c2b', // Stark bärnsten
] as const;

export const MAX_NYAR_TEAM_NAME_LENGTH = 28;
export const MAX_NYAR_TITLE_LENGTH = 60;
export const MAX_NYAR_ANNOUNCEMENT_LENGTH = 180;
export const MAX_NYAR_PROMPT_LENGTH = 240;
export const MAX_NYAR_UNIT_LENGTH = 24;
export const MAX_NYAR_PIN_LENGTH = 16;

export const NYAR_GAME_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const NYAR_GAME_CODE_LENGTH = 4;

export function normalizeNewYearGameCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(cleaned)) return null;
  return cleaned;
}

export function isValidNewYearGameCode(raw: unknown): raw is string {
  return normalizeNewYearGameCode(raw) !== null;
}

export function sanitizeNyarText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function isValidNewYearPhase(raw: unknown): raw is NewYearPhase {
  return raw === 'lobby' || raw === 'active' || raw === 'paused' || raw === 'finished';
}

export function isValidNewYearRole(raw: unknown): raw is NewYearRole {
  return raw === 'screen' || raw === 'team' || raw === 'admin';
}
