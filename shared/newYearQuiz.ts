/**
 * Delade typer, konstanter och valideringshjälpare för Nyårsquiz (/nyar).
 * Inkluderar spelmekaniken för Intervallgissning ("Confidence Interval").
 */

export type NewYearRole = 'screen' | 'team' | 'admin';

export type NewYearPhase = 'lobby' | 'active' | 'paused' | 'finished';

export type NewYearQuestionKind =
  | 'confidence'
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

export type NewYearConfidenceStatus = 'answering' | 'locked' | 'revealed';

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
  hit: boolean;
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
  /** Endast ifyllt när status === 'revealed'. */
  results?: ConfidenceTeamResult[];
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
  version: number;
  title: string;
  subtitle: string;
  phase: NewYearPhase;
  teams: NewYearTeam[];
  announcement: NewYearAnnouncement | null;
  activeConfidenceRound: NewYearConfidenceRoundView | null;
  /** Endast ifyllt i admin-snapshot så quizmaster kan välja/skapa frågor. */
  confidenceQuestions?: NewYearConfidenceQuestion[];
  connectedScreens: number;
  updatedAt: number;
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
  | { type: 'reveal_confidence_round' }
  | { type: 'close_confidence_round' }
  | {
      type: 'add_confidence_question';
      prompt: string;
      unit: string;
      answer: number;
      hint?: string;
      explanation?: string;
    };

export interface ConfidenceRevealTimings {
  firstDotMs: number;
  dotStepMs: number;
  expandAllMs: number;
  expandDurationMs: number;
  answerLineMs: number;
  scorePopMs: number;
}

/**
 * Gemensam koreografi-tidslinje för TV-reveal och mobilens fördröjda resultatvisning:
 * 1) Alla lags exakta gissningar (prickar) dyker upp en efter en
 * 2) Paus för att läsa av gissningarna -> sedan växer ALLA intervall ut samtidigt
 * 3) Spänningspaus -> dramatisk facitlinje skär igenom alla rader
 * 4) Poäng & träff-glow tänds (och mobilen låser upp resultatet)
 */
export function getConfidenceRevealTimings(teamCount: number): ConfidenceRevealTimings {
  const count = Math.max(1, teamCount);
  const firstDotMs = 350;
  const dotStepMs = 420;
  const lastDotMs = firstDotMs + (count - 1) * dotStepMs;
  const expandAllMs = lastDotMs + 1000;
  const expandDurationMs = 3200;
  const answerLineMs = expandAllMs + expandDurationMs + 1100;
  const scorePopMs = answerLineMs + 850;
  return {
    firstDotMs,
    dotStepMs,
    expandAllMs,
    expandDurationMs,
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
