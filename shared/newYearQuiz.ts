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
export const MATCH_FULL_SWEEP_BONUS = 0;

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
  const points = correctCount * MATCH_POINTS_PER_PAIR;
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

export type NewYearRoundKind = 'confidence' | 'portrait' | 'match';

export interface NewYearRoundTeamOutcome {
  teamId: string;
  points: number;
  scored: boolean;
  marginPct?: ConfidenceMarginPct;
  exactHit?: boolean;
  lockedStep?: PortraitStep;
  correctCount?: number;
  totalPairs?: number;
  fullSweep?: boolean;
}

export interface NewYearRoundHistoryEntry {
  roundNumber: number;
  kind: NewYearRoundKind;
  questionId: string;
  title: string;
  answerSummary: string;
  revealedAt: number;
  rankBeforeByTeam: Record<string, number>;
  rankAfterByTeam: Record<string, number>;
  outcomes: NewYearRoundTeamOutcome[];
}

export type NewYearStatTone = 'gold' | 'emerald' | 'cyan' | 'rose' | 'violet';

export interface NewYearFunStat {
  id: string;
  icon: string;
  label: string;
  headline: string;
  detail: string;
  teamColor?: string;
  tone: NewYearStatTone;
}

export interface NewYearTeamStanding {
  team: NewYearTeam;
  rank: number;
  previousRank: number | null;
  rankDelta: number; // positivt = klättrat (t.ex. +2), negativt = tappat
  lastRoundPoints: number | null;
  lastRoundScored: boolean;
  gapToLeader: number;
  currentStreak: number;
  bestStreak: number;
  scoringRounds: number;
  totalRoundsPlayed: number;
  roundDots: { roundNumber: number; kind: NewYearRoundKind; points: number; highlight: boolean }[];
}

export interface NewYearStatusSummary {
  standings: NewYearTeamStanding[];
  lastRound: NewYearRoundHistoryEntry | null;
  roundsPlayed: number;
  totalPointsAwarded: number;
  overallHitRatePct: number | null;
  isTiedForLead: boolean;
  leadChangedLastRound: boolean;
  stats: NewYearFunStat[];
  progression: {
    roundNumbers: number[];
    series: { teamId: string; teamName: string; teamColor: string; points: number[] }[];
    maxPoints: number;
  };
}

export function computeCompetitionRanks(
  teams: readonly Pick<NewYearTeam, 'id' | 'score' | 'joinedAt'>[]
): Record<string, number> {
  const sorted = [...teams].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
  const ranks: Record<string, number> = {};
  let prevScore: number | null = null;
  let currentRank = 1;
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i]!;
    if (prevScore !== null && t.score < prevScore) {
      currentRank = i + 1;
    }
    ranks[t.id] = currentRank;
    prevScore = t.score;
  }
  return ranks;
}

export function computeNewYearStatusSummary(
  teams: readonly NewYearTeam[],
  roundHistory: readonly NewYearRoundHistoryEntry[]
): NewYearStatusSummary {
  const sortedTeams = [...teams].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
  const activeTeamMap = new Map(sortedTeams.map((t) => [t.id, t]));
  const currentRanks = computeCompetitionRanks(sortedTeams);
  const leaderScore = sortedTeams[0]?.score ?? 0;
  const lastRound = roundHistory.length > 0 ? roundHistory[roundHistory.length - 1]! : null;
  const roundsPlayed = roundHistory.length;

  const isTiedForLead =
    sortedTeams.length >= 2 &&
    leaderScore > 0 &&
    sortedTeams[0]!.score === sortedTeams[1]!.score;

  // Kolla om ny etta klev upp i senaste rundan
  let leadChangedLastRound = false;
  if (lastRound && sortedTeams.length >= 2 && leaderScore > 0) {
    const currentLeaders = sortedTeams.filter((t) => currentRanks[t.id] === 1);
    const hadPreviousLeader = Object.keys(lastRound.rankBeforeByTeam).length > 0 && roundsPlayed > 1;
    if (hadPreviousLeader) {
      leadChangedLastRound = currentLeaders.some(
        (leader) => (lastRound.rankBeforeByTeam[leader.id] ?? 99) > 1
      );
    }
  }

  // Per-lag statistik över hela historiken
  const standings: NewYearTeamStanding[] = sortedTeams.map((team) => {
    let currentStreak = 0;
    let bestStreak = 0;
    let scoringRounds = 0;
    const roundDots: NewYearTeamStanding['roundDots'] = [];

    for (const entry of roundHistory) {
      const outcome = entry.outcomes.find((o) => o.teamId === team.id);
      const pts = outcome?.points ?? 0;
      const scored = Boolean(outcome?.scored && pts > 0);
      if (scored) {
        scoringRounds += 1;
        currentStreak += 1;
        if (currentStreak > bestStreak) bestStreak = currentStreak;
      } else {
        currentStreak = 0;
      }
      const highlight = Boolean(
        outcome?.exactHit ||
          outcome?.fullSweep ||
          (entry.kind === 'portrait' && scored && outcome?.lockedStep === 1) ||
          (entry.kind === 'confidence' && scored && (outcome?.marginPct ?? 100) <= 5)
      );
      roundDots.push({ roundNumber: entry.roundNumber, kind: entry.kind, points: pts, highlight });
    }

    const rank = currentRanks[team.id] ?? sortedTeams.length;
    const previousRank =
      lastRound && roundsPlayed > 1 && lastRound.rankBeforeByTeam[team.id] !== undefined
        ? lastRound.rankBeforeByTeam[team.id]!
        : null;
    const rankDelta = previousRank !== null ? previousRank - rank : 0;
    const lastOutcome = lastRound?.outcomes.find((o) => o.teamId === team.id);

    return {
      team,
      rank,
      previousRank,
      rankDelta,
      lastRoundPoints: lastRound ? (lastOutcome?.points ?? 0) : null,
      lastRoundScored: Boolean(lastOutcome?.scored && (lastOutcome?.points ?? 0) > 0),
      gapToLeader: Math.max(0, leaderScore - team.score),
      currentStreak,
      bestStreak,
      scoringRounds,
      totalRoundsPlayed: roundsPlayed,
      roundDots,
    };
  });

  // Aggregerade siffror
  let totalPointsAwarded = 0;
  let totalOutcomes = 0;
  let totalScoredOutcomes = 0;
  for (const entry of roundHistory) {
    for (const o of entry.outcomes) {
      totalPointsAwarded += o.points;
      if (activeTeamMap.has(o.teamId)) {
        totalOutcomes += 1;
        if (o.scored && o.points > 0) totalScoredOutcomes += 1;
      }
    }
  }
  const overallHitRatePct =
    totalOutcomes > 0 ? Math.round((totalScoredOutcomes / totalOutcomes) * 100) : null;

  // Poängutveckling per runda (kumulativt, inkluderar ev. manuella poängjusteringar / poäng före historik)
  const roundNumbers = [0, ...roundHistory.map((r) => r.roundNumber)];
  let maxPoints = 1;
  const series = sortedTeams.map((team) => {
    let historySum = 0;
    for (const entry of roundHistory) {
      historySum += entry.outcomes.find((o) => o.teamId === team.id)?.points ?? 0;
    }
    const baseScore = Math.max(0, team.score - historySum);
    let acc = baseScore;
    const points = [acc];
    if (acc > maxPoints) maxPoints = acc;
    for (const entry of roundHistory) {
      const outcome = entry.outcomes.find((o) => o.teamId === team.id);
      acc += outcome?.points ?? 0;
      points.push(acc);
      if (acc > maxPoints) maxPoints = acc;
    }
    return {
      teamId: team.id,
      teamName: team.name,
      teamColor: team.color,
      points,
    };
  });

  // Roliga statistik-kort (prioriterade & max 4 visas så TV:n är luftig)
  const stats: NewYearFunStat[] = [];

  if (roundsPlayed > 0 && sortedTeams.length > 0) {
    // 1. Toppstrid / klättring / senaste rundans MVP
    const bestClimber = [...standings]
      .filter((s) => s.rankDelta > 0)
      .sort((a, b) => b.rankDelta - a.rankDelta || (b.lastRoundPoints ?? 0) - (a.lastRoundPoints ?? 0))[0];

    if (bestClimber) {
      stats.push({
        id: 'climber',
        icon: '🚀',
        label: 'Raketen i senaste rundan',
        headline: bestClimber.team.name,
        detail: `Klättrade +${bestClimber.rankDelta} ${bestClimber.rankDelta === 1 ? 'placering' : 'placeringar'} (+${bestClimber.lastRoundPoints ?? 0} p)`,
        teamColor: bestClimber.team.color,
        tone: 'emerald',
      });
    } else if (lastRound) {
      const lastRoundBest = [...standings]
        .filter((s) => (s.lastRoundPoints ?? 0) > 0)
        .sort((a, b) => (b.lastRoundPoints ?? 0) - (a.lastRoundPoints ?? 0));
      if (lastRoundBest.length > 0) {
        const topPts = lastRoundBest[0]!.lastRoundPoints!;
        const winners = lastRoundBest.filter((s) => s.lastRoundPoints === topPts);
        stats.push({
          id: 'last-round-mvp',
          icon: '⭐',
          label: 'Bäst i senaste frågan',
          headline: winners.length === 1 ? winners[0]!.team.name : `${winners.length} lag delade segern`,
          detail:
            winners.length === 1
              ? `Plockade +${topPts} p på fråga #${lastRound.roundNumber}`
              : `${winners.map((w) => w.team.name).slice(0, 2).join(' & ')} (+${topPts} p)`,
          teamColor: winners.length === 1 ? winners[0]!.team.color : undefined,
          tone: 'gold',
        });
      }
    }

    // 2. Hetast just nu (poängsvit >= 2)
    const hottest = [...standings]
      .filter((s) => s.currentStreak >= 2)
      .sort((a, b) => b.currentStreak - a.currentStreak || b.team.score - a.team.score)[0];

    if (hottest) {
      stats.push({
        id: 'hot-streak',
        icon: '🔥',
        label: 'Hetast just nu',
        headline: hottest.team.name,
        detail: `Poäng i ${hottest.currentStreak} frågor i rad`,
        teamColor: hottest.team.color,
        tone: 'rose',
      });
    } else {
      const bestEverStreak = [...standings]
        .filter((s) => s.bestStreak >= 2)
        .sort((a, b) => b.bestStreak - a.bestStreak || b.team.score - a.team.score)[0];
      if (bestEverStreak) {
        stats.push({
          id: 'best-streak',
          icon: '🔥',
          label: 'Längsta poängsviten',
          headline: bestEverStreak.team.name,
          detail: `${bestEverStreak.bestStreak} poängfrågor på raken`,
          teamColor: bestEverStreak.team.color,
          tone: 'rose',
        });
      }
    }

    // 3. Specialutmärkelse baserat på spelade frågetyper (Exakt träff / Våghals / Snabbaste ögat / Full pott)
    const exactCounts = new Map<string, number>();
    let boldestWin: { team: NewYearTeam; marginPct: ConfidenceMarginPct; points: number; roundNumber: number } | null = null;
    const step1Counts = new Map<string, number>();
    const fullSweepCounts = new Map<string, number>();
    let biggestSingle: { team: NewYearTeam; points: number; title: string; roundNumber: number } | null = null;

    for (const entry of roundHistory) {
      for (const o of entry.outcomes) {
        const team = activeTeamMap.get(o.teamId);
        if (!team) continue;

        if (o.points > 0 && (!biggestSingle || o.points > biggestSingle.points)) {
          biggestSingle = { team, points: o.points, title: entry.title, roundNumber: entry.roundNumber };
        }
        if (entry.kind === 'confidence' && o.scored) {
          if (o.exactHit) {
            exactCounts.set(team.id, (exactCounts.get(team.id) ?? 0) + 1);
          }
          if (
            o.marginPct !== undefined &&
            o.marginPct <= 10 &&
            (!boldestWin || o.marginPct < boldestWin.marginPct || (o.marginPct === boldestWin.marginPct && o.points > boldestWin.points))
          ) {
            boldestWin = { team, marginPct: o.marginPct, points: o.points, roundNumber: entry.roundNumber };
          }
        }
        if (entry.kind === 'portrait' && o.scored && o.lockedStep === 1) {
          step1Counts.set(team.id, (step1Counts.get(team.id) ?? 0) + 1);
        }
        if (entry.kind === 'match' && o.fullSweep) {
          fullSweepCounts.set(team.id, (fullSweepCounts.get(team.id) ?? 0) + 1);
        }
      }
    }

    if (exactCounts.size > 0) {
      const [teamId, count] = [...exactCounts.entries()].sort((a, b) => b[1] - a[1])[0]!;
      const team = activeTeamMap.get(teamId)!;
      stats.push({
        id: 'exact-shooter',
        icon: '🎯',
        label: 'Prickskytten',
        headline: team.name,
        detail: count === 1 ? 'Satte ett facit helt exakt!' : `Prickade ${count} facit helt exakt!`,
        teamColor: team.color,
        tone: 'gold',
      });
    } else if (step1Counts.size > 0) {
      const [teamId, count] = [...step1Counts.entries()].sort((a, b) => b[1] - a[1])[0]!;
      const team = activeTeamMap.get(teamId)!;
      stats.push({
        id: 'sharp-eye',
        icon: '⚡',
        label: 'Snabbaste ögat',
        headline: team.name,
        detail: count === 1 ? 'Satte ett porträtt på Steg 1 (10 p)' : `${count} porträtt direkt på Steg 1!`,
        teamColor: team.color,
        tone: 'cyan',
      });
    } else if (fullSweepCounts.size > 0) {
      const [teamId, count] = [...fullSweepCounts.entries()].sort((a, b) => b[1] - a[1])[0]!;
      const team = activeTeamMap.get(teamId)!;
      stats.push({
        id: 'puzzle-master',
        icon: '🧩',
        label: 'Pusselmästaren',
        headline: team.name,
        detail: count === 1 ? 'Slog till med full pott i Para ihop!' : `${count} fulla potter i Para ihop!`,
        teamColor: team.color,
        tone: 'violet',
      });
    } else if (boldestWin) {
      stats.push({
        id: 'daredevil',
        icon: '🎲',
        label: 'Kvällens våghals',
        headline: boldestWin.team.name,
        detail:
          boldestWin.marginPct === 0
            ? `Vågade exakt-gissning och tog +${boldestWin.points} p!`
            : `Satte ett snävt ±${boldestWin.marginPct}%-intervall (+${boldestWin.points} p)`,
        teamColor: boldestWin.team.color,
        tone: 'cyan',
      });
    }

    // 4. Rekordrunda (högsta enskilda poängskörd)
    if (biggestSingle && roundsPlayed >= 2) {
      stats.push({
        id: 'record-round',
        icon: '💥',
        label: 'Största poängskörden',
        headline: `${biggestSingle.team.name} · +${biggestSingle.points} p`,
        detail: `Fråga #${biggestSingle.roundNumber}: ${biggestSingle.title}`,
        teamColor: biggestSingle.team.color,
        tone: 'gold',
      });
    }

    // 5. Toppstrid / rysare ELLER svåraste frågan / träffprocent
    if (sortedTeams.length >= 2 && leaderScore > 0) {
      const second = sortedTeams[1]!;
      const topGap = leaderScore - second.score;
      if (topGap === 0) {
        stats.push({
          id: 'race-drama',
          icon: '⚔️',
          label: 'Delad ledning!',
          headline: `${sortedTeams[0]!.name} & ${second.name}`,
          detail: `Helt lika i topp på ${leaderScore} p`,
          tone: 'violet',
        });
      } else if (topGap <= 4) {
        stats.push({
          id: 'race-drama',
          icon: '⚡',
          label: 'Rysare i toppen',
          headline: `Bara ${topGap} p skiljer #1 och #2`,
          detail: `${second.name} jagar ${sortedTeams[0]!.name}`,
          teamColor: second.color,
          tone: 'cyan',
        });
      }
    }

    // 6. Svåraste frågan eller samlad träffprocent som reserv om vi har färre än 4 kort
    if (stats.length < 4 && roundsPlayed >= 2) {
      const byDifficulty = [...roundHistory].map((r) => {
        const scoredCount = r.outcomes.filter((o) => activeTeamMap.has(o.teamId) && o.scored && o.points > 0).length;
        return { entry: r, scoredCount };
      });
      byDifficulty.sort((a, b) => a.scoredCount - b.scoredCount || b.entry.roundNumber - a.entry.roundNumber);
      const hardest = byDifficulty[0];
      if (hardest && hardest.scoredCount < sortedTeams.length) {
        stats.push({
          id: 'hardest-question',
          icon: '🧠',
          label: 'Klurigaste frågan hittills',
          headline: `Fråga #${hardest.entry.roundNumber}`,
          detail:
            hardest.scoredCount === 0
              ? `Ingen satte "${hardest.entry.title}"`
              : `Bara ${hardest.scoredCount} av ${sortedTeams.length} lag tog poäng`,
          tone: 'violet',
        });
      }
    }

    if (stats.length < 4 && overallHitRatePct !== null) {
      stats.push({
        id: 'overall-pace',
        icon: '📈',
        label: 'Kvällens tempo',
        headline: `${overallHitRatePct} % träffrate`,
        detail: `${totalPointsAwarded} poäng utdelade på ${roundsPlayed} ${roundsPlayed === 1 ? 'fråga' : 'frågor'}`,
        tone: 'emerald',
      });
    }
  }

  return {
    standings,
    lastRound,
    roundsPlayed,
    totalPointsAwarded,
    overallHitRatePct,
    isTiedForLead,
    leadChangedLastRound,
    stats: stats.slice(0, 4),
    progression: {
      roundNumbers,
      series,
      maxPoints,
    },
  };
}

export interface NewYearSnapshot {
  code: string;
  version: number;
  title: string;
  subtitle: string;
  phase: NewYearPhase;
  teams: NewYearTeam[];
  announcement: NewYearAnnouncement | null;
  roundHistory: NewYearRoundHistoryEntry[];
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
  | { type: 'show_standings' }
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
