/**
 * Delade typer, konstanter och poängregler för Live Team Mode (/live).
 *
 * Delas mellan klienten (src/) och API-servern (server/), så filen får inte ha några
 * beroenden utanför shared/ och måste vara kompatibel med Node 22 --experimental-strip-types.
 */

import type { ClueType } from './scoring.ts';
import type {
  MusicFieldGrade,
  MusicGradingTeamRow,
  MusicRoundHistorySummary,
  MusicTeamRoundAnswer,
  MusicTeamStatusPublic,
  MusicTrack,
  MusicTrackPublic,
} from './musicQuiz.ts';
import type {
  LiveConfidenceRoundView,
  LiveMatchRoundView,
  LivePortraitRoundView,
  LiveTrueFalseRoundView,
} from './partyMechanics.ts';
import type {
  IntroQuizItem,
  LiveItemKind,
  LiveQuizItem,
} from './quizPack.ts';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;
export const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{4,6}$/;

export const MIN_LIVE_ROUNDS = 1;
export const MAX_LIVE_ROUNDS = 20;
export const DEFAULT_LIVE_ROUNDS = 8;

export const ALLOWED_ROUND_SECONDS = [60, 90, 120, 180] as const;
export const DEFAULT_ROUND_SECONDS = 120;
export const MIN_ROUND_SECONDS = 15;
export const MAX_ROUND_SECONDS = 600;

export const FIRST_SOLVE_BONUS = 2;
export const GEO_READY_COUNTDOWN_MS = 3000;
export const AUTO_END_DELAY_MS = 3500;

/**
 * Balanserad 20 p-heltalsskala för Livslinjen Live (exakt ÷ 25 av 500 p-skalan,
 * 100 % bibehållen relativ poängfördelning). Matchar Musikquiz, Vem är det?,
 * Intervallgissning och Para ihop i blandade rum.
 * Solo-läget och delade solo-quiz (/q/...) behåller sin egen skala i shared/scoring.ts.
 */
export const LIVE_TIER_BASE_POINTS: Record<string, number> = {
  easy: 16,
  standard: 20,
  hard: 24,
  very_hard: 30,
};

export const LIVE_CLUE_COSTS: Record<ClueType, number> = {
  profile: 2,
  occupation: 3,
  initials: 4,
  wikiSummary: 6,
  portrait: 7,
};

export const LIVE_WRONG_GUESS_PENALTY = 2;
export const LIVE_MIN_SOLVED_ROUND_SCORE = 2;

export const MAX_TEAMS_PER_ROOM = 30;
export const MAX_TEAM_NAME_LENGTH = 28;

export const TEAM_COLORS: readonly string[] = [
  '#2563eb',
  '#dc2626',
  '#16a34a',
  '#d97706',
  '#9333ea',
  '#0891b2',
  '#db2777',
  '#4f46e5',
  '#ea580c',
  '#0d9488',
  '#65a30d',
  '#be123c',
];

export type LiveMode = 'geo' | 'music' | 'mixed';
export type LivePhase =
  | 'lobby'
  | 'intro'
  | 'question'
  | 'music_part1'
  | 'music_part2'
  | 'music_grading'
  | 'confidence'
  | 'portrait'
  | 'match'
  | 'true_false'
  | 'reveal'
  | 'leaderboard'
  | 'finished';
export type TeamRoundStatus = 'thinking' | 'solved' | 'surrendered' | 'timeout';
export type LiveRole = 'screen' | 'host' | 'team';

export interface LiveTeamPublic {
  id: string;
  name: string;
  color: string;
  totalScore: number;
  solvedCount: number;
  totalSolveMs: number;
  rank: number;
  prevRank: number | null;
  currentStatus: TeamRoundStatus;
  currentCluesCount: number;
  currentWrongCount: number;
  scoreAdjustment?: number;
  lastRoundScore?: number;
  lastRoundBaseScore?: number;
  lastRoundTimeBonus?: number;
  lastRoundSolved?: boolean;
  roundOutcomes?: Array<'solved' | 'missed'>;
  roundDots?: Array<{
    kind: Exclude<LiveItemKind, 'intro'>;
    points: number;
    solved: boolean;
    highlight?: boolean;
  }>;
  musicRoundOutcomes?: Array<{ artist: MusicFieldGrade; title: MusicFieldGrade }>;
  musicHitsCount?: number;
  currentStreak?: number;
  bestStreak?: number;
  totalCluesUsed?: number;
  totalWrongGuesses?: number;
}

export interface LiveTeamRevealDetail {
  teamId: string;
  teamName: string;
  teamColor: string;
  status: TeamRoundStatus;
  cluesUsed: ClueType[];
  wrongGuessIds: string[];
  baseScore: number;
  timeBonus: number;
  roundScore: number;
  solveMs: number | null;
}

export interface LiveHostTeamDetail extends LiveTeamRevealDetail {
  pin: string;
  totalScore: number;
  solvedCount: number;
  rank: number;
  scoreAdjustment?: number;
}

export interface LiveMusicActivityMeta {
  phase: 'intro' | 'chorus';
  trackNumber: number;
  artistAction?: 'locked' | 'updated' | 'cleared';
  titleAction?: 'locked' | 'updated' | 'cleared';
  artistText?: string;
  titleText?: string;
  resetArtistTime?: boolean;
  resetTitleTime?: boolean;
}

export interface LiveActivityEvent {
  id: string;
  at: number;
  elapsedMs?: number;
  teamId: string;
  teamName: string;
  teamColor: string;
  type:
    | 'joined'
    | 'clue'
    | 'wrong_guess'
    | 'solved'
    | 'surrendered'
    | 'kicked'
    | 'music_locked'
    | 'score_adjusted'
    | 'confidence_answered'
    | 'portrait_answered'
    | 'match_answered'
    | 'true_false_answered';
  detail?: string;
  hostMusicMeta?: LiveMusicActivityMeta;
}

export interface LiveScreenGhost {
  teamId: string;
  teamName: string;
  teamColor: string;
  personId: string;
}

export interface LiveSelfRoundHistoryEntry {
  roundIndex: number;
  personId: string;
  status: TeamRoundStatus;
  baseScore: number;
  timeBonus: number;
  roundScore: number;
  solveMs: number | null;
}

export interface LiveSelfTeamState {
  id: string;
  name: string;
  color: string;
  pin: string;
  totalScore: number;
  solvedCount: number;
  rank: number;
  prevRank: number | null;
  currentRound: {
    status: TeamRoundStatus;
    purchasedClues: ClueType[];
    wrongGuessIds: string[];
    baseScore: number;
    timeBonus: number;
    roundScore: number;
    solveMs: number | null;
  };
  history: LiveSelfRoundHistoryEntry[];
}

export interface LiveRoundHistorySummary {
  roundIndex: number;
  personId: string;
  solvedCount: number;
  totalTeams: number;
  fastestTeamName?: string;
  fastestTeamColor?: string;
  fastestSolveMs?: number;
}

export interface LiveHighlightStats {
  fastestSolve?: {
    teamName: string;
    teamColor: string;
    solveMs: number;
    roundIndex: number;
    personId: string;
  };
  sharpestTeam?: {
    teamName: string;
    teamColor: string;
    avgClues: number;
    solvedCount: number;
  };
  bestStreakTeam?: {
    teamName: string;
    teamColor: string;
    streak: number;
  };
  mostGuessesTeam?: {
    teamName: string;
    teamColor: string;
    wrongGuesses: number;
  };
}

export interface LiveHostPlaylistEntry {
  index: number;
  id: string;
  kind: LiveItemKind;
  label: string;
  sublabel?: string;
  played: boolean;
  isTest?: boolean;
}

export interface LiveUnifiedRoundHistoryEntry {
  roundNumber: number;
  itemIndex: number;
  itemId: string;
  kind: Exclude<LiveItemKind, 'intro'>;
  title: string;
  answerSummary: string;
  personId?: string;
  fastestTeamName?: string;
  fastestTeamColor?: string;
  fastestSolveMs?: number;
  topTeamName?: string;
  topTeamColor?: string;
  topScore?: number;
  solvedCount: number;
  totalTeams: number;
}

export interface LiveScoreProgression {
  roundNumbers: number[];
  series: Array<{ teamId: string; teamName: string; teamColor: string; points: number[] }>;
  maxPoints: number;
}

export interface LiveAnnouncement {
  id: string;
  text: string;
  sentAt: number;
}

export interface LiveRoomSnapshot {
  code: string;
  name: string;
  phase: LivePhase;
  role: LiveRole;
  revision?: number;
  serverNow: number;
  roundIndex: number;
  totalRounds: number;
  roundDurationSeconds: number;
  roundStartedAt: number | null;
  roundEndsAt: number | null;
  pausedAt: number | null;
  remainingMs: number;
  autoEndAt: number | null;
  currentPersonId: string | null;
  currentPersonIsLiving: boolean;
  /** Active item metadata for unified playlist / mixed rooms. */
  currentItemId?: string | null;
  currentItemKind?: LiveItemKind | null;
  /** True when the active round is a practice/test round (0 real points). */
  currentRoundIsTest?: boolean;
  questionNumber?: number;
  totalQuestions?: number;
  totalTestQuestions?: number;
  hasMoreQuestions?: boolean;
  playedItemIds?: string[];
  announcement?: LiveAnnouncement | null;
  activeIntro?: IntroQuizItem | null;
  activeConfidenceRound?: LiveConfidenceRoundView | null;
  activePortraitRound?: LivePortraitRoundView | null;
  activeMatchRound?: LiveMatchRoundView | null;
  activeTrueFalseRound?: LiveTrueFalseRoundView | null;
  /** Extra non-people.json names for "Vem är det?" autocomplete, room-scoped to avoid spoilers. */
  customSearchNames?: string[];
  hostPlaylist?: LiveHostPlaylistEntry[];
  unifiedRoundHistory?: LiveUnifiedRoundHistoryEntry[];
  progression?: LiveScoreProgression;
  teams: LiveTeamPublic[];
  revealDetails?: LiveTeamRevealDetail[];
  screenLiveGhosts?: LiveScreenGhost[];
  screenActivityFeed?: LiveActivityEvent[];
  hostTeams?: LiveHostTeamDetail[];
  activityFeed?: LiveActivityEvent[];
  selfTeam?: LiveSelfTeamState;
  /** Present when phase === 'leaderboard' or 'finished'. */
  roundHistory?: LiveRoundHistorySummary[];
  /** Fun superlatives computed across completed rounds (leaderboard / finished). */
  highlights?: LiveHighlightStats;
  /** Full ordered person IDs in the room (populated ONLY for role === 'host' in geo mode). */
  hostPersonIds?: string[];
  /** Standalone geo round indices marked as practice/test rounds (populated ONLY for role === 'host'). */
  hostTestRoundIndices?: number[];
  /** Pre-selected Music Quiz tracks queued for after Geo finishes (populated ONLY for role === 'host' in geo mode). */
  hostQueuedMusicTracks?: MusicTrack[];
  /** Active quiz mode for this room ('geo' = Livslinjen, 'music' = Musikquiz). */
  mode?: LiveMode;
  /** Music quiz state (populated when mode === 'music'). */
  musicTrackIndex?: number;
  musicTotalTracks?: number;
  musicCurrentTrack?: MusicTrackPublic | null;
  musicHostTracks?: MusicTrackPublic[];
  musicTeamStatuses?: MusicTeamStatusPublic[];
  musicGradingTeams?: MusicGradingTeamRow[];
  musicSelfAnswer?: MusicTeamRoundAnswer;
  musicRoundHistory?: MusicRoundHistorySummary[];
  musicCountdownDurationSeconds?: number | null;
}

export interface LiveRoomPublicInfo {
  code: string;
  name: string;
  mode?: LiveMode;
  phase: LivePhase;
  totalRounds: number;
  totalTestQuestions?: number;
  roundDurationSeconds: number;
  teams: Array<{ id: string; name: string; color: string }>;
}

export interface CreateLiveRoomRequest {
  name?: string;
  mode?: LiveMode;
  packId?: string;
  items?: LiveQuizItem[];
  extraSearchNames?: string[];
  includeIntro?: boolean;
  welcomeText?: string;
  personIds?: string[];
  livingPersonIds?: string[];
  /** Standalone geo round indices marked as practice/test rounds (0 real points). */
  testRoundIndices?: number[];
  roundDurationSeconds?: number;
  musicTracks?: MusicTrack[];
  /** Optional pre-selected Music Quiz tracks to use when switching from Geo to Music. */
  queuedMusicTracks?: MusicTrack[];
}

export interface CreateLiveRoomResponse {
  code: string;
  hostToken: string;
  name: string;
  totalRounds: number;
  totalTestQuestions?: number;
  roundDurationSeconds: number;
}

export interface JoinLiveTeamResponse {
  teamId: string;
  teamToken: string;
  pin: string;
  snapshot: LiveRoomSnapshot;
}

export interface HostActionRequest {
  action:
    | 'start'
    | 'start_item'
    | 'pause'
    | 'resume'
    | 'add_time'
    | 'end_round'
    | 'show_leaderboard'
    | 'next_round'
    | 'kick_team'
    | 'adjust_score'
    | 'announce'
    | 'clear_announcement'
    | 'lock_confidence_round'
    | 'reveal_confidence_guesses'
    | 'reveal_confidence_round'
    | 'advance_portrait_step'
    | 'lock_portrait_round'
    | 'reveal_portrait_round'
    | 'lock_match_round'
    | 'reveal_match_round'
    | 'lock_true_false_round'
    | 'reveal_true_false_answers'
    | 'reveal_true_false_round'
    | 'start_music_part2'
    | 'start_music_countdown'
    | 'cancel_music_countdown'
    | 'lock_music_round'
    | 'grade_music_field'
    | 'grade_music_text'
    | 'reveal_music_round'
    | 'skip_music_track'
    | 'finish_music_quiz'
    | 'skip_geo_round'
    | 'finish_geo_quiz'
    | 'set_music_phase'
    | 'switch_to_music'
    | 'toggle_test_round';
  itemIndex?: number;
  itemId?: string;
  teamId?: string;
  delta?: number;
  reason?: string;
  seconds?: number;
  trackIndex?: number;
  roundIndex?: number;
  resetScores?: boolean;
  field?: 'artist' | 'title';
  grade?: MusicFieldGrade;
  phase?: 'music_part1' | 'music_part2' | 'music_grading' | 'reveal' | 'leaderboard';
  text?: string;
  approved?: boolean;
  tracks?: MusicTrack[];
  name?: string;
}

export function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\s-]+/g, '').trim().toUpperCase();
}

export function isValidRoomCode(raw: unknown): raw is string {
  return typeof raw === 'string' && ROOM_CODE_RE.test(raw);
}

export function isValidTeamPin(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{4}$/.test(raw);
}

export function getLiveBasePoints(tier: string): number {
  return LIVE_TIER_BASE_POINTS[tier] ?? LIVE_TIER_BASE_POINTS.standard!;
}

export function computeLiveRoundDeductions(
  purchasedClues: Iterable<ClueType>,
  wrongGuessesCount: number
): { cluesCost: number; wrongCost: number } {
  let cluesCost = 0;
  for (const clue of purchasedClues) {
    cluesCost += LIVE_CLUE_COSTS[clue] ?? 0;
  }
  const wrongCost = Math.max(0, wrongGuessesCount) * LIVE_WRONG_GUESS_PENALTY;
  return { cluesCost, wrongCost };
}

export function computeLiveBaseRoundScore(
  tier: string,
  purchasedClues: Iterable<ClueType>,
  wrongGuessesCount: number
): number {
  const base = getLiveBasePoints(tier);
  const { cluesCost, wrongCost } = computeLiveRoundDeductions(purchasedClues, wrongGuessesCount);
  return Math.max(LIVE_MIN_SOLVED_ROUND_SCORE, base - cluesCost - wrongCost);
}

export function computeLiveRoundScore(
  tier: string,
  purchasedClues: Iterable<ClueType>,
  wrongGuessesCount: number,
  isFirstSolve: boolean
): { baseScore: number; timeBonus: number; totalScore: number } {
  const baseScore = computeLiveBaseRoundScore(tier, purchasedClues, wrongGuessesCount);
  const timeBonus = isFirstSolve ? FIRST_SOLVE_BONUS : 0;
  return {
    baseScore,
    timeBonus,
    totalScore: baseScore + timeBonus,
  };
}

export function sortLiveStandings<
  T extends { totalScore: number; solvedCount: number; totalSolveMs: number; joinedAt: number }
>(teams: T[]): T[] {
  return [...teams].sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.solvedCount !== a.solvedCount) return b.solvedCount - a.solvedCount;
    if (a.totalSolveMs !== b.totalSolveMs) return a.totalSolveMs - b.totalSolveMs;
    return a.joinedAt - b.joinedAt;
  });
}
