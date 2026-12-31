/**
 * Realtidsmotor för Live Team Mode (/live) med SSE-synk och SQLite-persistens.
 *
 * Kompatibel med Node 22 --experimental-strip-types (inga enums eller parameter properties).
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import type { QuizStore } from './db.ts';
import { MAX_QUIZ_NAME_LENGTH, sanitizeDisplayName } from '../shared/customQuiz.ts';
import { generateRandomPlayerName, generateRandomQuizName } from '../shared/randomName.ts';
import type { ClueType } from '../shared/scoring.ts';
import {
  AUTO_END_DELAY_MS,
  DEFAULT_ROUND_SECONDS,
  GEO_READY_COUNTDOWN_MS,
  MAX_LIVE_ROUNDS,
  MAX_ROUND_SECONDS,
  MAX_TEAMS_PER_ROOM,
  MAX_TEAM_NAME_LENGTH,
  MIN_LIVE_ROUNDS,
  MIN_ROUND_SECONDS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  TEAM_COLORS,
  computeLiveRoundScore,
  isValidRoomCode,
  isValidTeamPin,
  normalizeRoomCode,
  sortLiveStandings,
  type CreateLiveRoomRequest,
  type CreateLiveRoomResponse,
  type HostActionRequest,
  type JoinLiveTeamResponse,
  type LiveAnnouncement,
  type LiveActivityEvent,
  type LiveHighlightStats,
  type LiveHostPlaylistEntry,
  type LiveHostTeamDetail,
  type LiveMode,
  type LiveMusicActivityMeta,
  type LivePhase,
  type LiveRole,
  type LiveRoomPublicInfo,
  type LiveRoomSnapshot,
  type LiveRoundHistorySummary,
  type LiveScoreProgression,
  type LiveScreenGhost,
  type LiveSelfRoundHistoryEntry,
  type LiveTeamPublic,
  type LiveTeamRevealDetail,
  type LiveUnifiedRoundHistoryEntry,
  type TeamRoundStatus,
} from '../shared/liveRoom.ts';
import {
  DEFAULT_PORTRAIT_STEP_SECONDS,
  DEFAULT_TRUE_FALSE_POINTS,
  DEFAULT_TRUE_FALSE_SECONDS,
  computeConfidenceInterval,
  getConfidenceRevealTimings,
  getMatchRevealDurationMs,
  getPortraitStepPoints,
  getTrueFalseRevealTimings,
  isPortraitGuessCorrect,
  isValidConfidenceMargin,
  normalizePortraitGuess,
  scoreConfidenceGuess,
  scoreMatchMapping,
  scoreTrueFalseChoice,
  type ConfidenceSubmission,
  type ConfidenceTeamResult,
  type LiveConfidenceRoundView,
  type LiveConfidenceStatus,
  type LiveMatchRoundView,
  type LiveMatchStatus,
  type LivePortraitRoundView,
  type LivePortraitStatus,
  type LiveTrueFalseRoundView,
  type LiveTrueFalseStatus,
  type MatchPairItem,
  type MatchPublicWork,
  type MatchSubmission,
  type MatchTeamResult,
  type PortraitStep,
  type PortraitSubmission,
  type PortraitTeamResult,
  type TrueFalseStyle,
  type TrueFalseSubmission,
  type TrueFalseTeamResult,
} from '../shared/partyMechanics.ts';
import {
  getQuizItemLabel,
  validateQuizItems,
  type ConfidenceQuizItem,
  type IntroQuizItem,
  type LiveItemKind,
  type LiveQuizItem,
  type MatchQuizItem,
  type PortraitQuizItem,
} from '../shared/quizPack.ts';
import {
  MAX_MUSIC_TRACKS,
  MUSIC_COUNTDOWN_MAX_SECONDS,
  MUSIC_COUNTDOWN_MIN_SECONDS,
  MUSIC_COUNTDOWN_SECONDS,
  autoGradeMusicAnswer,
  createEmptyMusicAnswer,
  isMusicSpeedBonusLost,
  normalizeMusicText,
  sanitizeMusicInput,
  scoreMusicRound,
  type MusicFieldGrade,
  type MusicGradingTeamRow,
  type MusicRoundHistorySummary,
  type MusicTeamRoundAnswer,
  type MusicTeamStatusPublic,
  type MusicTextOverrides,
  type MusicTrack,
  type MusicTrackPublic,
} from '../shared/musicQuiz.ts';

const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MUSIC_COUNTDOWN_GRACE_MS = 800;
const PERSON_ID_RE = /^Q\d{1,12}$/;
const VALID_CLUES = new Set<ClueType>(['profile', 'occupation', 'initials', 'wikiSummary', 'portrait']);

export class LiveHttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface TeamRoundRecord {
  status: TeamRoundStatus;
  purchasedClues: ClueType[];
  wrongGuessIds: string[];
  baseScore: number;
  timeBonus: number;
  roundScore: number;
  solveMs: number | null;
}

interface StoredTeam {
  id: string;
  token: string;
  pin: string;
  name: string;
  color: string;
  joinedAt: number;
  prevRank: number | null;
  scoreAdjustment?: number;
  rounds: Record<number, TeamRoundRecord>;
}

interface StoredConfidenceRound {
  questionId: string;
  prompt: string;
  unit: string;
  hint?: string;
  explanation?: string;
  answer: number;
  allowNegative?: boolean;
  timeLimitSec: number | null;
  status: LiveConfidenceStatus;
  startedAt: number;
  endsAt: number | null;
  pausedRemainingMs: number | null;
  revealNonce: number;
  revealAnswerAt: number | null;
  submissions: Record<string, ConfidenceSubmission>;
  results: ConfidenceTeamResult[] | null;
  scored: boolean;
}

interface StoredPortraitRound {
  questionId: string;
  personId?: string;
  name: string;
  aliases: string[];
  lifespan: string;
  memorialLabel?: string;
  imageUrl: string;
  clues: [string, string, string];
  summary: string;
  status: LivePortraitStatus;
  step: PortraitStep;
  stepDurationSec: number | null;
  stepEndsAt: number | null;
  pausedRemainingMs: number | null;
  startedAt: number;
  submissions: Record<string, PortraitSubmission>;
  results: PortraitTeamResult[] | null;
  scored: boolean;
}

interface StoredMatchRound {
  setId: string;
  title: string;
  subtitle: string;
  pairs: MatchPairItem[];
  distractors: MatchPublicWork[];
  workOrder: string[];
  status: LiveMatchStatus;
  timeLimitSec: number | null;
  startedAt: number;
  endsAt: number | null;
  pausedRemainingMs: number | null;
  revealNonce: number;
  revealAnswerAt: number | null;
  submissions: Record<string, MatchSubmission>;
  results: MatchTeamResult[] | null;
  scored: boolean;
}

interface StoredTrueFalseRound {
  questionId: string;
  statement: string;
  style: TrueFalseStyle;
  attribution?: string;
  answer: boolean;
  explanation?: string;
  points: number;
  timeLimitSec: number | null;
  status: LiveTrueFalseStatus;
  startedAt: number;
  endsAt: number | null;
  pausedRemainingMs: number | null;
  revealNonce: number;
  revealAnswerAt: number | null;
  submissions: Record<string, TrueFalseSubmission>;
  results: TrueFalseTeamResult[] | null;
  scored: boolean;
}

interface StoredRoom {
  code: string;
  name: string;
  hostToken: string;
  mode?: LiveMode;
  revision?: number;
  personIds: string[];
  livingPersonIds: string[];
  /** Standalone geo round indices marked as practice/test rounds (0 real points). */
  testRoundIndices?: number[];
  roundDurationSeconds: number;
  phase: LivePhase;
  roundIndex: number;
  roundStartedAt: number | null;
  roundEndsAt: number | null;
  pausedAt: number | null;
  remainingMsAtPause: number | null;
  totalPausedMs: number;
  autoEndAt: number | null;
  teams: StoredTeam[];
  activityFeed: LiveActivityEvent[];
  musicTracks?: MusicTrack[];
  queuedMusicTracks?: MusicTrack[];
  musicRoundIndex?: number;
  musicRounds?: Record<number, Record<string, MusicTeamRoundAnswer>>;
  musicOverrides?: Record<number, MusicTextOverrides>;
  musicCountdownDurationSeconds?: number | null;
  carryOverScores?: Record<string, number>;
  /** Unified playlist fields (present for pack/mixed rooms). */
  items?: LiveQuizItem[];
  playedItemIndices?: number[];
  skippedItemIndices?: number[];
  completedOrder?: number[];
  extraSearchNames?: string[];
  announcement?: LiveAnnouncement | null;
  confidenceRounds?: Record<number, StoredConfidenceRound>;
  portraitRounds?: Record<number, StoredPortraitRound>;
  matchRounds?: Record<number, StoredMatchRound>;
  trueFalseRounds?: Record<number, StoredTrueFalseRound>;
  createdAt: number;
  updatedAt: number;
}

interface Subscriber {
  id: string;
  role: LiveRole;
  teamId?: string;
  token?: string;
  res: ServerResponse;
}

export interface LiveRoomManagerOptions {
  personTiers?: Map<string, string>;
  now?: () => number;
  autoEndDelayMs?: number;
  geoReadyCountdownMs?: number;
  musicCountdownGraceMs?: number;
  /** Test-hook för snabbare auto-timer i "Vem är det?" (ms per steg). */
  portraitStepMs?: number;
}

function shuffleWorkIds(ids: readonly string[]): string[] {
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  if (arr.length > 1 && arr.every((id, idx) => id === ids[idx])) {
    arr.push(arr.shift()!);
  }
  return arr;
}

function generateRoomCode(): string {
  const bytes = randomBytes(ROOM_CODE_LENGTH);
  let out = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    out += ROOM_CODE_ALPHABET[bytes[i]! % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

function generateTeamPin(): string {
  const num = randomBytes(2).readUInt16BE(0) % 10000;
  return String(num).padStart(4, '0');
}

function createEmptyRoundRecord(): TeamRoundRecord {
  return {
    status: 'thinking',
    purchasedClues: [],
    wrongGuessIds: [],
    baseScore: 0,
    timeBonus: 0,
    roundScore: 0,
    solveMs: null,
  };
}

export class LiveRoomManager {
  private store: QuizStore;
  private personTiers?: Map<string, string>;
  private knownIds?: Set<string>;
  private now: () => number;
  private autoEndDelayMs: number;
  private geoReadyCountdownMs: number;
  private musicCountdownGraceMs: number;
  private portraitStepMs?: number;

  private rooms = new Map<string, StoredRoom>();
  private subscribers = new Map<string, Set<Subscriber>>();
  private roundTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private autoEndTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private keepaliveInterval: ReturnType<typeof setInterval>;
  private disposed = false;

  constructor(store: QuizStore, options: LiveRoomManagerOptions = {}) {
    this.store = store;
    this.personTiers = options.personTiers;
    this.knownIds = options.personTiers ? new Set(options.personTiers.keys()) : undefined;
    this.now = options.now ?? (() => Date.now());
    this.autoEndDelayMs = options.autoEndDelayMs ?? AUTO_END_DELAY_MS;
    this.geoReadyCountdownMs = options.geoReadyCountdownMs ?? GEO_READY_COUNTDOWN_MS;
    this.musicCountdownGraceMs = options.musicCountdownGraceMs ?? DEFAULT_MUSIC_COUNTDOWN_GRACE_MS;
    this.portraitStepMs = options.portraitStepMs;

    this.restoreFromStore();

    this.keepaliveInterval = setInterval(() => {
      this.sendKeepalives();
    }, 20_000);
    this.keepaliveInterval.unref?.();
  }

  private restoreFromStore(): void {
    const cutoff = this.now() - ROOM_TTL_MS;
    this.store.pruneExpiredLiveRooms(cutoff);
    const rows = this.store.loadActiveLiveRooms(cutoff);
    for (const row of rows) {
      try {
        const room = JSON.parse(row.stateJson) as StoredRoom;
        if (!room || typeof room.code !== 'string') continue;
        this.rooms.set(room.code, room);
        if (room.phase === 'question' && !room.pausedAt && room.roundEndsAt !== null) {
          if (room.roundEndsAt <= this.now()) {
            this.finalizeRound(room);
          } else {
            this.scheduleRoundEnd(room);
            this.checkAutoEnd(room);
          }
        } else if (
          this.isMusicActiveContext(room) &&
          (room.phase === 'music_part1' || room.phase === 'music_part2') &&
          room.roundEndsAt !== null
        ) {
          if (room.roundEndsAt <= this.now()) {
            this.finalizeMusicCountdown(room);
          } else {
            this.scheduleMusicCountdownEnd(room);
          }
        } else if (room.phase === 'portrait') {
          const pRound = room.portraitRounds?.[room.roundIndex];
          if (pRound && pRound.status === 'active' && pRound.stepEndsAt !== null) {
            if (pRound.stepEndsAt <= this.now()) {
              this.advancePortraitOnTimer(room);
            } else {
              this.schedulePortraitStepTimer(room);
            }
          }
        }
      } catch {
        // Ignorera korrupt rad
      }
    }
  }

  private persist(room: StoredRoom): void {
    room.revision = (room.revision ?? 0) + 1;
    room.updatedAt = this.now();
    this.store.saveLiveRoom(room.code, JSON.stringify(room), room.updatedAt);
  }

  private clearRoomTimers(code: string): void {
    const rt = this.roundTimers.get(code);
    if (rt) {
      clearTimeout(rt);
      this.roundTimers.delete(code);
    }
    const at = this.autoEndTimers.get(code);
    if (at) {
      clearTimeout(at);
      this.autoEndTimers.delete(code);
    }
  }

  private clearAutoEndTimer(room: StoredRoom): void {
    const at = this.autoEndTimers.get(room.code);
    if (at) {
      clearTimeout(at);
      this.autoEndTimers.delete(room.code);
    }
    room.autoEndAt = null;
  }

  private scheduleRoundEnd(room: StoredRoom): void {
    const existing = this.roundTimers.get(room.code);
    if (existing) clearTimeout(existing);

    if (room.phase !== 'question' || room.pausedAt || room.roundEndsAt === null) {
      this.roundTimers.delete(room.code);
      return;
    }

    const delay = Math.max(0, room.roundEndsAt - this.now());
    const timer = setTimeout(() => {
      this.roundTimers.delete(room.code);
      if (this.disposed) return;
      const current = this.rooms.get(room.code);
      if (!current || current.phase !== 'question' || current.pausedAt) return;
      this.finalizeRound(current);
      this.broadcast(current);
    }, delay);
    timer.unref?.();
    this.roundTimers.set(room.code, timer);
  }

  private checkAutoEnd(room: StoredRoom): void {
    if (room.phase !== 'question' || room.pausedAt) {
      this.clearAutoEndTimer(room);
      return;
    }
    if (room.teams.length === 0) {
      this.clearAutoEndTimer(room);
      return;
    }
    const allDone = room.teams.every((t) => {
      const r = t.rounds[room.roundIndex];
      return r && r.status !== 'thinking';
    });

    if (!allDone) {
      this.clearAutoEndTimer(room);
      return;
    }

    if (room.autoEndAt !== null) return; // Redan schemalagd

    room.autoEndAt = this.now() + this.autoEndDelayMs;
    const timer = setTimeout(() => {
      this.autoEndTimers.delete(room.code);
      if (this.disposed) return;
      const current = this.rooms.get(room.code);
      if (!current || current.phase !== 'question' || current.pausedAt) return;
      this.finalizeRound(current);
      this.broadcast(current);
    }, this.autoEndDelayMs);
    timer.unref?.();
    this.autoEndTimers.set(room.code, timer);
  }

  private finalizeRound(room: StoredRoom): void {
    this.clearRoomTimers(room.code);
    room.autoEndAt = null;
    room.pausedAt = null;
    room.remainingMsAtPause = 0;

    for (const team of room.teams) {
      const rec = team.rounds[room.roundIndex] ?? createEmptyRoundRecord();
      if (rec.status === 'thinking') {
        rec.status = 'timeout';
        rec.baseScore = 0;
        rec.timeBonus = 0;
        rec.roundScore = 0;
      }
      team.rounds[room.roundIndex] = rec;
    }

    room.phase = 'reveal';
    if (this.isUnifiedRoom(room)) {
      this.markItemCompleted(room, room.roundIndex);
    }
    this.persist(room);
  }

  private getRoomOrThrow(rawCode: string): StoredRoom {
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) throw new LiveHttpError(404, 'Room not found');
    const room = this.rooms.get(code);
    if (!room) throw new LiveHttpError(404, 'Room not found');
    return room;
  }

  private getTeamByTokenOrThrow(room: StoredRoom, token: string | undefined): StoredTeam {
    if (!token) throw new LiveHttpError(401, 'Missing team token');
    const team = room.teams.find((t) => t.token === token);
    if (!team) throw new LiveHttpError(401, 'Invalid team token');
    return team;
  }

  private clearMusicCountdown(room: StoredRoom): void {
    this.clearRoomTimers(room.code);
    room.roundEndsAt = null;
    room.musicCountdownDurationSeconds = null;
  }

  private finalizeMusicCountdown(room: StoredRoom): void {
    if (room.phase === 'music_part1') {
      this.clearMusicCountdown(room);
      room.phase = 'music_part2';
      this.persist(room);
      this.broadcast(room);
    } else if (room.phase === 'music_part2') {
      this.clearMusicCountdown(room);
      this.evaluateAndScoreCurrentMusicRound(room);
      room.phase = 'music_grading';
      this.persist(room);
      this.broadcast(room);
    }
  }

  private scheduleMusicCountdownEnd(room: StoredRoom): void {
    const existing = this.roundTimers.get(room.code);
    if (existing) clearTimeout(existing);

    if (
      !this.isMusicActiveContext(room) ||
      (room.phase !== 'music_part1' && room.phase !== 'music_part2') ||
      room.roundEndsAt === null
    ) {
      this.roundTimers.delete(room.code);
      return;
    }

    const expectedEndsAt = room.roundEndsAt;
    const expectedPhase = room.phase;
    const delay = Math.max(0, expectedEndsAt - this.now()) + this.musicCountdownGraceMs;
    const timer = setTimeout(() => {
      this.roundTimers.delete(room.code);
      if (this.disposed) return;
      const current = this.rooms.get(room.code);
      if (
        !current ||
        !this.isMusicActiveContext(current) ||
        current.phase !== expectedPhase ||
        current.roundEndsAt !== expectedEndsAt
      ) {
        return;
      }
      this.finalizeMusicCountdown(current);
    }, delay);
    timer.unref?.();
    this.roundTimers.set(room.code, timer);
  }

  private computeRemainingMs(room: StoredRoom, nowMs: number): number {
    if (room.phase === 'portrait') {
      const pr = room.portraitRounds?.[room.roundIndex];
      if (!pr || pr.status !== 'active') return 0;
      if (pr.pausedRemainingMs !== null) return Math.max(0, pr.pausedRemainingMs);
      if (pr.stepEndsAt === null) return 0;
      return Math.max(0, pr.stepEndsAt - nowMs);
    }
    if (room.phase === 'confidence') {
      const cr = room.confidenceRounds?.[room.roundIndex];
      if (!cr || cr.status !== 'answering') return 0;
      if (cr.endsAt === null) return 0;
      return Math.max(0, cr.endsAt - nowMs);
    }
    if (room.phase === 'match') {
      const mr = room.matchRounds?.[room.roundIndex];
      if (!mr || mr.status !== 'answering') return 0;
      if (mr.endsAt === null) return 0;
      return Math.max(0, mr.endsAt - nowMs);
    }
    if (room.phase === 'true_false') {
      const tfr = room.trueFalseRounds?.[room.roundIndex];
      if (!tfr || tfr.status !== 'answering') return 0;
      if (tfr.pausedRemainingMs !== null) return Math.max(0, tfr.pausedRemainingMs);
      if (tfr.endsAt === null) return 0;
      return Math.max(0, tfr.endsAt - nowMs);
    }
    if (
      room.phase !== 'question' &&
      room.phase !== 'music_part1' &&
      room.phase !== 'music_part2'
    ) {
      return 0;
    }
    if (room.pausedAt !== null) {
      return Math.max(0, room.remainingMsAtPause ?? 0);
    }
    if (
      room.phase === 'question' &&
      room.roundStartedAt !== null &&
      nowMs < room.roundStartedAt
    ) {
      return room.roundDurationSeconds * 1000;
    }
    if (room.roundEndsAt === null) return 0;
    return Math.max(0, room.roundEndsAt - nowMs);
  }

  private validateMusicTracks(rawTracks: unknown): MusicTrack[] {
    if (!Array.isArray(rawTracks) || rawTracks.length === 0) {
      throw new LiveHttpError(400, 'musicTracks must be a non-empty array');
    }
    if (rawTracks.length > MAX_MUSIC_TRACKS) {
      throw new LiveHttpError(400, `At most ${MAX_MUSIC_TRACKS} music tracks are allowed`);
    }
    const tracks: MusicTrack[] = [];
    for (let i = 0; i < rawTracks.length; i++) {
      const raw = rawTracks[i] as Record<string, unknown> | null;
      if (!raw || typeof raw !== 'object') {
        throw new LiveHttpError(400, `Invalid track at index ${i}`);
      }
      const title = sanitizeMusicInput(raw.title);
      const artist = sanitizeMusicInput(raw.artist);
      if (!title || !artist) {
        throw new LiveHttpError(400, `Track ${i + 1} requires both title and artist`);
      }
      const id =
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id.trim().slice(0, 48)
          : `track-${String(i + 1).padStart(2, '0')}`;
      const part1File = typeof raw.part1File === 'string' ? raw.part1File.trim().slice(0, 200) : undefined;
      const part2File = typeof raw.part2File === 'string' ? raw.part2File.trim().slice(0, 200) : undefined;
      const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 200) : undefined;
      const rawImageUrl = typeof raw.imageUrl === 'string' ? raw.imageUrl.trim().slice(0, 240) : '';
      const imageUrl =
        rawImageUrl && (rawImageUrl.startsWith('/') || rawImageUrl.startsWith('https://') || rawImageUrl.startsWith('http://'))
          ? rawImageUrl
          : undefined;
      const rawSpotifyUrl = typeof raw.spotifyUrl === 'string' ? raw.spotifyUrl.trim().slice(0, 240) : '';
      const spotifyUrl = rawSpotifyUrl.startsWith('https://open.spotify.com/') ? rawSpotifyUrl : undefined;
      const acceptedTitles = Array.isArray(raw.acceptedTitles)
        ? raw.acceptedTitles.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim().slice(0, 100))
        : undefined;
      const acceptedArtists = Array.isArray(raw.acceptedArtists)
        ? raw.acceptedArtists.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim().slice(0, 100))
        : undefined;
      tracks.push({
        id,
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
    }
    return tracks;
  }

  private isUnifiedRoom(room: StoredRoom): boolean {
    return Array.isArray(room.items) && room.items.length > 0;
  }

  private isRoundTest(room: StoredRoom, index: number): boolean {
    if (this.isUnifiedRoom(room)) {
      const it = room.items?.[index];
      return Boolean(it && it.kind !== 'intro' && it.isTest === true);
    }
    if ((room.mode ?? 'geo') === 'music') {
      return Boolean(room.musicTracks?.[index]?.isTest === true);
    }
    return Boolean(room.testRoundIndices?.includes(index));
  }

  private getCurrentItem(room: StoredRoom): LiveQuizItem | null {
    if (!this.isUnifiedRoom(room) || room.phase === 'lobby') return null;
    return room.items![room.roundIndex] ?? null;
  }

  private isMusicActiveContext(room: StoredRoom): boolean {
    if ((room.mode ?? 'geo') === 'music') return true;
    const item = this.getCurrentItem(room);
    return item?.kind === 'music';
  }

  private getActiveMusicTrack(room: StoredRoom): MusicTrack | undefined {
    if (this.isUnifiedRoom(room)) {
      const item = room.items?.[room.roundIndex];
      return item?.kind === 'music' ? item : undefined;
    }
    return room.musicTracks?.[room.musicRoundIndex ?? 0];
  }

  private markItemPlayed(room: StoredRoom, index: number): void {
    if (!room.playedItemIndices) room.playedItemIndices = [];
    if (!room.playedItemIndices.includes(index)) {
      room.playedItemIndices.push(index);
    }
  }

  private markItemCompleted(room: StoredRoom, index: number): void {
    if (!room.completedOrder) room.completedOrder = [];
    if (!room.completedOrder.includes(index)) {
      room.completedOrder.push(index);
    }
  }

  private findNextUnplayedIndex(room: StoredRoom, fromIndex: number): number | null {
    const items = room.items ?? [];
    const excluded = new Set([...(room.playedItemIndices ?? []), ...(room.skippedItemIndices ?? [])]);
    for (let i = fromIndex + 1; i < items.length; i++) {
      if (!excluded.has(i)) return i;
    }
    for (let i = 0; i < fromIndex; i++) {
      if (!excluded.has(i)) return i;
    }
    return null;
  }

  private hasRemainingUnplayedQuestions(room: StoredRoom): boolean {
    const items = room.items ?? [];
    const excluded = new Set([...(room.playedItemIndices ?? []), ...(room.skippedItemIndices ?? [])]);
    return items.some((it, i) => it.kind !== 'intro' && !excluded.has(i));
  }

  private getCompletedQuestionIndices(room: StoredRoom): number[] {
    const items = room.items ?? [];
    const skipped = new Set(room.skippedItemIndices ?? []);
    const seen = new Set<number>();
    const out: number[] = [];
    for (const idx of room.completedOrder ?? []) {
      if (seen.has(idx) || skipped.has(idx)) continue;
      const it = items[idx];
      if (!it || it.kind === 'intro' || it.isTest) continue;
      seen.add(idx);
      out.push(idx);
    }
    if (
      (room.phase === 'reveal' || room.phase === 'leaderboard' || room.phase === 'finished') &&
      !seen.has(room.roundIndex) &&
      !skipped.has(room.roundIndex)
    ) {
      const cur = items[room.roundIndex];
      if (cur && cur.kind !== 'intro' && !cur.isTest) {
        out.push(room.roundIndex);
      }
    }
    return out;
  }

  private getPortraitStepDurationMs(itemStepSec: number | null): number | null {
    if (this.portraitStepMs !== undefined) return this.portraitStepMs;
    if (itemStepSec === null) return null;
    return itemStepSec * 1000;
  }

  private schedulePortraitStepTimer(room: StoredRoom): void {
    const existing = this.roundTimers.get(room.code);
    if (existing) clearTimeout(existing);

    const pRound = room.portraitRounds?.[room.roundIndex];
    if (room.phase !== 'portrait' || !pRound || pRound.status !== 'active' || pRound.stepEndsAt === null) {
      this.roundTimers.delete(room.code);
      return;
    }

    const expectedIdx = room.roundIndex;
    const expectedStep = pRound.step;
    const expectedEndsAt = pRound.stepEndsAt;
    const delay = Math.max(0, expectedEndsAt - this.now());

    const timer = setTimeout(() => {
      this.roundTimers.delete(room.code);
      if (this.disposed) return;
      const current = this.rooms.get(room.code);
      if (!current || current.phase !== 'portrait' || current.roundIndex !== expectedIdx) return;
      const r = current.portraitRounds?.[expectedIdx];
      if (!r || r.status !== 'active' || r.step !== expectedStep || r.stepEndsAt !== expectedEndsAt) return;
      this.advancePortraitOnTimer(current);
    }, delay);
    timer.unref?.();
    this.roundTimers.set(room.code, timer);
  }

  private advancePortraitOnTimer(room: StoredRoom): void {
    const pRound = room.portraitRounds?.[room.roundIndex];
    if (!pRound || pRound.status !== 'active') return;
    const nowMs = this.now();
    if (pRound.step < 3) {
      pRound.step = (pRound.step + 1) as PortraitStep;
      const durMs = this.getPortraitStepDurationMs(pRound.stepDurationSec);
      pRound.stepEndsAt = durMs !== null ? nowMs + durMs : null;
      pRound.pausedRemainingMs = null;
      this.schedulePortraitStepTimer(room);
    } else {
      pRound.status = 'locked';
      pRound.stepEndsAt = null;
      pRound.pausedRemainingMs = null;
      this.clearRoomTimers(room.code);
    }
    this.persist(room);
    this.broadcast(room);
  }

  private buildCustomSearchNames(room: StoredRoom): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    const add = (raw: string | undefined) => {
      const s = raw?.trim();
      if (!s) return;
      const k = s.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push(s);
    };
    for (const n of room.extraSearchNames ?? []) add(n);
    for (const item of room.items ?? []) {
      if (item.kind === 'portrait') {
        if (!item.personId || (this.knownIds && !this.knownIds.has(item.personId))) {
          add(item.name);
        }
      }
    }
    return out.sort((a, b) => a.localeCompare(b, 'sv'));
  }

  private computeTeamTotals(room: StoredRoom, team: StoredTeam): {
    totalScore: number;
    solvedCount: number;
    totalSolveMs: number;
  } {
    const adjustment = team.scoreAdjustment ?? 0;

    if (this.isUnifiedRoom(room)) {
      let totalScore = (room.carryOverScores?.[team.id] ?? 0) + adjustment;
      let solvedCount = 0;
      let totalSolveMs = 0;
      const items = room.items ?? [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i]!;
        if (item.kind === 'intro' || item.isTest) continue;
        if (item.kind === 'geo') {
          const rec = team.rounds[i];
          if (rec?.status === 'solved') {
            totalScore += rec.roundScore;
            solvedCount += 1;
            totalSolveMs += rec.solveMs ?? 0;
          }
        } else if (item.kind === 'music') {
          const isCurrent = room.roundIndex === i;
          const completed =
            (room.completedOrder?.includes(i) ?? false) ||
            (isCurrent && (room.phase === 'reveal' || room.phase === 'leaderboard' || room.phase === 'finished'));
          if (!completed) continue;
          const ans = room.musicRounds?.[i]?.[team.id];
          if (!ans) continue;
          totalScore += ans.totalScore;
          if (ans.artistGrade !== 'wrong' || ans.titleGrade !== 'wrong') solvedCount += 1;
        } else if (item.kind === 'confidence') {
          const cr = room.confidenceRounds?.[i];
          if (!cr || cr.status !== 'revealed' || !cr.results) continue;
          const res = cr.results.find((r) => r.teamId === team.id);
          if (res) {
            totalScore += res.points;
            if (res.hit) solvedCount += 1;
          }
        } else if (item.kind === 'portrait') {
          const pr = room.portraitRounds?.[i];
          if (!pr || pr.status !== 'revealed' || !pr.results) continue;
          const res = pr.results.find((r) => r.teamId === team.id);
          if (res) {
            totalScore += res.points;
            if (res.correct) solvedCount += 1;
          }
        } else if (item.kind === 'match') {
          const mr = room.matchRounds?.[i];
          if (!mr || mr.status !== 'revealed' || !mr.results) continue;
          const res = mr.results.find((r) => r.teamId === team.id);
          if (res) {
            totalScore += res.points;
            if (res.correctCount > 0) solvedCount += 1;
          }
        } else if (item.kind === 'true_false') {
          const tfr = room.trueFalseRounds?.[i];
          if (!tfr || tfr.status !== 'revealed' || !tfr.results) continue;
          const res = tfr.results.find((r) => r.teamId === team.id);
          if (res) {
            totalScore += res.points;
            if (res.correct) solvedCount += 1;
          }
        }
      }
      return { totalScore: Math.max(0, totalScore), solvedCount, totalSolveMs };
    }

    if ((room.mode ?? 'geo') === 'music') {
      let totalScore = (room.carryOverScores?.[team.id] ?? 0) + adjustment;
      let solvedCount = 0;
      const mIdx = room.musicRoundIndex ?? 0;
      const includeCurrent =
        room.phase === 'reveal' || room.phase === 'leaderboard' || room.phase === 'finished';
      const musicRounds = room.musicRounds ?? {};
      for (const [idxStr, roundMap] of Object.entries(musicRounds)) {
        const idx = Number(idxStr);
        if (idx > mIdx) continue;
        if (idx === mIdx && !includeCurrent) continue;
        if (this.isRoundTest(room, idx)) continue;
        const ans = roundMap[team.id];
        if (!ans) continue;
        totalScore += ans.totalScore;
        if (ans.artistGrade !== 'wrong' || ans.titleGrade !== 'wrong') {
          solvedCount += 1;
        }
      }
      return { totalScore: Math.max(0, totalScore), solvedCount, totalSolveMs: 0 };
    }

    let totalScore = adjustment;
    let solvedCount = 0;
    let totalSolveMs = 0;
    for (const [idxStr, rec] of Object.entries(team.rounds)) {
      const idx = Number(idxStr);
      // Räkna inte med pågående ronds resultat förrän ronden avslutats för rankingen, men när laget redan löst är det slutgiltigt
      if (idx > room.roundIndex) continue;
      if (this.isRoundTest(room, idx)) continue;
      if (rec.status === 'solved') {
        totalScore += rec.roundScore;
        solvedCount += 1;
        totalSolveMs += rec.solveMs ?? 0;
      }
    }
    return { totalScore: Math.max(0, totalScore), solvedCount, totalSolveMs };
  }

  private computeRankedTeams(room: StoredRoom): Array<{
    team: StoredTeam;
    totalScore: number;
    solvedCount: number;
    totalSolveMs: number;
    rank: number;
  }> {
    const withTotals = room.teams.map((team) => ({
      team,
      ...this.computeTeamTotals(room, team),
      joinedAt: team.joinedAt,
    }));
    const sorted = sortLiveStandings(withTotals);
    return sorted.map((entry, i) => ({
      team: entry.team,
      totalScore: entry.totalScore,
      solvedCount: entry.solvedCount,
      totalSolveMs: entry.totalSolveMs,
      rank: i + 1,
    }));
  }

  private pushActivity(
    room: StoredRoom,
    team: StoredTeam,
    type: LiveActivityEvent['type'],
    detail?: string,
    hostMusicMeta?: LiveMusicActivityMeta
  ): void {
    const nowMs = this.now();
    const elapsedMs =
      (room.phase === 'question' || room.phase === 'music_part1' || room.phase === 'music_part2') &&
      room.roundStartedAt !== null
        ? Math.max(0, nowMs - room.roundStartedAt - room.totalPausedMs)
        : undefined;
    const event: LiveActivityEvent = {
      id: randomUUID(),
      at: nowMs,
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
      teamId: team.id,
      teamName: team.name,
      teamColor: team.color,
      type,
      ...(detail !== undefined ? { detail } : {}),
      ...(hostMusicMeta !== undefined ? { hostMusicMeta } : {}),
    };
    room.activityFeed.unshift(event);
    if (room.activityFeed.length > 40) {
      room.activityFeed.length = 40;
    }
  }

  createRoom(body: CreateLiveRoomRequest): CreateLiveRoomResponse {
    const hasItems = Array.isArray(body.items) && body.items.length > 0;
    let mode: LiveMode = body.mode === 'music' ? 'music' : 'geo';
    let personIds: string[] = [];
    let livingPersonIds: string[] = [];
    let testRoundIndices: number[] | undefined;
    let musicTracks: MusicTrack[] | undefined;
    let queuedMusicTracks: MusicTrack[] | undefined;
    let validatedItems: LiveQuizItem[] | undefined;

    if (hasItems) {
      const res = validateQuizItems(body.items, { knownPersonIds: this.knownIds });
      if (!res.ok) {
        throw new LiveHttpError(400, res.error);
      }
      validatedItems = res.value;
      const nonIntroKinds = new Set(
        validatedItems.filter((it) => it.kind !== 'intro').map((it) => it.kind)
      );
      if (nonIntroKinds.size === 1 && nonIntroKinds.has('geo')) mode = 'geo';
      else if (nonIntroKinds.size === 1 && nonIntroKinds.has('music')) mode = 'music';
      else mode = 'mixed';

      for (const it of validatedItems) {
        if (it.kind === 'geo') {
          personIds.push(it.personId);
          if (it.isLiving) livingPersonIds.push(it.personId);
        }
      }
    } else if (mode === 'music') {
      musicTracks = this.validateMusicTracks(body.musicTracks);
    } else {
      if (!Array.isArray(body.personIds)) {
        throw new LiveHttpError(400, 'personIds must be an array');
      }
      const seen = new Set<string>();
      for (const rawId of body.personIds) {
        if (typeof rawId !== 'string' || !PERSON_ID_RE.test(rawId)) {
          throw new LiveHttpError(400, `Invalid person id: ${String(rawId)}`);
        }
        if (this.knownIds && !this.knownIds.has(rawId)) {
          throw new LiveHttpError(400, `Unknown person id: ${rawId}`);
        }
        if (!seen.has(rawId)) {
          seen.add(rawId);
          personIds.push(rawId);
        }
      }

      if (personIds.length < MIN_LIVE_ROUNDS) {
        throw new LiveHttpError(400, `At least ${MIN_LIVE_ROUNDS} person is required`);
      }
      if (Array.isArray(body.testRoundIndices) && body.testRoundIndices.length > 0) {
        const cleaned = Array.from(
          new Set(
            body.testRoundIndices.filter(
              (n): n is number =>
                typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < personIds.length
            )
          )
        ).sort((a, b) => a - b);
        if (cleaned.length > 0) testRoundIndices = cleaned;
      }
      const maxAllowed = testRoundIndices && testRoundIndices.length > 0 ? MAX_LIVE_ROUNDS + testRoundIndices.length : MAX_LIVE_ROUNDS;
      if (personIds.length > maxAllowed) {
        throw new LiveHttpError(400, `At most ${MAX_LIVE_ROUNDS} persons are allowed`);
      }

      const personSet = new Set(personIds);
      if (Array.isArray(body.livingPersonIds)) {
        for (const id of body.livingPersonIds) {
          if (typeof id === 'string' && personSet.has(id) && !livingPersonIds.includes(id)) {
            livingPersonIds.push(id);
          }
        }
      }
      if (Array.isArray(body.queuedMusicTracks) && body.queuedMusicTracks.length > 0) {
        queuedMusicTracks = this.validateMusicTracks(body.queuedMusicTracks);
      }
    }

    let roundDurationSeconds = DEFAULT_ROUND_SECONDS;
    if (body.roundDurationSeconds !== undefined) {
      if (
        typeof body.roundDurationSeconds !== 'number' ||
        !Number.isInteger(body.roundDurationSeconds) ||
        body.roundDurationSeconds < MIN_ROUND_SECONDS ||
        body.roundDurationSeconds > MAX_ROUND_SECONDS
      ) {
        throw new LiveHttpError(
          400,
          `roundDurationSeconds must be an integer between ${MIN_ROUND_SECONDS} and ${MAX_ROUND_SECONDS}`
        );
      }
      roundDurationSeconds = body.roundDurationSeconds;
    }

    const name = sanitizeDisplayName(body.name, MAX_QUIZ_NAME_LENGTH) || generateRandomQuizName();

    let code = '';
    for (let attempt = 0; attempt < 15; attempt++) {
      const candidate = generateRoomCode();
      if (!this.rooms.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      throw new LiveHttpError(503, 'Could not allocate a unique room code');
    }

    const nowMs = this.now();
    const extraSearchNames = Array.isArray(body.extraSearchNames)
      ? body.extraSearchNames
          .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
          .map((n) => n.trim().slice(0, 80))
          .slice(0, 60)
      : undefined;
    const room: StoredRoom = {
      code,
      name,
      hostToken: randomBytes(18).toString('hex'),
      mode,
      revision: 0,
      personIds,
      livingPersonIds,
      ...(testRoundIndices ? { testRoundIndices } : {}),
      roundDurationSeconds,
      phase: 'lobby',
      roundIndex: 0,
      roundStartedAt: null,
      roundEndsAt: null,
      pausedAt: null,
      remainingMsAtPause: null,
      totalPausedMs: 0,
      autoEndAt: null,
      teams: [],
      activityFeed: [],
      ...(musicTracks ? { musicTracks, musicRoundIndex: 0, musicRounds: {}, carryOverScores: {} } : {}),
      ...(queuedMusicTracks ? { queuedMusicTracks } : {}),
      ...(validatedItems
        ? {
            items: validatedItems,
            playedItemIndices: [],
            completedOrder: [],
            musicRounds: {},
            musicOverrides: {},
            confidenceRounds: {},
            portraitRounds: {},
            matchRounds: {},
            trueFalseRounds: {},
            carryOverScores: {},
            ...(extraSearchNames && extraSearchNames.length > 0 ? { extraSearchNames } : {}),
          }
        : {}),
      createdAt: nowMs,
      updatedAt: nowMs,
    };

    this.rooms.set(code, room);
    this.persist(room);

    const totalRounds = validatedItems
      ? validatedItems.filter((it) => it.kind !== 'intro' && !it.isTest).length
      : mode === 'music'
        ? (musicTracks?.filter((tr) => !tr.isTest).length ?? 0)
        : room.personIds.filter((_, idx) => !testRoundIndices?.includes(idx)).length;

    return {
      code: room.code,
      hostToken: room.hostToken,
      name: room.name,
      totalRounds,
      roundDurationSeconds: room.roundDurationSeconds,
    };
  }

  getPublicInfo(rawCode: string): LiveRoomPublicInfo | null {
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) return null;
    const room = this.rooms.get(code);
    if (!room) return null;
    const totalRounds = this.isUnifiedRoom(room)
      ? (room.items?.filter((it) => it.kind !== 'intro' && !it.isTest).length ?? 0)
      : (room.mode ?? 'geo') === 'music'
        ? (room.musicTracks?.filter((tr) => !tr.isTest).length ?? 0)
        : room.personIds.filter((_, idx) => !room.testRoundIndices?.includes(idx)).length;
    const totalTestQuestions = this.isUnifiedRoom(room)
      ? (room.items?.filter((it) => it.kind !== 'intro' && it.isTest).length ?? 0)
      : (room.mode ?? 'geo') === 'music'
        ? (room.musicTracks?.filter((tr) => tr.isTest).length ?? 0)
        : (room.testRoundIndices?.length ?? 0);
    return {
      code: room.code,
      name: room.name,
      mode: room.mode ?? 'geo',
      phase: room.phase,
      totalRounds,
      ...(totalTestQuestions > 0 ? { totalTestQuestions } : {}),
      roundDurationSeconds: room.roundDurationSeconds,
      teams: room.teams.map((t) => ({ id: t.id, name: t.name, color: t.color })),
    };
  }

  joinTeam(rawCode: string, rawName?: unknown, rawColor?: unknown): JoinLiveTeamResponse {
    const room = this.getRoomOrThrow(rawCode);
    if (room.phase === 'finished') {
      throw new LiveHttpError(409, 'Game has already finished');
    }
    if (room.teams.length >= MAX_TEAMS_PER_ROOM) {
      throw new LiveHttpError(409, 'Room is full');
    }

    let name = sanitizeDisplayName(rawName, MAX_TEAM_NAME_LENGTH) || generateRandomPlayerName();
    // Undvik exakta dubblettnamn om det går
    const existingNames = new Set(room.teams.map((t) => t.name.toLowerCase()));
    if (existingNames.has(name.toLowerCase())) {
      let suffix = 2;
      while (existingNames.has(`${name} ${suffix}`.toLowerCase())) {
        suffix++;
      }
      name = `${name.slice(0, MAX_TEAM_NAME_LENGTH - 3)} ${suffix}`.trim();
    }

    const usedColors = new Set(room.teams.map((t) => t.color));
    let color =
      typeof rawColor === 'string' && TEAM_COLORS.includes(rawColor) && !usedColors.has(rawColor)
        ? rawColor
        : TEAM_COLORS.find((c) => !usedColors.has(c)) ?? TEAM_COLORS[room.teams.length % TEAM_COLORS.length]!;

    const team: StoredTeam = {
      id: randomUUID(),
      token: randomBytes(18).toString('hex'),
      pin: generateTeamPin(),
      name,
      color,
      joinedAt: this.now(),
      prevRank: null,
      rounds: {},
    };

    if (room.phase === 'question') {
      team.rounds[room.roundIndex] = createEmptyRoundRecord();
      this.clearAutoEndTimer(room);
    }

    room.teams.push(team);
    this.pushActivity(room, team, 'joined');
    this.persist(room);
    this.broadcast(room);

    return {
      teamId: team.id,
      teamToken: team.token,
      pin: team.pin,
      snapshot: this.buildSnapshot(room, 'team', team),
    };
  }

  claimTeam(rawCode: string, rawTeamId: unknown, rawPin: unknown): JoinLiveTeamResponse {
    const room = this.getRoomOrThrow(rawCode);
    if (typeof rawTeamId !== 'string' || !rawTeamId) {
      throw new LiveHttpError(400, 'teamId is required');
    }
    if (!isValidTeamPin(rawPin)) {
      throw new LiveHttpError(400, 'PIN must be 4 digits');
    }
    const team = room.teams.find((t) => t.id === rawTeamId);
    if (!team) {
      throw new LiveHttpError(404, 'Team not found');
    }
    if (team.pin !== rawPin) {
      throw new LiveHttpError(403, 'Incorrect team PIN');
    }

    const oldToken = team.token;
    team.token = randomBytes(18).toString('hex');
    this.persist(room);

    // Koppla bort ev. gammal enhet som satt med gamla tokenet
    const subs = this.subscribers.get(room.code);
    if (subs) {
      for (const sub of [...subs]) {
        if (sub.role === 'team' && sub.teamId === team.id && sub.token === oldToken) {
          try {
            sub.res.end();
          } catch {}
          subs.delete(sub);
        }
      }
    }

    return {
      teamId: team.id,
      teamToken: team.token,
      pin: team.pin,
      snapshot: this.buildSnapshot(room, 'team', team),
    };
  }

  buyClue(rawCode: string, teamToken: string | undefined, rawClue: unknown): LiveRoomSnapshot {
    const room = this.getRoomOrThrow(rawCode);
    const team = this.getTeamByTokenOrThrow(room, teamToken);

    if (room.phase !== 'question') {
      throw new LiveHttpError(409, 'Round is not active');
    }
    if (room.pausedAt !== null) {
      throw new LiveHttpError(409, 'Game is paused');
    }
    const nowMs = this.now();
    if (room.roundStartedAt !== null && nowMs < room.roundStartedAt) {
      throw new LiveHttpError(409, 'Round is starting');
    }
    if (room.roundEndsAt !== null && nowMs >= room.roundEndsAt) {
      throw new LiveHttpError(409, 'Time is up');
    }
    if (typeof rawClue !== 'string' || !VALID_CLUES.has(rawClue as ClueType)) {
      throw new LiveHttpError(400, 'Invalid clue type');
    }
    const clue = rawClue as ClueType;

    const rec = team.rounds[room.roundIndex] ?? createEmptyRoundRecord();
    if (rec.status !== 'thinking') {
      throw new LiveHttpError(409, 'Round already finished for your team');
    }

    const currentPersonId = this.isUnifiedRoom(room)
      ? ((room.items?.[room.roundIndex] as { kind: string; personId?: string } | undefined)?.personId ?? '')
      : (room.personIds[room.roundIndex] ?? '');
    const isLiving = room.livingPersonIds.includes(currentPersonId);
    // Nu levande personer har Profil-ledtråden gratis
    if (isLiving && clue === 'profile') {
      team.rounds[room.roundIndex] = rec;
      return this.buildSnapshot(room, 'team', team);
    }

    if (!rec.purchasedClues.includes(clue)) {
      rec.purchasedClues.push(clue);
      team.rounds[room.roundIndex] = rec;
      this.pushActivity(room, team, 'clue', clue);
      this.persist(room);
      this.broadcast(room);
    }

    return this.buildSnapshot(room, 'team', team);
  }

  submitGuess(rawCode: string, teamToken: string | undefined, rawPersonId: unknown): LiveRoomSnapshot {
    const room = this.getRoomOrThrow(rawCode);
    const team = this.getTeamByTokenOrThrow(room, teamToken);

    if (room.phase !== 'question') {
      throw new LiveHttpError(409, 'Round is not active');
    }
    if (room.pausedAt !== null) {
      throw new LiveHttpError(409, 'Game is paused');
    }
    const nowMs = this.now();
    if (room.roundStartedAt !== null && nowMs < room.roundStartedAt) {
      throw new LiveHttpError(409, 'Round is starting');
    }
    if (room.roundEndsAt !== null && nowMs >= room.roundEndsAt) {
      throw new LiveHttpError(409, 'Time is up');
    }
    if (typeof rawPersonId !== 'string' || !PERSON_ID_RE.test(rawPersonId)) {
      throw new LiveHttpError(400, 'Invalid personId');
    }
    if (this.knownIds && !this.knownIds.has(rawPersonId)) {
      throw new LiveHttpError(400, 'Unknown personId');
    }

    const rec = team.rounds[room.roundIndex] ?? createEmptyRoundRecord();
    if (rec.status !== 'thinking') {
      throw new LiveHttpError(409, 'Round already finished for your team');
    }

    const targetId = this.isUnifiedRoom(room)
      ? ((room.items?.[room.roundIndex] as { kind: string; personId?: string } | undefined)?.personId ?? '')
      : (room.personIds[room.roundIndex] ?? '');
    if (rawPersonId === targetId) {
      const alreadySolved = room.teams.some(
        (t) => t.id !== team.id && t.rounds[room.roundIndex]?.status === 'solved'
      );
      const tier = this.personTiers?.get(targetId) ?? 'standard';
      const scored = computeLiveRoundScore(
        tier,
        rec.purchasedClues,
        rec.wrongGuessIds.length,
        !alreadySolved
      );
      rec.status = 'solved';
      rec.baseScore = scored.baseScore;
      rec.timeBonus = scored.timeBonus;
      rec.roundScore = scored.totalScore;
      rec.solveMs = room.roundStartedAt !== null ? Math.max(0, nowMs - room.roundStartedAt - room.totalPausedMs) : 0;
      team.rounds[room.roundIndex] = rec;
      this.pushActivity(room, team, 'solved', String(scored.totalScore));
      this.checkAutoEnd(room);
      this.persist(room);
      this.broadcast(room);
    } else {
      if (!rec.wrongGuessIds.includes(rawPersonId)) {
        rec.wrongGuessIds.push(rawPersonId);
        team.rounds[room.roundIndex] = rec;
        this.pushActivity(room, team, 'wrong_guess', rawPersonId);
        this.persist(room);
        this.broadcast(room);
      }
    }

    return this.buildSnapshot(room, 'team', team);
  }

  surrender(rawCode: string, teamToken: string | undefined): LiveRoomSnapshot {
    const room = this.getRoomOrThrow(rawCode);
    const team = this.getTeamByTokenOrThrow(room, teamToken);

    if (room.phase !== 'question') {
      throw new LiveHttpError(409, 'Round is not active');
    }
    if (room.pausedAt !== null) {
      throw new LiveHttpError(409, 'Game is paused');
    }
    const nowMs = this.now();
    if (room.roundStartedAt !== null && nowMs < room.roundStartedAt) {
      throw new LiveHttpError(409, 'Round is starting');
    }

    const rec = team.rounds[room.roundIndex] ?? createEmptyRoundRecord();
    if (rec.status !== 'thinking') {
      return this.buildSnapshot(room, 'team', team);
    }

    rec.status = 'surrendered';
    rec.baseScore = 0;
    rec.timeBonus = 0;
    rec.roundScore = 0;
    team.rounds[room.roundIndex] = rec;
    this.pushActivity(room, team, 'surrendered');
    this.checkAutoEnd(room);
    this.persist(room);
    this.broadcast(room);

    return this.buildSnapshot(room, 'team', team);
  }

  submitMusicAnswer(
    rawCode: string,
    teamToken: string | undefined,
    body: { artist?: unknown; title?: unknown }
  ): LiveRoomSnapshot {
    const room = this.getRoomOrThrow(rawCode);
    const team = this.getTeamByTokenOrThrow(room, teamToken);

    if (!this.isMusicActiveContext(room)) {
      throw new LiveHttpError(409, 'Room is not in music quiz mode');
    }
    if (room.phase !== 'music_part1' && room.phase !== 'music_part2') {
      throw new LiveHttpError(409, 'Music answers are currently locked');
    }

    const mIdx = this.isUnifiedRoom(room) ? room.roundIndex : (room.musicRoundIndex ?? 0);
    if (!room.musicRounds) room.musicRounds = {};
    if (!room.musicRounds[mIdx]) room.musicRounds[mIdx] = {};
    const ans = room.musicRounds[mIdx][team.id] ?? createEmptyMusicAnswer();

    const artist = sanitizeMusicInput(body.artist);
    const title = sanitizeMusicInput(body.title);
    const nowMs = this.now();
    const prevArtist = room.phase === 'music_part1' ? ans.part1Artist : ans.part2Artist || ans.part1Artist;
    const prevTitle = room.phase === 'music_part1' ? ans.part1Title : ans.part2Title || ans.part1Title;
    let artistChanged = false;
    let titleChanged = false;

    if (room.phase === 'music_part1') {
      if (artist !== ans.part1Artist) {
        ans.part1Artist = artist;
        ans.part1ArtistAt = artist ? nowMs : null;
        artistChanged = true;
      }
      if (title !== ans.part1Title) {
        ans.part1Title = title;
        ans.part1TitleAt = title ? nowMs : null;
        titleChanged = true;
      }
    } else {
      const unchangedArtistFromPart1 = Boolean(ans.part1Artist) && !ans.part2Artist && artist === ans.part1Artist;
      if (!unchangedArtistFromPart1 && artist !== ans.part2Artist) {
        ans.part2Artist = artist;
        ans.part2ArtistAt = artist ? nowMs : null;
        artistChanged = true;
      }
      const unchangedTitleFromPart1 = Boolean(ans.part1Title) && !ans.part2Title && title === ans.part1Title;
      if (!unchangedTitleFromPart1 && title !== ans.part2Title) {
        ans.part2Title = title;
        ans.part2TitleAt = title ? nowMs : null;
        titleChanged = true;
      }
    }

    const changed = artistChanged || titleChanged;
    room.musicRounds[mIdx][team.id] = ans;

    if (changed) {
      this.evaluateAndScoreCurrentMusicRound(room);
      const hasArtist = Boolean(room.phase === 'music_part1' ? ans.part1Artist : ans.part2Artist || ans.part1Artist);
      const hasTitle = Boolean(room.phase === 'music_part1' ? ans.part1Title : ans.part2Title || ans.part1Title);
      const detail = hasArtist && hasTitle ? 'both' : hasArtist ? 'artist' : hasTitle ? 'title' : 'cleared';
      const hostMusicMeta: LiveMusicActivityMeta = {
        phase: room.phase === 'music_part1' ? 'intro' : 'chorus',
        trackNumber: mIdx + 1,
        ...(artistChanged
          ? {
              artistAction: !prevArtist && artist ? 'locked' : prevArtist && !artist ? 'cleared' : 'updated',
              ...(artist ? { artistText: artist } : {}),
              resetArtistTime: Boolean(prevArtist && artist),
            }
          : {}),
        ...(titleChanged
          ? {
              titleAction: !prevTitle && title ? 'locked' : prevTitle && !title ? 'cleared' : 'updated',
              ...(title ? { titleText: title } : {}),
              resetTitleTime: Boolean(prevTitle && title),
            }
          : {}),
      };
      this.pushActivity(room, team, 'music_locked', detail, hostMusicMeta);
      this.persist(room);
      this.broadcast(room);
    }

    return this.buildSnapshot(room, 'team', team);
  }

  private evaluateAndScoreCurrentMusicRound(room: StoredRoom): void {
    const mIdx = this.isUnifiedRoom(room) ? room.roundIndex : (room.musicRoundIndex ?? 0);
    const track = this.getActiveMusicTrack(room);
    if (!track) return;
    if (!room.musicRounds) room.musicRounds = {};
    if (!room.musicRounds[mIdx]) room.musicRounds[mIdx] = {};
    const overrides = room.musicOverrides?.[mIdx];
    const roundMap = room.musicRounds[mIdx];
    for (const team of room.teams) {
      const ans = roundMap[team.id] ?? createEmptyMusicAnswer();
      autoGradeMusicAnswer(track, ans, overrides);
      roundMap[team.id] = ans;
    }
    this.recomputeCurrentMusicRoundScores(room);
  }

  private recomputeCurrentMusicRoundScores(room: StoredRoom): void {
    const mIdx = this.isUnifiedRoom(room) ? room.roundIndex : (room.musicRoundIndex ?? 0);
    if (!room.musicRounds) room.musicRounds = {};
    if (!room.musicRounds[mIdx]) room.musicRounds[mIdx] = {};
    const roundMap = room.musicRounds[mIdx];
    const entries = room.teams.map((t) => {
      const ans = roundMap[t.id] ?? createEmptyMusicAnswer();
      roundMap[t.id] = ans;
      return { teamId: t.id, answer: ans };
    });
    scoreMusicRound(entries);
  }

  private beginMusicRound(room: StoredRoom, nextIndex: number, nowMs: number): void {
    if (!this.isRoundTest(room, nextIndex)) {
      if (nextIndex === 0 && !room.carryOverScores) {
        for (const team of room.teams) {
          team.prevRank = null;
        }
      } else {
        const ranked = this.computeRankedTeams(room);
        for (const entry of ranked) {
          entry.team.prevRank = entry.rank;
        }
      }
    }

    this.clearRoomTimers(room.code);
    room.musicRoundIndex = nextIndex;
    room.roundIndex = nextIndex;
    room.phase = 'music_part1';
    room.roundStartedAt = nowMs;
    room.roundEndsAt = null;
    room.musicCountdownDurationSeconds = null;
    room.pausedAt = null;
    room.remainingMsAtPause = null;
    room.totalPausedMs = 0;
    room.autoEndAt = null;
    room.activityFeed = [];

    if (!room.musicRounds) room.musicRounds = {};
    if (!room.musicRounds[nextIndex]) room.musicRounds[nextIndex] = {};
    if (!room.musicOverrides) room.musicOverrides = {};
    room.musicOverrides[nextIndex] = { artist: {}, title: {} };
    for (const team of room.teams) {
      if (!room.musicRounds[nextIndex][team.id]) {
        room.musicRounds[nextIndex][team.id] = createEmptyMusicAnswer();
      }
    }

    this.persist(room);
    this.broadcast(room);
  }

  submitConfidenceAnswer(
    rawCode: string,
    teamToken: string | undefined,
    rawValue: unknown,
    rawMarginPct: unknown
  ): LiveRoomSnapshot {
    const room = this.getRoomOrThrow(rawCode);
    const team = this.getTeamByTokenOrThrow(room, teamToken);

    if (room.phase !== 'confidence') {
      throw new LiveHttpError(409, 'Confidence round is not active');
    }
    const round = room.confidenceRounds?.[room.roundIndex];
    if (!round || round.status !== 'answering') {
      throw new LiveHttpError(409, 'Frågan är låst');
    }
    const existing = round.submissions[team.id];
    const timerExpired = round.endsAt !== null && this.now() >= round.endsAt;
    if (timerExpired && existing) {
      throw new LiveHttpError(409, 'Tiden har gått ut — ditt skickade svar är låst');
    }

    const value = Number(rawValue);
    if (!Number.isFinite(value)) {
      throw new LiveHttpError(400, 'Ange ett giltigt tal');
    }
    if (!round.allowNegative && value < 0) {
      throw new LiveHttpError(400, 'Talet kan inte vara negativt');
    }
    if (!isValidConfidenceMargin(rawMarginPct)) {
      throw new LiveHttpError(400, 'Ogiltig marginal');
    }

    round.submissions[team.id] = {
      teamId: team.id,
      value: Math.round(value),
      marginPct: rawMarginPct,
      submittedAt: this.now(),
    };
    this.pushActivity(room, team, 'confidence_answered');
    this.persist(room);
    this.broadcast(room);
    return this.buildSnapshot(room, 'team', team);
  }

  submitPortraitAnswer(
    rawCode: string,
    teamToken: string | undefined,
    body: { guess?: unknown; personId?: unknown }
  ): LiveRoomSnapshot {
    const room = this.getRoomOrThrow(rawCode);
    const team = this.getTeamByTokenOrThrow(room, teamToken);

    if (room.phase !== 'portrait') {
      throw new LiveHttpError(409, 'Portrait round is not active');
    }
    const round = room.portraitRounds?.[room.roundIndex];
    if (!round || round.status !== 'active') {
      throw new LiveHttpError(409, 'Svaren är låsta');
    }
    if (round.pausedRemainingMs !== null) {
      throw new LiveHttpError(409, 'Spelet är pausat');
    }

    const guess = typeof body.guess === 'string' ? body.guess.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
    const personId =
      typeof body.personId === 'string' && /^Q\d{1,12}$/.test(body.personId.trim())
        ? body.personId.trim()
        : undefined;
    if (!guess) {
      throw new LiveHttpError(400, 'Välj eller skriv ett namn');
    }

    // Skydd mot oavsiktlig dubbeltryckning: samma svar skriver INTE över tidigare stegpoäng!
    const prev = round.submissions[team.id];
    const isSamePersonId = Boolean(personId && prev?.personId && personId === prev.personId);
    const isSameNormalized =
      normalizePortraitGuess(guess) !== '' &&
      normalizePortraitGuess(guess) === normalizePortraitGuess(prev?.guess ?? '');
    if (prev && (isSamePersonId || isSameNormalized)) {
      return this.buildSnapshot(room, 'team', team);
    }

    round.submissions[team.id] = {
      teamId: team.id,
      guess,
      ...(personId ? { personId } : {}),
      submittedStep: round.step,
      submittedAt: this.now(),
    };
    this.pushActivity(room, team, 'portrait_answered', `Steg ${round.step}`);
    this.persist(room);
    this.broadcast(room);
    return this.buildSnapshot(room, 'team', team);
  }

  submitMatchAnswer(
    rawCode: string,
    teamToken: string | undefined,
    rawMapping: unknown
  ): LiveRoomSnapshot {
    const room = this.getRoomOrThrow(rawCode);
    const team = this.getTeamByTokenOrThrow(room, teamToken);

    if (room.phase !== 'match') {
      throw new LiveHttpError(409, 'Match round is not active');
    }
    const round = room.matchRounds?.[room.roundIndex];
    if (!round || round.status !== 'answering') {
      throw new LiveHttpError(409, 'Matchningsrundan är låst');
    }
    const existing = round.submissions[team.id];
    const timerExpired = round.endsAt !== null && this.now() >= round.endsAt;
    if (timerExpired && existing) {
      throw new LiveHttpError(409, 'Tiden har gått ut — ert skickade svar är låst');
    }

    if (!rawMapping || typeof rawMapping !== 'object' || Array.isArray(rawMapping)) {
      throw new LiveHttpError(400, 'Ogiltig ihopparning');
    }

    const validPortraitIds = new Set(round.pairs.map((p) => p.id));
    const validWorkIds = new Set([
      ...round.pairs.map((p) => p.id),
      ...round.distractors.map((d) => d.workId),
    ]);
    const cleanMapping: Record<string, string> = {};
    const usedWorks = new Set<string>();
    for (const [portraitId, workId] of Object.entries(rawMapping as Record<string, unknown>)) {
      if (typeof workId !== 'string') continue;
      if (!validPortraitIds.has(portraitId) || !validWorkIds.has(workId)) continue;
      if (usedWorks.has(workId)) {
        throw new LiveHttpError(400, 'Varje verk kan bara kopplas till ett porträtt');
      }
      usedWorks.add(workId);
      cleanMapping[portraitId] = workId;
    }

    if (Object.keys(cleanMapping).length === 0) {
      throw new LiveHttpError(400, 'Para ihop minst ett par innan ni skickar');
    }

    round.submissions[team.id] = {
      teamId: team.id,
      mapping: cleanMapping,
      submittedAt: this.now(),
    };
    this.pushActivity(room, team, 'match_answered');
    this.persist(room);
    this.broadcast(room);
    return this.buildSnapshot(room, 'team', team);
  }

  submitTrueFalseAnswer(
    rawCode: string,
    teamToken: string | undefined,
    rawChoice: unknown
  ): LiveRoomSnapshot {
    const room = this.getRoomOrThrow(rawCode);
    const team = this.getTeamByTokenOrThrow(room, teamToken);

    if (room.phase !== 'true_false') {
      throw new LiveHttpError(409, 'True/False round is not active');
    }
    const round = room.trueFalseRounds?.[room.roundIndex];
    if (!round || round.status !== 'answering') {
      throw new LiveHttpError(409, 'Svaren är låsta');
    }
    if (round.pausedRemainingMs !== null) {
      throw new LiveHttpError(409, 'Spelet är pausat');
    }
    const existing = round.submissions[team.id];
    const timerExpired = round.endsAt !== null && this.now() >= round.endsAt;
    if (timerExpired && existing) {
      throw new LiveHttpError(409, 'Tiden har gått ut — ert skickade svar är låst');
    }
    if (typeof rawChoice !== 'boolean') {
      throw new LiveHttpError(400, 'Välj Sant eller Falskt');
    }

    round.submissions[team.id] = {
      teamId: team.id,
      choice: rawChoice,
      submittedAt: this.now(),
    };
    this.pushActivity(room, team, 'true_false_answered');
    this.persist(room);
    this.broadcast(room);
    return this.buildSnapshot(room, 'team', team);
  }

  private beginItem(room: StoredRoom, index: number, nowMs: number): void {
    const items = room.items ?? [];
    const item = items[index];
    if (!item) {
      throw new LiveHttpError(404, 'Playlist item not found');
    }

    // Spara ranking som prevRank innan en ny poängfråga startar (hoppa över testfrågor)
    if (item.kind !== 'intro' && !item.isTest) {
      const ranked = this.computeRankedTeams(room);
      const anyScore = ranked.some((r) => r.totalScore > 0);
      if (anyScore) {
        for (const entry of ranked) entry.team.prevRank = entry.rank;
      } else {
        for (const team of room.teams) team.prevRank = null;
      }
    }

    this.clearRoomTimers(room.code);
    room.roundIndex = index;
    room.pausedAt = null;
    room.remainingMsAtPause = null;
    room.totalPausedMs = 0;
    room.autoEndAt = null;
    room.roundEndsAt = null;
    room.musicCountdownDurationSeconds = null;
    room.activityFeed = [];
    this.markItemPlayed(room, index);

    if (item.kind === 'intro') {
      room.phase = 'intro';
      room.roundStartedAt = nowMs;
      this.persist(room);
      this.broadcast(room);
      return;
    }

    if (item.kind === 'geo') {
      const duration = item.roundDurationSeconds ?? room.roundDurationSeconds;
      room.phase = 'question';
      room.roundStartedAt = nowMs + this.geoReadyCountdownMs;
      room.roundEndsAt = room.roundStartedAt + duration * 1000;
      for (const team of room.teams) {
        team.rounds[index] = createEmptyRoundRecord();
      }
      this.scheduleRoundEnd(room);
      this.persist(room);
      this.broadcast(room);
      return;
    }

    if (item.kind === 'music') {
      room.musicRoundIndex = index;
      room.phase = 'music_part1';
      room.roundStartedAt = nowMs;
      if (!room.musicRounds) room.musicRounds = {};
      room.musicRounds[index] = {};
      if (!room.musicOverrides) room.musicOverrides = {};
      room.musicOverrides[index] = { artist: {}, title: {} };
      for (const team of room.teams) {
        room.musicRounds[index][team.id] = createEmptyMusicAnswer();
      }
      this.persist(room);
      this.broadcast(room);
      return;
    }

    if (item.kind === 'confidence') {
      const limit = item.timeLimitSec === undefined ? 45 : item.timeLimitSec;
      if (!room.confidenceRounds) room.confidenceRounds = {};
      room.confidenceRounds[index] = {
        questionId: item.id,
        prompt: item.prompt,
        unit: item.unit,
        ...(item.hint ? { hint: item.hint } : {}),
        ...(item.explanation ? { explanation: item.explanation } : {}),
        answer: item.answer,
        ...(item.allowNegative ? { allowNegative: true } : {}),
        timeLimitSec: limit,
        status: 'answering',
        startedAt: nowMs,
        endsAt: limit !== null ? nowMs + limit * 1000 : null,
        pausedRemainingMs: null,
        revealNonce: 0,
        revealAnswerAt: null,
        submissions: {},
        results: null,
        scored: false,
      };
      room.phase = 'confidence';
      room.roundStartedAt = nowMs;
      room.roundEndsAt = limit !== null ? nowMs + limit * 1000 : null;
      this.persist(room);
      this.broadcast(room);
      return;
    }

    if (item.kind === 'portrait') {
      const stepSec = item.stepDurationSec === undefined ? DEFAULT_PORTRAIT_STEP_SECONDS : item.stepDurationSec;
      const stepDurMs = this.getPortraitStepDurationMs(stepSec);
      if (!room.portraitRounds) room.portraitRounds = {};
      room.portraitRounds[index] = {
        questionId: item.id,
        ...(item.personId ? { personId: item.personId } : {}),
        name: item.name,
        aliases: [...item.aliases],
        lifespan: item.lifespan,
        ...(item.memorialLabel ? { memorialLabel: item.memorialLabel } : {}),
        imageUrl: item.imageUrl,
        clues: [...item.clues] as [string, string, string],
        summary: item.summary,
        status: 'active',
        step: 1,
        stepDurationSec: stepSec,
        stepEndsAt: stepDurMs !== null ? nowMs + stepDurMs : null,
        pausedRemainingMs: null,
        startedAt: nowMs,
        submissions: {},
        results: null,
        scored: false,
      };
      room.phase = 'portrait';
      room.roundStartedAt = nowMs;
      this.schedulePortraitStepTimer(room);
      this.persist(room);
      this.broadcast(room);
      return;
    }

    if (item.kind === 'match') {
      const limit = item.timeLimitSec === undefined ? 60 : item.timeLimitSec;
      const distractors = item.distractors ?? [];
      const workIds = [...item.pairs.map((p) => p.id), ...distractors.map((d) => d.workId)];
      if (!room.matchRounds) room.matchRounds = {};
      room.matchRounds[index] = {
        setId: item.id,
        title: item.title,
        subtitle: item.subtitle,
        pairs: item.pairs.map((p) => ({ ...p })),
        distractors: distractors.map((d) => ({ ...d })),
        workOrder: shuffleWorkIds(workIds),
        status: 'answering',
        timeLimitSec: limit,
        startedAt: nowMs,
        endsAt: limit !== null ? nowMs + limit * 1000 : null,
        pausedRemainingMs: null,
        revealNonce: 0,
        revealAnswerAt: null,
        submissions: {},
        results: null,
        scored: false,
      };
      room.phase = 'match';
      room.roundStartedAt = nowMs;
      room.roundEndsAt = limit !== null ? nowMs + limit * 1000 : null;
      this.persist(room);
      this.broadcast(room);
      return;
    }

    if (item.kind === 'true_false') {
      const limit = item.timeLimitSec === undefined ? DEFAULT_TRUE_FALSE_SECONDS : item.timeLimitSec;
      const points = item.points ?? DEFAULT_TRUE_FALSE_POINTS;
      if (!room.trueFalseRounds) room.trueFalseRounds = {};
      room.trueFalseRounds[index] = {
        questionId: item.id,
        statement: item.statement,
        style: item.style === 'quote' ? 'quote' : 'statement',
        ...(item.attribution ? { attribution: item.attribution } : {}),
        answer: item.answer,
        ...(item.explanation ? { explanation: item.explanation } : {}),
        points,
        timeLimitSec: limit,
        status: 'answering',
        startedAt: nowMs,
        endsAt: limit !== null ? nowMs + limit * 1000 : null,
        pausedRemainingMs: null,
        revealNonce: 0,
        revealAnswerAt: null,
        submissions: {},
        results: null,
        scored: false,
      };
      room.phase = 'true_false';
      room.roundStartedAt = nowMs;
      room.roundEndsAt = limit !== null ? nowMs + limit * 1000 : null;
      this.persist(room);
      this.broadcast(room);
    }
  }

  private buildConfidencePreviewResults(
    room: StoredRoom,
    round: StoredConfidenceRound
  ): ConfidenceTeamResult[] {
    const list: ConfidenceTeamResult[] = [];
    for (const team of room.teams) {
      const sub = round.submissions[team.id];
      if (!sub) continue;
      const interval = computeConfidenceInterval(sub.value, sub.marginPct, {
        allowNegative: round.allowNegative,
      });
      list.push({
        teamId: team.id,
        teamName: team.name,
        teamColor: team.color,
        value: sub.value,
        marginPct: sub.marginPct,
        low: interval.low,
        high: interval.high,
        points: interval.points,
      });
    }
    return list;
  }

  private evaluatePortraitResults(
    room: StoredRoom,
    round: StoredPortraitRound
  ): PortraitTeamResult[] {
    const list: PortraitTeamResult[] = [];
    for (const team of room.teams) {
      const sub = round.submissions[team.id];
      if (!sub) continue;
      const correct = isPortraitGuessCorrect(
        sub.guess,
        round.name,
        round.aliases,
        sub.personId,
        round.personId
      );
      const points = correct ? getPortraitStepPoints(sub.submittedStep) : 0;
      list.push({
        teamId: team.id,
        teamName: team.name,
        teamColor: team.color,
        guess: sub.guess,
        ...(sub.personId ? { personId: sub.personId } : {}),
        submittedStep: sub.submittedStep,
        correct,
        points,
      });
    }
    return list;
  }

  private buildTrueFalsePreviewResults(
    room: StoredRoom,
    round: StoredTrueFalseRound
  ): TrueFalseTeamResult[] {
    const list: TrueFalseTeamResult[] = [];
    for (const team of room.teams) {
      const sub = round.submissions[team.id];
      if (!sub) continue;
      list.push({
        teamId: team.id,
        teamName: team.name,
        teamColor: team.color,
        choice: sub.choice,
        points: 0,
      });
    }
    return list;
  }

  private evaluateTrueFalseResults(
    room: StoredRoom,
    round: StoredTrueFalseRound
  ): TrueFalseTeamResult[] {
    const list: TrueFalseTeamResult[] = [];
    for (const team of room.teams) {
      const sub = round.submissions[team.id];
      if (!sub) continue;
      const scored = scoreTrueFalseChoice(sub.choice, round.answer, round.points);
      list.push({
        teamId: team.id,
        teamName: team.name,
        teamColor: team.color,
        choice: sub.choice,
        correct: scored.correct,
        points: scored.points,
      });
    }
    return list;
  }

  hostAction(rawCode: string, hostToken: string | undefined, body: HostActionRequest): LiveRoomSnapshot {
    const room = this.getRoomOrThrow(rawCode);
    if (!hostToken || hostToken !== room.hostToken) {
      throw new LiveHttpError(403, 'Invalid host token');
    }

    const nowMs = this.now();

    switch (body.action) {
      case 'start': {
        if (room.phase !== 'lobby') {
          throw new LiveHttpError(409, 'Game already started');
        }
        if (this.isUnifiedRoom(room)) {
          this.beginItem(room, 0, nowMs);
        } else if ((room.mode ?? 'geo') === 'music') {
          this.beginMusicRound(room, 0, nowMs);
        } else {
          this.beginRound(room, 0, nowMs);
        }
        break;
      }

      case 'start_item': {
        if (!this.isUnifiedRoom(room)) {
          throw new LiveHttpError(409, 'Room does not use a unified playlist');
        }
        let targetIdx = -1;
        if (typeof body.itemIndex === 'number' && Number.isInteger(body.itemIndex)) {
          targetIdx = body.itemIndex;
        } else if (typeof body.itemId === 'string' && body.itemId) {
          targetIdx = (room.items ?? []).findIndex((it) => it.id === body.itemId);
        }
        if (targetIdx < 0 || targetIdx >= (room.items?.length ?? 0)) {
          throw new LiveHttpError(400, 'Invalid itemIndex or itemId');
        }
        this.beginItem(room, targetIdx, nowMs);
        break;
      }

      case 'pause': {
        if (room.phase === 'portrait') {
          const pr = room.portraitRounds?.[room.roundIndex];
          if (!pr || pr.status !== 'active' || pr.pausedRemainingMs !== null || pr.stepEndsAt === null) {
            throw new LiveHttpError(409, 'Cannot pause portrait timer right now');
          }
          pr.pausedRemainingMs = Math.max(0, pr.stepEndsAt - nowMs);
          pr.stepEndsAt = null;
          this.clearRoomTimers(room.code);
          this.persist(room);
          this.broadcast(room);
          break;
        }
        if (room.phase === 'true_false') {
          const tfr = room.trueFalseRounds?.[room.roundIndex];
          if (!tfr || tfr.status !== 'answering' || tfr.pausedRemainingMs !== null || tfr.endsAt === null) {
            throw new LiveHttpError(409, 'Cannot pause true/false timer right now');
          }
          tfr.pausedRemainingMs = Math.max(0, tfr.endsAt - nowMs);
          tfr.endsAt = null;
          room.roundEndsAt = null;
          this.persist(room);
          this.broadcast(room);
          break;
        }
        if (room.phase !== 'question' || room.pausedAt !== null) {
          throw new LiveHttpError(409, 'Cannot pause right now');
        }
        if (room.roundStartedAt !== null && nowMs < room.roundStartedAt) {
          throw new LiveHttpError(409, 'Cannot pause during countdown');
        }
        room.remainingMsAtPause = this.computeRemainingMs(room, nowMs);
        room.pausedAt = nowMs;
        this.clearRoomTimers(room.code);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'resume': {
        if (room.phase === 'portrait') {
          const pr = room.portraitRounds?.[room.roundIndex];
          if (!pr || pr.status !== 'active' || pr.pausedRemainingMs === null) {
            throw new LiveHttpError(409, 'Portrait timer is not paused');
          }
          const rem = Math.max(0, pr.pausedRemainingMs);
          pr.pausedRemainingMs = null;
          pr.stepEndsAt = nowMs + rem;
          this.schedulePortraitStepTimer(room);
          this.persist(room);
          this.broadcast(room);
          break;
        }
        if (room.phase === 'true_false') {
          const tfr = room.trueFalseRounds?.[room.roundIndex];
          if (!tfr || tfr.status !== 'answering' || tfr.pausedRemainingMs === null) {
            throw new LiveHttpError(409, 'True/False timer is not paused');
          }
          const rem = Math.max(0, tfr.pausedRemainingMs);
          tfr.pausedRemainingMs = null;
          tfr.endsAt = nowMs + rem;
          room.roundEndsAt = tfr.endsAt;
          this.persist(room);
          this.broadcast(room);
          break;
        }
        if (room.phase !== 'question' || room.pausedAt === null) {
          throw new LiveHttpError(409, 'Game is not paused');
        }
        const pausedDuration = Math.max(0, nowMs - room.pausedAt);
        room.totalPausedMs += pausedDuration;
        const remaining = Math.max(0, room.remainingMsAtPause ?? 0);
        room.pausedAt = null;
        room.remainingMsAtPause = null;
        room.roundEndsAt = nowMs + remaining;
        if (remaining <= 0) {
          this.finalizeRound(room);
        } else {
          this.scheduleRoundEnd(room);
          this.checkAutoEnd(room);
          this.persist(room);
        }
        this.broadcast(room);
        break;
      }

      case 'add_time': {
        if (room.phase === 'portrait') {
          const pr = room.portraitRounds?.[room.roundIndex];
          if (!pr || pr.status !== 'active') {
            throw new LiveHttpError(409, 'Portrait round is not active');
          }
          const sec =
            typeof body.seconds === 'number' && Number.isFinite(body.seconds)
              ? Math.min(60, Math.max(5, Math.round(body.seconds)))
              : 10;
          if (pr.pausedRemainingMs !== null) {
            pr.pausedRemainingMs += sec * 1000;
          } else {
            const base = pr.stepEndsAt !== null ? Math.max(nowMs, pr.stepEndsAt) : nowMs;
            pr.stepEndsAt = base + sec * 1000;
            this.schedulePortraitStepTimer(room);
          }
          this.persist(room);
          this.broadcast(room);
          break;
        }
        if (room.phase === 'true_false') {
          const tfr = room.trueFalseRounds?.[room.roundIndex];
          if (!tfr || tfr.status !== 'answering') {
            throw new LiveHttpError(409, 'True/False round is not active');
          }
          const sec =
            typeof body.seconds === 'number' && Number.isFinite(body.seconds)
              ? Math.min(60, Math.max(5, Math.round(body.seconds)))
              : 10;
          if (tfr.pausedRemainingMs !== null) {
            tfr.pausedRemainingMs += sec * 1000;
          } else {
            const base = tfr.endsAt !== null ? Math.max(nowMs, tfr.endsAt) : nowMs;
            tfr.endsAt = base + sec * 1000;
            room.roundEndsAt = tfr.endsAt;
          }
          this.persist(room);
          this.broadcast(room);
          break;
        }
        if (room.phase === 'question') {
          const sec =
            typeof body.seconds === 'number' && Number.isFinite(body.seconds)
              ? Math.min(120, Math.max(5, Math.round(body.seconds)))
              : 30;
          const addMs = sec * 1000;
          if (room.pausedAt !== null) {
            room.remainingMsAtPause = (room.remainingMsAtPause ?? 0) + addMs;
          } else if (room.roundEndsAt !== null) {
            room.roundEndsAt += addMs;
            this.scheduleRoundEnd(room);
          }
          this.persist(room);
          this.broadcast(room);
          break;
        }
        if (
          this.isMusicActiveContext(room) &&
          (room.phase === 'music_part1' || room.phase === 'music_part2') &&
          room.roundEndsAt !== null
        ) {
          const sec =
            typeof body.seconds === 'number' && Number.isFinite(body.seconds)
              ? Math.min(120, Math.max(5, Math.round(body.seconds)))
              : 10;
          const baseEndsAt = Math.max(nowMs, room.roundEndsAt);
          room.roundEndsAt = baseEndsAt + sec * 1000;
          room.musicCountdownDurationSeconds = Math.max(
            room.musicCountdownDurationSeconds ?? sec,
            Math.ceil((room.roundEndsAt - nowMs) / 1000)
          );
          this.scheduleMusicCountdownEnd(room);
          this.persist(room);
          this.broadcast(room);
          break;
        }
        throw new LiveHttpError(409, 'Can only add time during an active countdown');
      }

      case 'end_round': {
        if (room.phase !== 'question') {
          throw new LiveHttpError(409, 'No active question to end');
        }
        this.finalizeRound(room);
        this.broadcast(room);
        break;
      }

      case 'show_leaderboard': {
        const isRevealedParty =
          (room.phase === 'confidence' && room.confidenceRounds?.[room.roundIndex]?.status === 'revealed') ||
          (room.phase === 'portrait' && room.portraitRounds?.[room.roundIndex]?.status === 'revealed') ||
          (room.phase === 'match' && room.matchRounds?.[room.roundIndex]?.status === 'revealed') ||
          (room.phase === 'true_false' && room.trueFalseRounds?.[room.roundIndex]?.status === 'revealed');
        if (room.phase !== 'reveal' && !isRevealedParty) {
          throw new LiveHttpError(409, 'Can only show leaderboard after reveal');
        }
        if (this.isUnifiedRoom(room)) {
          this.markItemCompleted(room, room.roundIndex);
          room.phase = this.hasRemainingUnplayedQuestions(room) ? 'leaderboard' : 'finished';
        } else if ((room.mode ?? 'geo') === 'music') {
          const total = room.musicTracks?.length ?? 0;
          const mIdx = room.musicRoundIndex ?? 0;
          room.phase = mIdx + 1 >= total ? 'finished' : 'leaderboard';
        } else {
          room.phase = room.roundIndex + 1 >= room.personIds.length ? 'finished' : 'leaderboard';
        }
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'next_round': {
        const isRevealedParty =
          (room.phase === 'confidence' && room.confidenceRounds?.[room.roundIndex]?.status === 'revealed') ||
          (room.phase === 'portrait' && room.portraitRounds?.[room.roundIndex]?.status === 'revealed') ||
          (room.phase === 'match' && room.matchRounds?.[room.roundIndex]?.status === 'revealed') ||
          (room.phase === 'true_false' && room.trueFalseRounds?.[room.roundIndex]?.status === 'revealed');
        if (
          room.phase !== 'leaderboard' &&
          room.phase !== 'reveal' &&
          room.phase !== 'intro' &&
          !isRevealedParty
        ) {
          throw new LiveHttpError(409, 'Cannot advance round from current phase');
        }
        if (this.isUnifiedRoom(room)) {
          const curItem = room.items?.[room.roundIndex];
          if (curItem && curItem.kind !== 'intro') {
            this.markItemCompleted(room, room.roundIndex);
          }
          const nextIdx = this.findNextUnplayedIndex(room, room.roundIndex);
          if (nextIdx === null) {
            room.phase = 'finished';
            this.persist(room);
            this.broadcast(room);
          } else {
            this.beginItem(room, nextIdx, nowMs);
          }
        } else if ((room.mode ?? 'geo') === 'music') {
          const total = room.musicTracks?.length ?? 0;
          const mIdx = room.musicRoundIndex ?? 0;
          if (mIdx + 1 >= total) {
            room.phase = 'finished';
            this.persist(room);
            this.broadcast(room);
          } else {
            this.beginMusicRound(room, mIdx + 1, nowMs);
          }
        } else if (room.roundIndex + 1 >= room.personIds.length) {
          room.phase = 'finished';
          this.persist(room);
          this.broadcast(room);
        } else {
          this.beginRound(room, room.roundIndex + 1, nowMs);
        }
        break;
      }

      case 'adjust_score': {
        if (typeof body.teamId !== 'string' || !body.teamId) {
          throw new LiveHttpError(400, 'teamId is required');
        }
        const team = room.teams.find((t) => t.id === body.teamId);
        if (!team) {
          throw new LiveHttpError(404, 'Team not found');
        }
        const rawDelta = Number(body.delta);
        if (!Number.isInteger(rawDelta) || rawDelta === 0 || Math.abs(rawDelta) > 500) {
          throw new LiveHttpError(400, 'delta must be a non-zero integer between -500 and 500');
        }
        team.scoreAdjustment = (team.scoreAdjustment ?? 0) + rawDelta;
        const reason =
          typeof body.reason === 'string' && body.reason.trim()
            ? ` (${body.reason.trim().slice(0, 60)})`
            : '';
        this.pushActivity(room, team, 'score_adjusted', `${rawDelta > 0 ? '+' : ''}${rawDelta} p${reason}`);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'announce': {
        const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim().slice(0, 180) : '';
        if (!text) {
          throw new LiveHttpError(400, 'Announcement text is required');
        }
        room.announcement = { id: randomUUID(), text, sentAt: nowMs };
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'clear_announcement': {
        room.announcement = null;
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'lock_confidence_round': {
        const cr = room.confidenceRounds?.[room.roundIndex];
        if (room.phase !== 'confidence' || !cr) {
          throw new LiveHttpError(409, 'No active confidence round');
        }
        cr.status = 'locked';
        cr.endsAt = null;
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'reveal_confidence_guesses': {
        const cr = room.confidenceRounds?.[room.roundIndex];
        if (room.phase !== 'confidence' || !cr) {
          throw new LiveHttpError(409, 'No active confidence round');
        }
        cr.status = 'guesses_revealed';
        cr.endsAt = null;
        cr.revealNonce += 1;
        cr.revealAnswerAt = null;
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'reveal_confidence_round': {
        const cr = room.confidenceRounds?.[room.roundIndex];
        if (room.phase !== 'confidence' || !cr) {
          throw new LiveHttpError(409, 'No active confidence round');
        }
        const cameFromGuesses = cr.status === 'guesses_revealed';
        const results: ConfidenceTeamResult[] = [];
        for (const team of room.teams) {
          const sub = cr.submissions[team.id];
          if (!sub) continue;
          const scored = scoreConfidenceGuess(sub.value, sub.marginPct, cr.answer, {
            allowNegative: cr.allowNegative,
          });
          results.push({
            teamId: team.id,
            teamName: team.name,
            teamColor: team.color,
            value: sub.value,
            marginPct: sub.marginPct,
            low: scored.interval.low,
            high: scored.interval.high,
            hit: scored.hit,
            exactHit: scored.exactHit,
            points: scored.points,
          });
        }
        cr.results = results;
        cr.scored = true;
        cr.status = 'revealed';
        cr.endsAt = null;
        cr.revealNonce += 1;
        const maxTierIdx = results.reduce((m, r) => {
          const order = [0, 5, 10, 20, 35, 50, 75];
          return Math.max(m, Math.max(0, order.indexOf(r.marginPct)));
        }, 0);
        const timings = getConfidenceRevealTimings(results.length, maxTierIdx, cameFromGuesses);
        cr.revealAnswerAt = nowMs + timings.scorePopMs;
        this.markItemCompleted(room, room.roundIndex);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'advance_portrait_step': {
        const pr = room.portraitRounds?.[room.roundIndex];
        if (room.phase !== 'portrait' || !pr) {
          throw new LiveHttpError(409, 'No active portrait round');
        }
        if (pr.status !== 'active') {
          throw new LiveHttpError(409, 'Portrait round is already locked or revealed');
        }
        if (pr.step < 3) {
          pr.step = (pr.step + 1) as PortraitStep;
          const durMs = this.getPortraitStepDurationMs(pr.stepDurationSec);
          pr.stepEndsAt = durMs !== null ? nowMs + durMs : null;
          pr.pausedRemainingMs = null;
          this.schedulePortraitStepTimer(room);
        } else {
          pr.status = 'locked';
          pr.stepEndsAt = null;
          pr.pausedRemainingMs = null;
          this.clearRoomTimers(room.code);
        }
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'lock_portrait_round': {
        const pr = room.portraitRounds?.[room.roundIndex];
        if (room.phase !== 'portrait' || !pr) {
          throw new LiveHttpError(409, 'No active portrait round');
        }
        pr.status = 'locked';
        pr.stepEndsAt = null;
        pr.pausedRemainingMs = null;
        this.clearRoomTimers(room.code);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'reveal_portrait_round': {
        const pr = room.portraitRounds?.[room.roundIndex];
        if (room.phase !== 'portrait' || !pr) {
          throw new LiveHttpError(409, 'No active portrait round');
        }
        pr.status = 'revealed';
        pr.step = 3;
        pr.stepEndsAt = null;
        pr.pausedRemainingMs = null;
        this.clearRoomTimers(room.code);
        pr.results = this.evaluatePortraitResults(room, pr);
        pr.scored = true;
        this.markItemCompleted(room, room.roundIndex);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'lock_match_round': {
        const mr = room.matchRounds?.[room.roundIndex];
        if (room.phase !== 'match' || !mr) {
          throw new LiveHttpError(409, 'No active match round');
        }
        mr.status = 'locked';
        mr.endsAt = null;
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'reveal_match_round': {
        const mr = room.matchRounds?.[room.roundIndex];
        if (room.phase !== 'match' || !mr) {
          throw new LiveHttpError(409, 'No active match round');
        }
        const pairIds = mr.pairs.map((p) => p.id);
        const results: MatchTeamResult[] = [];
        for (const team of room.teams) {
          const sub = mr.submissions[team.id];
          if (!sub) continue;
          const scored = scoreMatchMapping(sub.mapping, pairIds);
          results.push({
            teamId: team.id,
            teamName: team.name,
            teamColor: team.color,
            correctPairIds: scored.correctPairIds,
            correctCount: scored.correctCount,
            totalPairs: pairIds.length,
            fullSweep: scored.fullSweep,
            points: scored.points,
          });
        }
        mr.results = results;
        mr.scored = true;
        mr.status = 'revealed';
        mr.endsAt = null;
        mr.revealNonce += 1;
        mr.revealAnswerAt = nowMs + getMatchRevealDurationMs(pairIds.length);
        this.markItemCompleted(room, room.roundIndex);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'lock_true_false_round': {
        const tfr = room.trueFalseRounds?.[room.roundIndex];
        if (room.phase !== 'true_false' || !tfr) {
          throw new LiveHttpError(409, 'No active true/false round');
        }
        tfr.status = 'locked';
        tfr.endsAt = null;
        tfr.pausedRemainingMs = null;
        room.roundEndsAt = null;
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'reveal_true_false_answers': {
        const tfr = room.trueFalseRounds?.[room.roundIndex];
        if (room.phase !== 'true_false' || !tfr) {
          throw new LiveHttpError(409, 'No active true/false round');
        }
        tfr.status = 'answers_revealed';
        tfr.endsAt = null;
        tfr.pausedRemainingMs = null;
        room.roundEndsAt = null;
        tfr.revealNonce += 1;
        tfr.revealAnswerAt = null;
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'reveal_true_false_round': {
        const tfr = room.trueFalseRounds?.[room.roundIndex];
        if (room.phase !== 'true_false' || !tfr) {
          throw new LiveHttpError(409, 'No active true/false round');
        }
        const cameFromAnswers = tfr.status === 'answers_revealed';
        tfr.results = this.evaluateTrueFalseResults(room, tfr);
        tfr.scored = true;
        tfr.status = 'revealed';
        tfr.endsAt = null;
        tfr.pausedRemainingMs = null;
        room.roundEndsAt = null;
        tfr.revealNonce += 1;
        const timings = getTrueFalseRevealTimings(cameFromAnswers);
        tfr.revealAnswerAt = nowMs + timings.scorePopMs;
        this.markItemCompleted(room, room.roundIndex);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'start_music_countdown': {
        if (!this.isMusicActiveContext(room) || (room.phase !== 'music_part1' && room.phase !== 'music_part2')) {
          throw new LiveHttpError(409, 'Can only start music countdown during Intro or Chorus');
        }
        const sec =
          typeof body.seconds === 'number' && Number.isFinite(body.seconds)
            ? Math.min(MUSIC_COUNTDOWN_MAX_SECONDS, Math.max(MUSIC_COUNTDOWN_MIN_SECONDS, Math.round(body.seconds)))
            : MUSIC_COUNTDOWN_SECONDS;
        room.roundEndsAt = nowMs + sec * 1000;
        room.musicCountdownDurationSeconds = sec;
        this.scheduleMusicCountdownEnd(room);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'cancel_music_countdown': {
        if (!this.isMusicActiveContext(room) || (room.phase !== 'music_part1' && room.phase !== 'music_part2')) {
          throw new LiveHttpError(409, 'Can only cancel music countdown during Intro or Chorus');
        }
        this.clearMusicCountdown(room);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'start_music_part2': {
        if (!this.isMusicActiveContext(room) || room.phase !== 'music_part1') {
          throw new LiveHttpError(409, 'Can only start Part 2 from Part 1');
        }
        this.clearMusicCountdown(room);
        room.phase = 'music_part2';
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'lock_music_round': {
        if (!this.isMusicActiveContext(room) || (room.phase !== 'music_part1' && room.phase !== 'music_part2')) {
          throw new LiveHttpError(409, 'No active music round to lock');
        }
        if (!this.getActiveMusicTrack(room)) {
          throw new LiveHttpError(409, 'Missing music track');
        }
        this.clearMusicCountdown(room);
        this.evaluateAndScoreCurrentMusicRound(room);
        room.phase = 'music_grading';
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'grade_music_field': {
        if (
          !this.isMusicActiveContext(room) ||
          (room.phase !== 'music_part1' && room.phase !== 'music_part2' && room.phase !== 'music_grading')
        ) {
          throw new LiveHttpError(409, 'Room is not in an active music round');
        }
        if (typeof body.teamId !== 'string' || !body.teamId) {
          throw new LiveHttpError(400, 'teamId is required');
        }
        if (body.field !== 'artist' && body.field !== 'title') {
          throw new LiveHttpError(400, 'field must be artist or title');
        }
        if (body.grade !== 'part1' && body.grade !== 'part2' && body.grade !== 'wrong') {
          throw new LiveHttpError(400, 'grade must be part1, part2, or wrong');
        }
        const mIdx = this.isUnifiedRoom(room) ? room.roundIndex : (room.musicRoundIndex ?? 0);
        if (!room.musicRounds) room.musicRounds = {};
        if (!room.musicRounds[mIdx]) room.musicRounds[mIdx] = {};
        const ans = room.musicRounds[mIdx][body.teamId] ?? createEmptyMusicAnswer();
        if (body.field === 'artist') {
          ans.artistGrade = body.grade as MusicFieldGrade;
          ans.manualArtistGrade = body.grade as MusicFieldGrade;
        } else {
          ans.titleGrade = body.grade as MusicFieldGrade;
          ans.manualTitleGrade = body.grade as MusicFieldGrade;
        }
        room.musicRounds[mIdx][body.teamId] = ans;
        this.recomputeCurrentMusicRoundScores(room);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'grade_music_text': {
        if (
          !this.isMusicActiveContext(room) ||
          (room.phase !== 'music_part1' && room.phase !== 'music_part2' && room.phase !== 'music_grading')
        ) {
          throw new LiveHttpError(409, 'Room is not in an active music round');
        }
        if (body.field !== 'artist' && body.field !== 'title') {
          throw new LiveHttpError(400, 'field must be artist or title');
        }
        const norm = normalizeMusicText(typeof body.text === 'string' ? body.text : '');
        if (!norm) {
          throw new LiveHttpError(400, 'text is required');
        }
        if (typeof body.approved !== 'boolean') {
          throw new LiveHttpError(400, 'approved boolean is required');
        }
        const mIdx = this.isUnifiedRoom(room) ? room.roundIndex : (room.musicRoundIndex ?? 0);
        if (!room.musicOverrides) room.musicOverrides = {};
        if (!room.musicOverrides[mIdx]) room.musicOverrides[mIdx] = { artist: {}, title: {} };
        room.musicOverrides[mIdx][body.field][norm] = body.approved;

        // Rensa ev. per-lag manuell override för lag som har just den här texten så gruppbeslutet slår igenom
        const roundMap = room.musicRounds?.[mIdx];
        if (roundMap) {
          for (const ans of Object.values(roundMap)) {
            const effText =
              body.field === 'artist'
                ? (ans.part2Artist || ans.part1Artist)
                : (ans.part2Title || ans.part1Title);
            if (normalizeMusicText(effText) === norm) {
              if (body.field === 'artist') delete ans.manualArtistGrade;
              else delete ans.manualTitleGrade;
            }
          }
        }

        this.evaluateAndScoreCurrentMusicRound(room);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'reveal_music_round': {
        if (!this.isMusicActiveContext(room) || room.phase !== 'music_grading') {
          throw new LiveHttpError(409, 'Can only reveal after grading');
        }
        this.recomputeCurrentMusicRoundScores(room);
        if (this.isUnifiedRoom(room)) {
          this.markItemCompleted(room, room.roundIndex);
        }
        room.phase = 'reveal';
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'set_music_phase': {
        if (!this.isMusicActiveContext(room) || room.phase === 'lobby') {
          throw new LiveHttpError(409, 'Room is not in an active music quiz');
        }
        const allowedTargets = ['music_part1', 'music_part2', 'music_grading', 'reveal', 'leaderboard'] as const;
        if (!body.phase || !allowedTargets.includes(body.phase)) {
          throw new LiveHttpError(400, 'Invalid target music phase');
        }
        const total = this.isUnifiedRoom(room) ? (room.items?.length ?? 0) : (room.musicTracks?.length ?? 0);
        const mIdx = this.isUnifiedRoom(room) ? room.roundIndex : (room.musicRoundIndex ?? 0);
        const nextPhase: LivePhase =
          body.phase === 'leaderboard' &&
          (this.isUnifiedRoom(room) ? !this.hasRemainingUnplayedQuestions(room) : mIdx + 1 >= total)
            ? 'finished'
            : body.phase;
        if (
          nextPhase === 'music_grading' ||
          nextPhase === 'reveal' ||
          nextPhase === 'leaderboard' ||
          nextPhase === 'finished'
        ) {
          this.evaluateAndScoreCurrentMusicRound(room);
        }
        if (this.isUnifiedRoom(room) && (nextPhase === 'reveal' || nextPhase === 'leaderboard' || nextPhase === 'finished')) {
          this.markItemCompleted(room, room.roundIndex);
        }
        this.clearMusicCountdown(room);
        room.phase = nextPhase;
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'skip_music_track': {
        if (this.isUnifiedRoom(room)) {
          if (room.phase !== 'music_part1' && room.phase !== 'music_part2' && room.phase !== 'music_grading') {
            throw new LiveHttpError(409, 'Can only skip current track during Intro, Chorus, or Grading');
          }
          this.clearRoomTimers(room.code);
          const idx = room.roundIndex;
          if (!room.skippedItemIndices) room.skippedItemIndices = [];
          if (!room.skippedItemIndices.includes(idx)) room.skippedItemIndices.push(idx);
          this.markItemPlayed(room, idx);
          if (room.completedOrder) {
            room.completedOrder = room.completedOrder.filter((i) => i !== idx);
          }
          if (room.musicRounds) delete room.musicRounds[idx];
          if (room.musicOverrides) delete room.musicOverrides[idx];
          const nextIdx = this.findNextUnplayedIndex(room, idx);
          if (nextIdx === null) {
            room.phase = 'finished';
            room.roundStartedAt = null;
            room.roundEndsAt = null;
            room.musicCountdownDurationSeconds = null;
            room.pausedAt = null;
            room.remainingMsAtPause = null;
            room.autoEndAt = null;
            room.activityFeed = [];
            this.persist(room);
            this.broadcast(room);
          } else {
            this.beginItem(room, nextIdx, nowMs);
          }
          break;
        }
        if ((room.mode ?? 'geo') !== 'music' || room.phase === 'finished') {
          throw new LiveHttpError(409, 'Can only skip tracks during an active music quiz');
        }
        const mIdx = room.musicRoundIndex ?? 0;
        const tracks = room.musicTracks ?? [];
        const hasExplicitIdx = typeof body.trackIndex === 'number';
        if (hasExplicitIdx && (!Number.isInteger(body.trackIndex) || body.trackIndex! < 0 || body.trackIndex! >= tracks.length)) {
          throw new LiveHttpError(400, 'Invalid trackIndex');
        }
        const targetIdx = hasExplicitIdx ? body.trackIndex! : mIdx;
        if (!tracks[targetIdx]) {
          throw new LiveHttpError(409, 'Missing music track');
        }
        if (room.phase !== 'lobby' && targetIdx < mIdx) {
          throw new LiveHttpError(409, 'Cannot skip an already completed track');
        }

        const isActiveSkip = room.phase !== 'lobby' && targetIdx === mIdx;
        if (
          isActiveSkip &&
          room.phase !== 'music_part1' &&
          room.phase !== 'music_part2' &&
          room.phase !== 'music_grading'
        ) {
          throw new LiveHttpError(409, 'Can only skip current track during Intro, Chorus, or Grading');
        }
        if (room.phase === 'lobby' && tracks.length <= 1) {
          throw new LiveHttpError(409, 'Cannot remove the last remaining track in lobby');
        }

        if (room.musicRounds) {
          delete room.musicRounds[targetIdx];
          const reindexedRounds: Record<number, Record<string, MusicTeamRoundAnswer>> = {};
          for (const [k, v] of Object.entries(room.musicRounds)) {
            const idx = Number(k);
            if (idx < targetIdx) reindexedRounds[idx] = v;
            else if (idx > targetIdx) reindexedRounds[idx - 1] = v;
          }
          room.musicRounds = reindexedRounds;
        }
        if (room.musicOverrides) {
          delete room.musicOverrides[targetIdx];
          const reindexedOverrides: Record<number, MusicTextOverrides> = {};
          for (const [k, v] of Object.entries(room.musicOverrides)) {
            const idx = Number(k);
            if (idx < targetIdx) reindexedOverrides[idx] = v;
            else if (idx > targetIdx) reindexedOverrides[idx - 1] = v;
          }
          room.musicOverrides = reindexedOverrides;
        }
        tracks.splice(targetIdx, 1);
        room.musicTracks = tracks;

        if (!isActiveSkip) {
          if (room.phase === 'leaderboard' && mIdx + 1 >= tracks.length) {
            room.phase = 'finished';
          }
          this.persist(room);
          this.broadcast(room);
          break;
        }

        if (mIdx >= tracks.length) {
          this.clearRoomTimers(room.code);
          const finalIdx = Math.max(0, tracks.length - 1);
          room.musicRoundIndex = finalIdx;
          room.roundIndex = finalIdx;
          room.phase = 'finished';
          room.roundStartedAt = null;
          room.roundEndsAt = null;
          room.musicCountdownDurationSeconds = null;
          room.pausedAt = null;
          room.remainingMsAtPause = null;
          room.autoEndAt = null;
          room.activityFeed = [];
          this.persist(room);
          this.broadcast(room);
        } else {
          this.beginMusicRound(room, mIdx, nowMs);
        }
        break;
      }

      case 'finish_music_quiz': {
        if (this.isUnifiedRoom(room)) {
          if (room.phase === 'lobby' || room.phase === 'finished') {
            throw new LiveHttpError(409, 'Can only finish an active music quiz');
          }
          if (room.phase === 'reveal' || room.phase === 'leaderboard') {
            this.markItemCompleted(room, room.roundIndex);
          }
          const completedQs = this.getCompletedQuestionIndices(room);
          if (completedQs.length === 0) {
            throw new LiveHttpError(409, 'Complete at least one question before finishing early');
          }
          const completedSet = new Set(completedQs);
          const items = room.items ?? [];
          if (!room.skippedItemIndices) room.skippedItemIndices = [];
          for (let i = 0; i < items.length; i++) {
            if (items[i]!.kind !== 'intro' && !completedSet.has(i) && !room.skippedItemIndices.includes(i)) {
              room.skippedItemIndices.push(i);
            }
          }
          if (room.phase !== 'reveal' && room.phase !== 'leaderboard') {
            for (const team of room.teams) {
              delete team.rounds[room.roundIndex];
            }
            if (room.musicRounds) delete room.musicRounds[room.roundIndex];
            if (room.musicOverrides) delete room.musicOverrides[room.roundIndex];
          }
          this.clearRoomTimers(room.code);
          room.phase = 'finished';
          room.roundStartedAt = null;
          room.roundEndsAt = null;
          room.musicCountdownDurationSeconds = null;
          room.pausedAt = null;
          room.remainingMsAtPause = null;
          room.autoEndAt = null;
          this.persist(room);
          this.broadcast(room);
          break;
        }
        if ((room.mode ?? 'geo') !== 'music' || room.phase === 'lobby' || room.phase === 'finished') {
          throw new LiveHttpError(409, 'Can only finish an active music quiz');
        }
        const mIdx = room.musicRoundIndex ?? 0;
        const tracks = room.musicTracks ?? [];
        const isCurrentCompleted = room.phase === 'reveal' || room.phase === 'leaderboard';
        if (!isCurrentCompleted && mIdx <= 0) {
          throw new LiveHttpError(409, 'Complete at least one track before finishing early');
        }

        this.clearRoomTimers(room.code);
        const keepCount = isCurrentCompleted ? Math.min(tracks.length, mIdx + 1) : mIdx;
        if (room.musicRounds) {
          for (const k of Object.keys(room.musicRounds)) {
            if (Number(k) >= keepCount) delete room.musicRounds[Number(k)];
          }
        }
        if (room.musicOverrides) {
          for (const k of Object.keys(room.musicOverrides)) {
            if (Number(k) >= keepCount) delete room.musicOverrides[Number(k)];
          }
        }
        tracks.length = keepCount;
        room.musicTracks = tracks;
        const finalIdx = Math.max(0, keepCount - 1);
        room.musicRoundIndex = finalIdx;
        room.roundIndex = finalIdx;
        room.phase = 'finished';
        room.roundStartedAt = null;
        room.roundEndsAt = null;
        room.musicCountdownDurationSeconds = null;
        room.pausedAt = null;
        room.remainingMsAtPause = null;
        room.autoEndAt = null;
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'skip_geo_round': {
        if (this.isUnifiedRoom(room)) {
          if (room.phase !== 'question') {
            throw new LiveHttpError(409, 'Can only skip current round while active');
          }
          this.clearRoomTimers(room.code);
          const idx = room.roundIndex;
          if (!room.skippedItemIndices) room.skippedItemIndices = [];
          if (!room.skippedItemIndices.includes(idx)) room.skippedItemIndices.push(idx);
          this.markItemPlayed(room, idx);
          if (room.completedOrder) {
            room.completedOrder = room.completedOrder.filter((i) => i !== idx);
          }
          for (const team of room.teams) {
            delete team.rounds[idx];
          }
          const nextIdx = this.findNextUnplayedIndex(room, idx);
          if (nextIdx === null) {
            room.phase = 'finished';
            room.roundStartedAt = null;
            room.roundEndsAt = null;
            room.pausedAt = null;
            room.remainingMsAtPause = null;
            room.autoEndAt = null;
            room.activityFeed = [];
            this.persist(room);
            this.broadcast(room);
          } else {
            this.beginItem(room, nextIdx, nowMs);
          }
          break;
        }
        if ((room.mode ?? 'geo') !== 'geo' || room.phase === 'finished') {
          throw new LiveHttpError(409, 'Can only skip rounds during an active geo quiz');
        }
        const hasExplicitIdx = typeof body.roundIndex === 'number';
        if (
          hasExplicitIdx &&
          (!Number.isInteger(body.roundIndex) ||
            body.roundIndex! < 0 ||
            body.roundIndex! >= room.personIds.length)
        ) {
          throw new LiveHttpError(400, 'Invalid roundIndex');
        }
        const targetIdx = hasExplicitIdx ? body.roundIndex! : room.roundIndex;
        if (room.phase !== 'lobby' && targetIdx < room.roundIndex) {
          throw new LiveHttpError(409, 'Cannot skip an already completed round');
        }
        const isActiveSkip = room.phase !== 'lobby' && targetIdx === room.roundIndex;
        if (isActiveSkip && room.phase !== 'question') {
          throw new LiveHttpError(409, 'Can only skip current round while active');
        }
        if (room.phase === 'lobby' && room.personIds.length <= 1) {
          throw new LiveHttpError(409, 'Cannot remove the last remaining round in lobby');
        }
        if (isActiveSkip && room.personIds.length <= 1) {
          throw new LiveHttpError(409, 'Cannot skip the only round');
        }

        const [removedId] = room.personIds.splice(targetIdx, 1);
        if (removedId) {
          room.livingPersonIds = room.livingPersonIds.filter((id) => id !== removedId);
        }
        if (room.testRoundIndices && room.testRoundIndices.length > 0) {
          const nextTest = room.testRoundIndices
            .filter((idx) => idx !== targetIdx)
            .map((idx) => (idx > targetIdx ? idx - 1 : idx));
          room.testRoundIndices = nextTest.length > 0 ? nextTest : undefined;
        }
        for (const team of room.teams) {
          const reindexed: Record<number, TeamRoundRecord> = {};
          for (const [k, v] of Object.entries(team.rounds)) {
            const idx = Number(k);
            if (idx < targetIdx) reindexed[idx] = v;
            else if (idx > targetIdx) reindexed[idx - 1] = v;
          }
          team.rounds = reindexed;
        }

        if (!isActiveSkip) {
          if (room.phase === 'leaderboard' && room.roundIndex + 1 >= room.personIds.length) {
            room.phase = 'finished';
          }
          this.persist(room);
          this.broadcast(room);
          break;
        }

        if (room.roundIndex >= room.personIds.length) {
          this.clearRoomTimers(room.code);
          room.roundIndex = Math.max(0, room.personIds.length - 1);
          room.phase = 'finished';
          room.roundStartedAt = null;
          room.roundEndsAt = null;
          room.pausedAt = null;
          room.remainingMsAtPause = null;
          room.autoEndAt = null;
          room.activityFeed = [];
          this.persist(room);
          this.broadcast(room);
        } else {
          this.beginRound(room, room.roundIndex, nowMs);
        }
        break;
      }

      case 'finish_geo_quiz': {
        if (this.isUnifiedRoom(room)) {
          if (room.phase === 'lobby' || room.phase === 'finished') {
            throw new LiveHttpError(409, 'Can only finish an active geo quiz');
          }
          if (room.phase === 'reveal' || room.phase === 'leaderboard') {
            this.markItemCompleted(room, room.roundIndex);
          }
          const completedQs = this.getCompletedQuestionIndices(room);
          if (completedQs.length === 0) {
            throw new LiveHttpError(409, 'Complete at least one round before finishing early');
          }
          const completedSet = new Set(completedQs);
          const items = room.items ?? [];
          if (!room.skippedItemIndices) room.skippedItemIndices = [];
          for (let i = 0; i < items.length; i++) {
            if (items[i]!.kind !== 'intro' && !completedSet.has(i) && !room.skippedItemIndices.includes(i)) {
              room.skippedItemIndices.push(i);
            }
          }
          if (room.phase !== 'reveal' && room.phase !== 'leaderboard') {
            for (const team of room.teams) {
              delete team.rounds[room.roundIndex];
            }
            if (room.musicRounds) delete room.musicRounds[room.roundIndex];
            if (room.musicOverrides) delete room.musicOverrides[room.roundIndex];
          }
          this.clearRoomTimers(room.code);
          room.phase = 'finished';
          room.roundStartedAt = null;
          room.roundEndsAt = null;
          room.pausedAt = null;
          room.remainingMsAtPause = null;
          room.autoEndAt = null;
          this.persist(room);
          this.broadcast(room);
          break;
        }
        if ((room.mode ?? 'geo') !== 'geo' || room.phase === 'lobby' || room.phase === 'finished') {
          throw new LiveHttpError(409, 'Can only finish an active geo quiz');
        }
        const isCurrentCompleted = room.phase === 'reveal' || room.phase === 'leaderboard';
        if (!isCurrentCompleted && room.roundIndex <= 0) {
          throw new LiveHttpError(409, 'Complete at least one round before finishing early');
        }
        this.clearRoomTimers(room.code);
        const keepCount = isCurrentCompleted
          ? Math.min(room.personIds.length, room.roundIndex + 1)
          : room.roundIndex;
        room.personIds.length = keepCount;
        const keptSet = new Set(room.personIds);
        room.livingPersonIds = room.livingPersonIds.filter((id) => keptSet.has(id));
        if (room.testRoundIndices && room.testRoundIndices.length > 0) {
          const nextTest = room.testRoundIndices.filter((idx) => idx < keepCount);
          room.testRoundIndices = nextTest.length > 0 ? nextTest : undefined;
        }
        for (const team of room.teams) {
          for (const k of Object.keys(team.rounds)) {
            if (Number(k) >= keepCount) delete team.rounds[Number(k)];
          }
        }
        room.roundIndex = Math.max(0, keepCount - 1);
        room.phase = 'finished';
        room.roundStartedAt = null;
        room.roundEndsAt = null;
        room.pausedAt = null;
        room.remainingMsAtPause = null;
        room.autoEndAt = null;
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'toggle_test_round': {
        if (this.isUnifiedRoom(room)) {
          const items = room.items ?? [];
          const targetIdx = typeof body.itemIndex === 'number' ? body.itemIndex : room.roundIndex;
          if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx >= items.length) {
            throw new LiveHttpError(400, 'Invalid itemIndex');
          }
          const item = items[targetIdx]!;
          if (item.kind === 'intro') {
            throw new LiveHttpError(400, 'Cannot mark an intro slide as a test question');
          }
          if (room.completedOrder?.includes(targetIdx)) {
            throw new LiveHttpError(409, 'Cannot toggle test mode on a completed question');
          }
          if (item.isTest) {
            delete item.isTest;
          } else {
            item.isTest = true;
          }
          this.persist(room);
          this.broadcast(room);
          break;
        }

        if ((room.mode ?? 'geo') === 'music') {
          const tracks = room.musicTracks ?? [];
          const mIdx = room.musicRoundIndex ?? 0;
          const targetIdx = typeof body.trackIndex === 'number' ? body.trackIndex : mIdx;
          if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx >= tracks.length) {
            throw new LiveHttpError(400, 'Invalid trackIndex');
          }
          const isCompleted =
            room.phase === 'finished' ||
            (room.phase !== 'lobby' &&
              (targetIdx < mIdx ||
                (targetIdx === mIdx && (room.phase === 'reveal' || room.phase === 'leaderboard'))));
          if (isCompleted) {
            throw new LiveHttpError(409, 'Cannot toggle test mode on a completed track');
          }
          const tr = tracks[targetIdx]!;
          if (tr.isTest) {
            delete tr.isTest;
          } else {
            tr.isTest = true;
          }
          this.persist(room);
          this.broadcast(room);
          break;
        }

        const targetIdx = typeof body.roundIndex === 'number' ? body.roundIndex : room.roundIndex;
        if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx >= room.personIds.length) {
          throw new LiveHttpError(400, 'Invalid roundIndex');
        }
        const isCompleted =
          room.phase === 'finished' ||
          (room.phase !== 'lobby' &&
            (targetIdx < room.roundIndex ||
              (targetIdx === room.roundIndex &&
                (room.phase === 'reveal' || room.phase === 'leaderboard'))));
        if (isCompleted) {
          throw new LiveHttpError(409, 'Cannot toggle test mode on a completed round');
        }
        const current = new Set(room.testRoundIndices ?? []);
        if (current.has(targetIdx)) {
          current.delete(targetIdx);
        } else {
          current.add(targetIdx);
        }
        const next = Array.from(current).sort((a, b) => a - b);
        room.testRoundIndices = next.length > 0 ? next : undefined;
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'switch_to_music': {
        const rawTracks =
          Array.isArray(body.tracks) && body.tracks.length > 0
            ? body.tracks
            : room.queuedMusicTracks;
        const tracks = this.validateMusicTracks(rawTracks);
        // Spara alla lags befintliga poäng som carryOverScores om inte resetScores är valt
        const carryOver: Record<string, number> = {};
        if (body.resetScores === true) {
          for (const team of room.teams) {
            team.prevRank = null;
          }
        } else {
          const rankedBefore = this.computeRankedTeams(room);
          for (const entry of rankedBefore) {
            carryOver[entry.team.id] = entry.totalScore;
            entry.team.prevRank = entry.rank;
          }
        }
        this.clearRoomTimers(room.code);
        room.mode = 'music';
        room.musicTracks = tracks;
        delete room.queuedMusicTracks;
        room.musicRoundIndex = 0;
        room.roundIndex = 0;
        room.musicRounds = {};
        room.musicOverrides = {};
        room.carryOverScores = carryOver;
        if (typeof body.name === 'string' && body.name.trim()) {
          room.name = sanitizeDisplayName(body.name, MAX_QUIZ_NAME_LENGTH) || room.name;
        }
        room.phase = 'lobby';
        room.roundStartedAt = null;
        room.roundEndsAt = null;
        room.musicCountdownDurationSeconds = null;
        room.pausedAt = null;
        room.remainingMsAtPause = null;
        room.autoEndAt = null;
        room.activityFeed = [];
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'kick_team': {
        if (typeof body.teamId !== 'string' || !body.teamId) {
          throw new LiveHttpError(400, 'teamId is required');
        }
        const idx = room.teams.findIndex((t) => t.id === body.teamId);
        if (idx === -1) {
          throw new LiveHttpError(404, 'Team not found');
        }
        const [removed] = room.teams.splice(idx, 1);
        if (removed) {
          this.pushActivity(room, removed, 'kicked');
          const subs = this.subscribers.get(room.code);
          if (subs) {
            for (const sub of [...subs]) {
              if (sub.role === 'team' && sub.teamId === removed.id) {
                try {
                  sub.res.end();
                } catch {}
                subs.delete(sub);
              }
            }
          }
        }
        if (room.phase === 'question') {
          this.checkAutoEnd(room);
        }
        this.persist(room);
        this.broadcast(room);
        break;
      }

      default:
        throw new LiveHttpError(400, 'Unknown host action');
    }

    return this.buildSnapshot(room, 'host');
  }

  private beginRound(room: StoredRoom, nextIndex: number, nowMs: number): void {
    // Spara nuvarande ranking som prevRank innan ronden börjar (hoppa över testrundor)
    if (!this.isRoundTest(room, nextIndex)) {
      if (nextIndex === 0) {
        for (const team of room.teams) {
          team.prevRank = null;
        }
      } else {
        const ranked = this.computeRankedTeams(room);
        for (const entry of ranked) {
          entry.team.prevRank = entry.rank;
        }
      }
    }

    this.clearRoomTimers(room.code);
    room.roundIndex = nextIndex;
    room.phase = 'question';
    room.roundStartedAt = nowMs + this.geoReadyCountdownMs;
    room.roundEndsAt = room.roundStartedAt + room.roundDurationSeconds * 1000;
    room.pausedAt = null;
    room.remainingMsAtPause = null;
    room.totalPausedMs = 0;
    room.autoEndAt = null;
    room.activityFeed = [];

    for (const team of room.teams) {
      team.rounds[nextIndex] = createEmptyRoundRecord();
    }

    this.scheduleRoundEnd(room);
    this.persist(room);
    this.broadcast(room);
  }

  getSnapshot(rawCode: string, role: LiveRole, token?: string): LiveRoomSnapshot {
    const room = this.getRoomOrThrow(rawCode);
    if (role === 'host') {
      if (!token || token !== room.hostToken) {
        throw new LiveHttpError(403, 'Invalid host token');
      }
      return this.buildSnapshot(room, 'host');
    }
    if (role === 'team') {
      const team = this.getTeamByTokenOrThrow(room, token);
      return this.buildSnapshot(room, 'team', team);
    }
    return this.buildSnapshot(room, 'screen');
  }

  private buildSnapshot(room: StoredRoom, role: LiveRole, selfTeam?: StoredTeam): LiveRoomSnapshot {
    const nowMs = this.now();
    const isUnified = this.isUnifiedRoom(room);
    const mode: LiveMode = room.mode ?? 'geo';
    const currentItem = isUnified && room.phase !== 'lobby' ? (room.items?.[room.roundIndex] ?? null) : null;
    const isMusicView = mode === 'music' || currentItem?.kind === 'music';
    const ranked = this.computeRankedTeams(room);
    const tracks = room.musicTracks ?? [];
    const mIdx = isUnified ? room.roundIndex : (room.musicRoundIndex ?? 0);
    const effectiveRoundIndex = isUnified ? room.roundIndex : (mode === 'music' ? mIdx : room.roundIndex);
    const effectiveTotalRounds = isUnified
      ? (room.items?.length ?? 0)
      : (mode === 'music' ? tracks.length : room.personIds.length);
    const currentPersonId = isUnified
      ? (currentItem?.kind === 'geo' ? currentItem.personId : null)
      : (mode === 'geo' && room.phase !== 'lobby' ? (room.personIds[room.roundIndex] ?? null) : null);
    const currentPersonIsLiving = currentPersonId ? room.livingPersonIds.includes(currentPersonId) : false;

    const skippedSet = new Set(room.skippedItemIndices ?? []);
    const completedQuestionIndices = isUnified ? this.getCompletedQuestionIndices(room) : [];
    const currentRoundIsTest =
      room.phase !== 'lobby' && this.isRoundTest(room, effectiveRoundIndex);
    const totalQuestions = isUnified
      ? (room.items?.filter((it, idx) => it.kind !== 'intro' && !it.isTest && !skippedSet.has(idx)).length ?? 0)
      : mode === 'music'
        ? tracks.filter((tr) => !tr.isTest).length
        : room.personIds.filter((_, idx) => !room.testRoundIndices?.includes(idx)).length;
    const totalTestQuestions = isUnified
      ? (room.items?.filter((it, idx) => it.kind !== 'intro' && it.isTest && !skippedSet.has(idx)).length ?? 0)
      : mode === 'music'
        ? tracks.filter((tr) => tr.isTest).length
        : (room.testRoundIndices?.length ?? 0);
    let questionNumber = 0;
    if (isUnified && room.phase !== 'lobby') {
      const items = room.items ?? [];
      for (let i = 0; i <= Math.min(room.roundIndex, items.length - 1); i++) {
        const it = items[i]!;
        if (it.kind !== 'intro' && !it.isTest && !skippedSet.has(i)) questionNumber++;
      }
    } else if (room.phase !== 'lobby') {
      for (let i = 0; i <= effectiveRoundIndex; i++) {
        if (!this.isRoundTest(room, i)) questionNumber++;
      }
    }
    const hasMoreQuestions = isUnified
      ? room.phase !== 'finished' && this.hasRemainingUnplayedQuestions(room)
      : room.phase !== 'finished' &&
        (mode === 'music' ? mIdx + 1 < tracks.length : room.roundIndex + 1 < room.personIds.length);

    const showSummaryStats = room.phase === 'leaderboard' || room.phase === 'finished';
    const completedCount =
      room.phase === 'finished'
        ? effectiveTotalRounds
        : room.phase === 'leaderboard'
          ? Math.min(effectiveRoundIndex + 1, effectiveTotalRounds)
          : 0;

    let sharpestCandidate:
      | { teamName: string; teamColor: string; avgClues: number; solvedCount: number; totalScore: number }
      | undefined;
    let bestStreakCandidate: { teamName: string; teamColor: string; streak: number } | undefined;
    let mostGuessesCandidate: { teamName: string; teamColor: string; wrongGuesses: number } | undefined;

    const teams: LiveTeamPublic[] = ranked.map(({ team, totalScore, solvedCount, totalSolveMs, rank }) => {
      const rec = team.rounds[room.roundIndex];
      const musicAns = mode === 'music' ? room.musicRounds?.[mIdx]?.[team.id] : undefined;
      const showLastRound = room.phase === 'reveal' || room.phase === 'leaderboard' || room.phase === 'finished';

      let summaryFields: Partial<LiveTeamPublic> = {};
      if (showSummaryStats) {
        const roundOutcomes: Array<'solved' | 'missed'> = [];
        const musicRoundOutcomes: Array<{ artist: MusicFieldGrade; title: MusicFieldGrade }> = [];
        let musicHitsCount = 0;
        let runningStreak = 0;
        let bestStreak = 0;
        let totalCluesUsed = 0;
        let solvedCluesUsed = 0;
        let solvedGeoRounds = 0;
        let totalWrongGuesses = 0;

        if (isUnified) {
          const items = room.items ?? [];
          for (const itemIdx of completedQuestionIndices) {
            const it = items[itemIdx];
            if (!it || it.kind === 'intro') continue;
            let isSolved = false;
            if (it.kind === 'geo') {
              const r = team.rounds[itemIdx];
              isSolved = r?.status === 'solved';
              const clues = r?.purchasedClues.length ?? 0;
              totalCluesUsed += clues;
              totalWrongGuesses += r?.wrongGuessIds.length ?? 0;
              if (isSolved) {
                solvedCluesUsed += clues;
                solvedGeoRounds++;
              }
            } else if (it.kind === 'music') {
              const mr = room.musicRounds?.[itemIdx]?.[team.id];
              const artistGrade: MusicFieldGrade = mr?.artistGrade ?? 'wrong';
              const titleGrade: MusicFieldGrade = mr?.titleGrade ?? 'wrong';
              if (mode === 'music') {
                musicRoundOutcomes.push({ artist: artistGrade, title: titleGrade });
                if (artistGrade !== 'wrong') musicHitsCount++;
                if (titleGrade !== 'wrong') musicHitsCount++;
              }
              isSolved = (mr?.totalScore ?? 0) > 0;
            } else if (it.kind === 'confidence') {
              const res = room.confidenceRounds?.[itemIdx]?.results?.find((x) => x.teamId === team.id);
              isSolved = Boolean(res?.hit);
            } else if (it.kind === 'portrait') {
              const res = room.portraitRounds?.[itemIdx]?.results?.find((x) => x.teamId === team.id);
              isSolved = Boolean(res?.correct);
            } else if (it.kind === 'match') {
              const res = room.matchRounds?.[itemIdx]?.results?.find((x) => x.teamId === team.id);
              isSolved = (res?.correctCount ?? 0) > 0;
            } else if (it.kind === 'true_false') {
              const res = room.trueFalseRounds?.[itemIdx]?.results?.find((x) => x.teamId === team.id);
              isSolved = Boolean(res?.correct);
            }

            roundOutcomes.push(isSolved ? 'solved' : 'missed');
            if (isSolved) {
              runningStreak++;
              if (runningStreak > bestStreak) bestStreak = runningStreak;
            } else {
              runningStreak = 0;
            }
          }
        } else {
          for (let i = 0; i < completedCount; i++) {
            if (this.isRoundTest(room, i)) continue;
            if (mode === 'music') {
              const mr = room.musicRounds?.[i]?.[team.id];
              const artistGrade: MusicFieldGrade = mr?.artistGrade ?? 'wrong';
              const titleGrade: MusicFieldGrade = mr?.titleGrade ?? 'wrong';
              musicRoundOutcomes.push({ artist: artistGrade, title: titleGrade });
              if (artistGrade !== 'wrong') musicHitsCount++;
              if (titleGrade !== 'wrong') musicHitsCount++;
              const isSolved = (mr?.totalScore ?? 0) > 0;
              roundOutcomes.push(isSolved ? 'solved' : 'missed');
              if (isSolved) {
                runningStreak++;
                if (runningStreak > bestStreak) bestStreak = runningStreak;
              } else {
                runningStreak = 0;
              }
            } else {
              const r = team.rounds[i];
              const isSolved = r?.status === 'solved';
              roundOutcomes.push(isSolved ? 'solved' : 'missed');
              const clues = r?.purchasedClues.length ?? 0;
              totalCluesUsed += clues;
              totalWrongGuesses += r?.wrongGuessIds.length ?? 0;
              if (isSolved) {
                runningStreak++;
                if (runningStreak > bestStreak) bestStreak = runningStreak;
                solvedCluesUsed += clues;
                solvedGeoRounds++;
              } else {
                runningStreak = 0;
              }
            }
          }
        }

        summaryFields = {
          roundOutcomes,
          ...(mode === 'music' ? { musicRoundOutcomes, musicHitsCount } : {}),
          currentStreak: runningStreak,
          bestStreak,
          totalCluesUsed,
          totalWrongGuesses,
        };

        if (solvedGeoRounds > 0) {
          const avgClues = Math.round((solvedCluesUsed / solvedGeoRounds) * 10) / 10;
          if (
            !sharpestCandidate ||
            avgClues < sharpestCandidate.avgClues ||
            (avgClues === sharpestCandidate.avgClues &&
              (solvedGeoRounds > sharpestCandidate.solvedCount ||
                (solvedGeoRounds === sharpestCandidate.solvedCount && totalScore > sharpestCandidate.totalScore)))
          ) {
            sharpestCandidate = {
              teamName: team.name,
              teamColor: team.color,
              avgClues,
              solvedCount: solvedGeoRounds,
              totalScore,
            };
          }
        }

        if (bestStreak >= 2 && (!bestStreakCandidate || bestStreak > bestStreakCandidate.streak)) {
          bestStreakCandidate = {
            teamName: team.name,
            teamColor: team.color,
            streak: bestStreak,
          };
        }

        if (totalWrongGuesses >= 1 && (!mostGuessesCandidate || totalWrongGuesses > mostGuessesCandidate.wrongGuesses)) {
          mostGuessesCandidate = {
            teamName: team.name,
            teamColor: team.color,
            wrongGuesses: totalWrongGuesses,
          };
        }
      }

      let lastRoundFields: Partial<LiveTeamPublic> = {};
      if (showLastRound && !currentRoundIsTest) {
        if (isUnified) {
          const lastIdx =
            currentItem && currentItem.kind !== 'intro'
              ? room.roundIndex
              : completedQuestionIndices[completedQuestionIndices.length - 1];
          const lastItem = lastIdx !== undefined ? room.items?.[lastIdx] : undefined;
          if (lastIdx !== undefined && lastItem) {
            if (lastItem.kind === 'geo') {
              const r = team.rounds[lastIdx];
              if (r) {
                lastRoundFields = {
                  lastRoundScore: r.roundScore,
                  lastRoundBaseScore: r.baseScore,
                  lastRoundTimeBonus: r.timeBonus,
                  lastRoundSolved: r.status === 'solved',
                };
              }
            } else if (lastItem.kind === 'music') {
              const ma = room.musicRounds?.[lastIdx]?.[team.id];
              if (ma) {
                lastRoundFields = {
                  lastRoundScore: ma.totalScore,
                  lastRoundBaseScore: ma.baseScore,
                  lastRoundTimeBonus: ma.artistSpeedBonus + ma.titleSpeedBonus,
                  lastRoundSolved: ma.totalScore > 0,
                };
              }
            } else if (lastItem.kind === 'confidence') {
              const res = room.confidenceRounds?.[lastIdx]?.results?.find((x) => x.teamId === team.id);
              if (res) {
                lastRoundFields = {
                  lastRoundScore: res.points,
                  lastRoundSolved: Boolean(res.hit),
                };
              }
            } else if (lastItem.kind === 'portrait') {
              const res = room.portraitRounds?.[lastIdx]?.results?.find((x) => x.teamId === team.id);
              if (res) {
                lastRoundFields = {
                  lastRoundScore: res.points,
                  lastRoundSolved: res.correct,
                };
              }
            } else if (lastItem.kind === 'match') {
              const res = room.matchRounds?.[lastIdx]?.results?.find((x) => x.teamId === team.id);
              if (res) {
                lastRoundFields = {
                  lastRoundScore: res.points,
                  lastRoundSolved: res.correctCount > 0,
                };
              }
            } else if (lastItem.kind === 'true_false') {
              const res = room.trueFalseRounds?.[lastIdx]?.results?.find((x) => x.teamId === team.id);
              if (res) {
                lastRoundFields = {
                  lastRoundScore: res.points,
                  lastRoundSolved: Boolean(res.correct),
                };
              }
            }
          }
        } else if (mode === 'music') {
          if (musicAns) {
            lastRoundFields = {
              lastRoundScore: musicAns.totalScore,
              lastRoundBaseScore: musicAns.baseScore,
              lastRoundTimeBonus: musicAns.artistSpeedBonus + musicAns.titleSpeedBonus,
              lastRoundSolved: musicAns.totalScore > 0,
            };
          }
        } else if (rec) {
          lastRoundFields = {
            lastRoundScore: rec.roundScore,
            lastRoundBaseScore: rec.baseScore,
            lastRoundTimeBonus: rec.timeBonus,
            lastRoundSolved: rec.status === 'solved',
          };
        }
      }

      return {
        id: team.id,
        name: team.name,
        color: team.color,
        totalScore,
        solvedCount,
        totalSolveMs,
        rank,
        prevRank: team.prevRank,
        currentStatus: rec?.status ?? 'thinking',
        currentCluesCount: rec?.purchasedClues.length ?? 0,
        currentWrongCount: rec?.wrongGuessIds.length ?? 0,
        ...(team.scoreAdjustment ? { scoreAdjustment: team.scoreAdjustment } : {}),
        ...lastRoundFields,
        ...summaryFields,
      };
    });

    const snapshot: LiveRoomSnapshot = {
      code: room.code,
      name: room.name,
      mode,
      phase: room.phase,
      role,
      revision: room.revision ?? 0,
      serverNow: nowMs,
      roundIndex: effectiveRoundIndex,
      totalRounds: effectiveTotalRounds,
      roundDurationSeconds: room.roundDurationSeconds,
      roundStartedAt: room.roundStartedAt,
      roundEndsAt: room.roundEndsAt,
      pausedAt: room.pausedAt,
      remainingMs: this.computeRemainingMs(room, nowMs),
      autoEndAt: room.autoEndAt,
      currentPersonId,
      currentPersonIsLiving,
      ...(currentRoundIsTest ? { currentRoundIsTest: true } : {}),
      ...(totalTestQuestions > 0 ? { totalTestQuestions } : {}),
      ...(isUnified
        ? {
            currentItemId: currentItem?.id ?? null,
            currentItemKind: currentItem?.kind ?? null,
            questionNumber,
            totalQuestions,
            hasMoreQuestions,
            playedItemIds: (room.playedItemIndices ?? [])
              .map((idx) => room.items?.[idx]?.id)
              .filter((x): x is string => Boolean(x)),
          }
        : {
            questionNumber,
            totalQuestions,
            hasMoreQuestions,
          }),
      ...(room.announcement ? { announcement: room.announcement } : {}),
      teams,
    };

    if (isUnified) {
      const customNames = this.buildCustomSearchNames(room);
      if (customNames.length > 0) {
        snapshot.customSearchNames = customNames;
      }

      if (role === 'host') {
        const playedSet = new Set(room.playedItemIndices ?? []);
        snapshot.hostPlaylist = (room.items ?? []).map((it, idx): LiveHostPlaylistEntry => ({
          index: idx,
          id: it.id,
          kind: it.kind,
          label: getQuizItemLabel(it),
          ...(it.kind === 'intro' ? { sublabel: it.introFor } : {}),
          played: playedSet.has(idx),
          ...(it.kind !== 'intro' && it.isTest ? { isTest: true } : {}),
        }));
      }

      if (room.phase === 'intro' && currentItem?.kind === 'intro') {
        snapshot.activeIntro = currentItem;
      }

      if (room.phase === 'confidence') {
        const cr = room.confidenceRounds?.[room.roundIndex];
        if (cr) {
          const revealed = cr.status === 'revealed';
          const guessesRevealed = cr.status === 'guesses_revealed';
          const view: LiveConfidenceRoundView = {
            questionId: cr.questionId,
            prompt: cr.prompt,
            unit: cr.unit,
            ...(cr.hint ? { hint: cr.hint } : {}),
            ...(cr.allowNegative ? { allowNegative: true } : {}),
            status: cr.status,
            startedAt: cr.startedAt,
            endsAt: cr.endsAt,
            pausedRemainingMs: cr.pausedRemainingMs,
            revealNonce: cr.revealNonce,
            revealAnswerAt: cr.revealAnswerAt,
            answeredTeamIds: Object.keys(cr.submissions),
          };
          if (role === 'team' && selfTeam) {
            view.mySubmission = cr.submissions[selfTeam.id] ?? null;
          }
          if (role === 'host' || revealed) {
            view.answer = cr.answer;
            if (cr.explanation) view.explanation = cr.explanation;
          }
          if (revealed && cr.results) {
            view.results = cr.results;
          } else if (guessesRevealed) {
            view.results = this.buildConfidencePreviewResults(room, cr);
          }
          snapshot.activeConfidenceRound = view;
        }
      }

      if (room.phase === 'portrait') {
        const pr = room.portraitRounds?.[room.roundIndex];
        if (pr) {
          const revealed = pr.status === 'revealed';
          const visibleCount = revealed ? 3 : pr.step;
          const view: LivePortraitRoundView = {
            questionId: pr.questionId,
            imageUrl: pr.imageUrl,
            status: pr.status,
            step: pr.step,
            stepDurationSec: pr.stepDurationSec,
            stepEndsAt: pr.stepEndsAt,
            pausedRemainingMs: pr.pausedRemainingMs,
            visibleClues: pr.clues.slice(0, visibleCount),
            startedAt: pr.startedAt,
            answeredTeams: Object.values(pr.submissions).map((s) => ({
              teamId: s.teamId,
              submittedStep: s.submittedStep,
            })),
          };
          if (role === 'team' && selfTeam) {
            view.mySubmission = pr.submissions[selfTeam.id] ?? null;
          }
          if (role === 'host' || revealed) {
            view.answerName = pr.name;
            if (pr.personId) view.personId = pr.personId;
            view.lifespan = pr.lifespan;
            if (pr.memorialLabel) view.memorialLabel = pr.memorialLabel;
            view.summary = pr.summary;
          }
          if (revealed && pr.results) {
            view.results = pr.results;
          } else if (role === 'host') {
            view.results = this.evaluatePortraitResults(room, pr);
          }
          snapshot.activePortraitRound = view;
        }
      }

      if (room.phase === 'match') {
        const mr = room.matchRounds?.[room.roundIndex];
        if (mr) {
          const revealed = mr.status === 'revealed';
          const workById = new Map<string, MatchPublicWork>();
          for (const p of mr.pairs) {
            workById.set(p.id, { workId: p.id, workLabel: p.workLabel });
          }
          for (const d of mr.distractors) {
            workById.set(d.workId, d);
          }
          const view: LiveMatchRoundView = {
            setId: mr.setId,
            title: mr.title,
            subtitle: mr.subtitle,
            status: mr.status,
            startedAt: mr.startedAt,
            endsAt: mr.endsAt,
            pausedRemainingMs: mr.pausedRemainingMs,
            revealNonce: mr.revealNonce,
            revealAnswerAt: mr.revealAnswerAt,
            pairCount: mr.pairs.length,
            workCount: mr.pairs.length + mr.distractors.length,
            portraits: mr.pairs.map((p) => ({ id: p.id, imageUrl: p.imageUrl })),
            works: mr.workOrder
              .map((id) => workById.get(id))
              .filter((w): w is MatchPublicWork => Boolean(w)),
            answeredTeamIds: Object.keys(mr.submissions),
          };
          if (role === 'team' && selfTeam) {
            view.mySubmission = mr.submissions[selfTeam.id] ?? null;
          }
          if (role === 'host' || revealed) {
            view.solutionPairs = mr.pairs;
            view.distractorLabels = mr.distractors.map((d) => d.workLabel);
          }
          if (revealed && mr.results) {
            view.results = mr.results;
          }
          snapshot.activeMatchRound = view;
        }
      }

      if (room.phase === 'true_false') {
        const tfr = room.trueFalseRounds?.[room.roundIndex];
        if (tfr) {
          const revealed = tfr.status === 'revealed';
          const answersRevealed = tfr.status === 'answers_revealed';
          const view: LiveTrueFalseRoundView = {
            questionId: tfr.questionId,
            statement: tfr.statement,
            style: tfr.style,
            ...(tfr.attribution ? { attribution: tfr.attribution } : {}),
            points: tfr.points,
            status: tfr.status,
            startedAt: tfr.startedAt,
            endsAt: tfr.endsAt,
            pausedRemainingMs: tfr.pausedRemainingMs,
            revealNonce: tfr.revealNonce,
            revealAnswerAt: tfr.revealAnswerAt,
            answeredTeamIds: Object.keys(tfr.submissions),
          };
          if (role === 'team' && selfTeam) {
            view.mySubmission = tfr.submissions[selfTeam.id] ?? null;
          }
          if (role === 'host' || revealed) {
            view.answer = tfr.answer;
            if (tfr.explanation) view.explanation = tfr.explanation;
          }
          if (revealed && tfr.results) {
            view.results = tfr.results;
          } else if (role === 'host') {
            view.results = this.evaluateTrueFalseResults(room, tfr);
          } else if (answersRevealed) {
            view.results = this.buildTrueFalsePreviewResults(room, tfr);
          }
          snapshot.activeTrueFalseRound = view;
        }
      }
    }

    const includeRevealDetails =
      room.phase === 'reveal' ||
      room.phase === 'leaderboard' ||
      room.phase === 'finished' ||
      role === 'host';

    if (includeRevealDetails && room.phase !== 'lobby') {
      const revealDetails: LiveTeamRevealDetail[] = ranked.map(({ team }) => {
        const rec = team.rounds[room.roundIndex] ?? createEmptyRoundRecord();
        return {
          teamId: team.id,
          teamName: team.name,
          teamColor: team.color,
          status: rec.status,
          cluesUsed: [...rec.purchasedClues],
          wrongGuessIds: [...rec.wrongGuessIds],
          baseScore: rec.baseScore,
          timeBonus: rec.timeBonus,
          roundScore: rec.roundScore,
          solveMs: rec.solveMs,
        };
      });
      snapshot.revealDetails = revealDetails;
    }

    if (
      role === 'screen' &&
      (room.phase === 'question' || room.phase === 'reveal' || room.phase === 'music_part1' || room.phase === 'music_part2')
    ) {
      if (room.phase === 'question') {
        const ghosts: LiveScreenGhost[] = [];
        for (const team of room.teams) {
          const rec = team.rounds[room.roundIndex];
          if (!rec) continue;
          for (const pid of rec.wrongGuessIds) {
            ghosts.push({
              teamId: team.id,
              teamName: team.name,
              teamColor: team.color,
              personId: pid,
            });
          }
        }
        snapshot.screenLiveGhosts = ghosts;
      }

      snapshot.screenActivityFeed = room.activityFeed
        .filter((ev) => ev.type !== 'joined' && ev.type !== 'kicked')
        .slice(0, 30)
        .map((ev) => {
          const { hostMusicMeta: _hostOnly, ...withoutHostMeta } = ev;
          if (withoutHostMeta.type === 'clue' || withoutHostMeta.type === 'music_locked') {
            return withoutHostMeta;
          }
          // Dölj gissad person och exakt poäng i skärmens flöde för att undvika spoilers
          const { detail: _omitted, ...safe } = withoutHostMeta;
          return safe;
        });
    }

    if (role === 'host') {
      if (!isUnified && mode === 'geo') {
        snapshot.hostPersonIds = [...room.personIds];
        if (room.testRoundIndices && room.testRoundIndices.length > 0) {
          snapshot.hostTestRoundIndices = [...room.testRoundIndices];
        }
        if (room.queuedMusicTracks && room.queuedMusicTracks.length > 0) {
          snapshot.hostQueuedMusicTracks = [...room.queuedMusicTracks];
        }
      }
      const hostTeams: LiveHostTeamDetail[] = ranked.map(({ team, totalScore, solvedCount, rank }) => {
        const rec = team.rounds[room.roundIndex] ?? createEmptyRoundRecord();
        return {
          teamId: team.id,
          teamName: team.name,
          teamColor: team.color,
          pin: team.pin,
          totalScore,
          solvedCount,
          rank,
          scoreAdjustment: team.scoreAdjustment ?? 0,
          status: rec.status,
          cluesUsed: [...rec.purchasedClues],
          wrongGuessIds: [...rec.wrongGuessIds],
          baseScore: rec.baseScore,
          timeBonus: rec.timeBonus,
          roundScore: rec.roundScore,
          solveMs: rec.solveMs,
        };
      });
      snapshot.hostTeams = hostTeams;
      snapshot.activityFeed = room.activityFeed.slice(0, 40);
    }

    if (role === 'team' && selfTeam) {
      const rankedSelf = ranked.find((r) => r.team.id === selfTeam.id);
      const currentRec = selfTeam.rounds[room.roundIndex] ?? createEmptyRoundRecord();
      const history: LiveSelfRoundHistoryEntry[] = [];
      if (isUnified) {
        const items = room.items ?? [];
        const playedSet = new Set(room.playedItemIndices ?? []);
        for (let i = 0; i < items.length; i++) {
          const it = items[i]!;
          if (it.kind !== 'geo' || it.isTest || !playedSet.has(i) || skippedSet.has(i)) continue;
          const r = selfTeam.rounds[i];
          if (!r) continue;
          if (i === room.roundIndex && room.phase === 'question' && r.status === 'thinking') continue;
          history.push({
            roundIndex: i,
            personId: it.personId,
            status: r.status,
            baseScore: r.baseScore,
            timeBonus: r.timeBonus,
            roundScore: r.roundScore,
            solveMs: r.solveMs,
          });
        }
      } else {
        const maxRound = room.phase === 'lobby' ? -1 : room.roundIndex;
        for (let i = 0; i <= maxRound; i++) {
          if (this.isRoundTest(room, i)) continue;
          const r = selfTeam.rounds[i];
          const pid = room.personIds[i];
          if (!r || !pid) continue;
          if (i === room.roundIndex && room.phase === 'question' && r.status === 'thinking') continue;
          history.push({
            roundIndex: i,
            personId: pid,
            status: r.status,
            baseScore: r.baseScore,
            timeBonus: r.timeBonus,
            roundScore: r.roundScore,
            solveMs: r.solveMs,
          });
        }
      }

      snapshot.selfTeam = {
        id: selfTeam.id,
        name: selfTeam.name,
        color: selfTeam.color,
        pin: selfTeam.pin,
        totalScore: rankedSelf?.totalScore ?? 0,
        solvedCount: rankedSelf?.solvedCount ?? 0,
        rank: rankedSelf?.rank ?? ranked.length + 1,
        prevRank: selfTeam.prevRank,
        currentRound: {
          status: currentRec.status,
          purchasedClues: [...currentRec.purchasedClues],
          wrongGuessIds: [...currentRec.wrongGuessIds],
          baseScore: currentRec.baseScore,
          timeBonus: currentRec.timeBonus,
          roundScore: currentRec.roundScore,
          solveMs: currentRec.solveMs,
        },
        history,
      };
    }

    if (isMusicView) {
      const musicTrack = this.getActiveMusicTrack(room);
      snapshot.musicTrackIndex = isUnified ? Math.max(0, questionNumber - 1) : mIdx;
      snapshot.musicTotalTracks = isUnified ? totalQuestions : tracks.length;
      snapshot.musicCountdownDurationSeconds = room.musicCountdownDurationSeconds ?? null;
      const track = musicTrack;
      const revealTrack =
        role === 'host' || room.phase === 'reveal' || room.phase === 'leaderboard' || room.phase === 'finished';

      if (track && room.phase !== 'lobby') {
        const publicTrack: MusicTrackPublic = {
          id: track.id,
          index: mIdx,
          ...(track.isTest ? { isTest: true } : {}),
          ...(revealTrack
            ? {
                title: track.title,
                artist: track.artist,
                part1File: track.part1File,
                part2File: track.part2File,
                ...(track.note ? { note: track.note } : {}),
                ...(track.imageUrl ? { imageUrl: track.imageUrl } : {}),
                ...(track.spotifyUrl ? { spotifyUrl: track.spotifyUrl } : {}),
              }
            : {}),
        };
        snapshot.musicCurrentTrack = publicTrack;
      } else {
        snapshot.musicCurrentTrack = null;
      }

      if (role === 'host' && !isUnified) {
        snapshot.musicHostTracks = tracks.map((tr, idx) => ({
          id: tr.id,
          index: idx,
          title: tr.title,
          artist: tr.artist,
          part1File: tr.part1File,
          part2File: tr.part2File,
          ...(tr.note ? { note: tr.note } : {}),
          ...(tr.imageUrl ? { imageUrl: tr.imageUrl } : {}),
          ...(tr.spotifyUrl ? { spotifyUrl: tr.spotifyUrl } : {}),
          ...(tr.isTest ? { isTest: true } : {}),
        }));
      }

      if (
        (role === 'screen' || role === 'host') &&
        (room.phase === 'music_part1' || room.phase === 'music_part2' || room.phase === 'music_grading')
      ) {
        const statuses: MusicTeamStatusPublic[] = ranked.map(({ team }) => {
          const ans = room.musicRounds?.[mIdx]?.[team.id] ?? createEmptyMusicAnswer();
          const hasPart1Artist = ans.part1Artist.trim().length > 0;
          const hasPart1Title = ans.part1Title.trim().length > 0;
          const hasPart2Artist = ans.part2Artist.trim().length > 0;
          const hasPart2Title = ans.part2Title.trim().length > 0;
          return {
            teamId: team.id,
            teamName: team.name,
            teamColor: team.color,
            hasPart1Artist,
            hasPart1Title,
            hasPart2Artist,
            hasPart2Title,
            artistLockedAt: ans.part2ArtistAt ?? ans.part1ArtistAt,
            titleLockedAt: ans.part2TitleAt ?? ans.part1TitleAt,
          };
        });
        snapshot.musicTeamStatuses = statuses;
      }

      const includeGradingRows =
        (role === 'host' && room.phase !== 'lobby') || room.phase === 'reveal';
      if (includeGradingRows) {
        const rows: MusicGradingTeamRow[] = ranked.map(({ team }) => {
          const ans = room.musicRounds?.[mIdx]?.[team.id] ?? createEmptyMusicAnswer();
          return {
            teamId: team.id,
            teamName: team.name,
            teamColor: team.color,
            part1Artist: ans.part1Artist,
            part1Title: ans.part1Title,
            part1ArtistAt: ans.part1ArtistAt,
            part1TitleAt: ans.part1TitleAt,
            part2Artist: ans.part2Artist,
            part2Title: ans.part2Title,
            part2ArtistAt: ans.part2ArtistAt,
            part2TitleAt: ans.part2TitleAt,
            artistGrade: ans.artistGrade,
            titleGrade: ans.titleGrade,
            artistSpeedLost: isMusicSpeedBonusLost(ans.part1Artist, ans.artistGrade),
            titleSpeedLost: isMusicSpeedBonusLost(ans.part1Title, ans.titleGrade),
            artistSpeedBonus: ans.artistSpeedBonus,
            titleSpeedBonus: ans.titleSpeedBonus,
            artistSpeedRank: ans.artistSpeedRank ?? null,
            titleSpeedRank: ans.titleSpeedRank ?? null,
            baseScore: ans.baseScore,
            totalScore: ans.totalScore,
          };
        });
        snapshot.musicGradingTeams = rows;
      }

      if (role === 'team' && selfTeam && room.phase !== 'lobby') {
        const ans = room.musicRounds?.[mIdx]?.[selfTeam.id] ?? createEmptyMusicAnswer();
        snapshot.musicSelfAnswer = { ...ans };
      }
    }

    if (showSummaryStats && isUnified) {
      const items = room.items ?? [];
      const unifiedRoundHistory: LiveUnifiedRoundHistoryEntry[] = [];
      let roundNum = 0;
      let fastestSolve: LiveHighlightStats['fastestSolve'];

      const cumulativeByTeam = new Map<string, number>();
      for (const t of room.teams) cumulativeByTeam.set(t.id, room.carryOverScores?.[t.id] ?? 0);
      const seriesPointsByTeam = new Map<string, number[]>();
      for (const t of room.teams) seriesPointsByTeam.set(t.id, [cumulativeByTeam.get(t.id) ?? 0]);
      const roundNumbers = [0];
      let maxPoints = 1;

      for (const itemIdx of completedQuestionIndices) {
        const it = items[itemIdx];
        if (!it || it.kind === 'intro') continue;
        roundNum += 1;
        roundNumbers.push(roundNum);
        let solvedCount = 0;
        let topTeamName: string | undefined;
        let topTeamColor: string | undefined;
        let topScore: number | undefined;
        let fastestTeamName: string | undefined;
        let fastestTeamColor: string | undefined;
        let fastestSolveMs: number | undefined;
        let answerSummary = '';

        for (const t of room.teams) {
          let pts = 0;
          let solved = false;
          if (it.kind === 'geo') {
            const r = t.rounds[itemIdx];
            if (r?.status === 'solved') {
              pts = r.roundScore;
              solved = true;
              if (r.solveMs !== null && (fastestSolveMs === undefined || r.solveMs < fastestSolveMs)) {
                fastestSolveMs = r.solveMs;
                fastestTeamName = t.name;
                fastestTeamColor = t.color;
              }
            }
            answerSummary = it.personId;
          } else if (it.kind === 'music') {
            const a = room.musicRounds?.[itemIdx]?.[t.id];
            if (a) {
              pts = a.totalScore;
              solved = a.artistGrade !== 'wrong' || a.titleGrade !== 'wrong';
            }
            answerSummary = `${it.artist} – ${it.title}`;
          } else if (it.kind === 'confidence') {
            const cr = room.confidenceRounds?.[itemIdx];
            const r = cr?.results?.find((x) => x.teamId === t.id);
            if (r) {
              pts = r.points;
              solved = Boolean(r.hit);
            }
            answerSummary = `${it.answer} ${it.unit}`;
          } else if (it.kind === 'portrait') {
            const pr = room.portraitRounds?.[itemIdx];
            const r = pr?.results?.find((x) => x.teamId === t.id);
            if (r) {
              pts = r.points;
              solved = r.correct;
            }
            answerSummary = it.name;
          } else if (it.kind === 'match') {
            const mr = room.matchRounds?.[itemIdx];
            const r = mr?.results?.find((x) => x.teamId === t.id);
            if (r) {
              pts = r.points;
              solved = r.correctCount > 0;
            }
            answerSummary = `${it.pairs.length} par`;
          } else if (it.kind === 'true_false') {
            const tfr = room.trueFalseRounds?.[itemIdx];
            const r = tfr?.results?.find((x) => x.teamId === t.id);
            if (r) {
              pts = r.points;
              solved = Boolean(r.correct);
            }
            answerSummary = it.answer ? 'Sant' : 'Falskt';
          }

          if (solved) solvedCount += 1;
          if (pts > 0 && (topScore === undefined || pts > topScore)) {
            topScore = pts;
            topTeamName = t.name;
            topTeamColor = t.color;
          }
          const nextTotal = (cumulativeByTeam.get(t.id) ?? 0) + pts;
          cumulativeByTeam.set(t.id, nextTotal);
          seriesPointsByTeam.get(t.id)?.push(nextTotal);
          if (nextTotal > maxPoints) maxPoints = nextTotal;
        }

        if (
          it.kind === 'geo' &&
          fastestSolveMs !== undefined &&
          fastestTeamName &&
          fastestTeamColor &&
          (!fastestSolve || fastestSolveMs < fastestSolve.solveMs)
        ) {
          fastestSolve = {
            teamName: fastestTeamName,
            teamColor: fastestTeamColor,
            solveMs: fastestSolveMs,
            roundIndex: roundNum - 1,
            personId: it.personId,
          };
        }

        unifiedRoundHistory.push({
          roundNumber: roundNum,
          itemIndex: itemIdx,
          itemId: it.id,
          kind: it.kind,
          title: getQuizItemLabel(it),
          answerSummary,
          ...(it.kind === 'geo' ? { personId: it.personId } : {}),
          ...(fastestSolveMs !== undefined
            ? {
                fastestTeamName,
                fastestTeamColor,
                fastestSolveMs,
              }
            : {}),
          ...(topTeamName ? { topTeamName, topTeamColor, topScore } : {}),
          solvedCount,
          totalTeams: room.teams.length,
        });
      }

      snapshot.unifiedRoundHistory = unifiedRoundHistory;
      snapshot.progression = {
        roundNumbers,
        series: ranked.map(({ team }) => ({
          teamId: team.id,
          teamName: team.name,
          teamColor: team.color,
          points: seriesPointsByTeam.get(team.id) ?? [0],
        })),
        maxPoints,
      };

      const highlights: LiveHighlightStats = {};
      if (fastestSolve) highlights.fastestSolve = fastestSolve;
      if (sharpestCandidate) {
        highlights.sharpestTeam = {
          teamName: sharpestCandidate.teamName,
          teamColor: sharpestCandidate.teamColor,
          avgClues: sharpestCandidate.avgClues,
          solvedCount: sharpestCandidate.solvedCount,
        };
      }
      if (bestStreakCandidate) highlights.bestStreakTeam = bestStreakCandidate;
      if (mostGuessesCandidate) highlights.mostGuessesTeam = mostGuessesCandidate;
      snapshot.highlights = highlights;
    } else if (showSummaryStats && mode === 'music') {
      const musicRoundHistory: MusicRoundHistorySummary[] = tracks
        .slice(0, completedCount)
        .map((track, idx) => ({ track, idx }))
        .filter(({ track }) => !track.isTest)
        .map(({ track, idx }) => {
          let solvedBothCount = 0;
          let solvedAnyCount = 0;
          let topTeamName: string | undefined;
          let topTeamColor: string | undefined;
          let topScore: number | undefined;
          for (const t of room.teams) {
            const ans = room.musicRounds?.[idx]?.[t.id];
            if (!ans) continue;
            const hasArtist = ans.artistGrade !== 'wrong';
            const hasTitle = ans.titleGrade !== 'wrong';
            if (hasArtist && hasTitle) solvedBothCount++;
            if (hasArtist || hasTitle) solvedAnyCount++;
            if (ans.totalScore > 0 && (topScore === undefined || ans.totalScore > topScore)) {
              topScore = ans.totalScore;
              topTeamName = t.name;
              topTeamColor = t.color;
            }
          }
          return {
            roundIndex: idx,
            trackId: track.id,
            title: track.title,
            artist: track.artist,
            ...(track.imageUrl ? { imageUrl: track.imageUrl } : {}),
            ...(track.spotifyUrl ? { spotifyUrl: track.spotifyUrl } : {}),
            solvedBothCount,
            solvedAnyCount,
            totalTeams: room.teams.length,
            ...(topTeamName ? { topTeamName, topTeamColor, topScore } : {}),
          };
        });
      snapshot.musicRoundHistory = musicRoundHistory;

      const highlights: LiveHighlightStats = {};
      if (bestStreakCandidate) highlights.bestStreakTeam = bestStreakCandidate;
      snapshot.highlights = highlights;
    } else if (showSummaryStats) {
      let fastestSolve: LiveHighlightStats['fastestSolve'];
      const roundHistory: LiveRoundHistorySummary[] = room.personIds
        .slice(0, completedCount)
        .map((pid, idx) => ({ pid, idx }))
        .filter(({ idx }) => !this.isRoundTest(room, idx))
        .map(({ pid, idx }) => {
          let solvedCount = 0;
          let fastestTeamName: string | undefined;
          let fastestTeamColor: string | undefined;
          let fastestSolveMs: number | undefined;

          for (const t of room.teams) {
            const r = t.rounds[idx];
            if (r?.status === 'solved') {
              solvedCount++;
              if (r.solveMs !== null && (fastestSolveMs === undefined || r.solveMs < fastestSolveMs)) {
                fastestSolveMs = r.solveMs;
                fastestTeamName = t.name;
                fastestTeamColor = t.color;
              }
            }
          }

          if (
            fastestSolveMs !== undefined &&
            fastestTeamName &&
            fastestTeamColor &&
            (!fastestSolve || fastestSolveMs < fastestSolve.solveMs)
          ) {
            fastestSolve = {
              teamName: fastestTeamName,
              teamColor: fastestTeamColor,
              solveMs: fastestSolveMs,
              roundIndex: idx,
              personId: pid,
            };
          }

          return {
            roundIndex: idx,
            personId: pid,
            solvedCount,
            totalTeams: room.teams.length,
            ...(fastestSolveMs !== undefined
              ? {
                  fastestTeamName,
                  fastestTeamColor,
                  fastestSolveMs,
                }
              : {}),
          };
        });

      snapshot.roundHistory = roundHistory;

      const highlights: LiveHighlightStats = {};
      if (fastestSolve) highlights.fastestSolve = fastestSolve;
      if (sharpestCandidate) {
        highlights.sharpestTeam = {
          teamName: sharpestCandidate.teamName,
          teamColor: sharpestCandidate.teamColor,
          avgClues: sharpestCandidate.avgClues,
          solvedCount: sharpestCandidate.solvedCount,
        };
      }
      if (bestStreakCandidate) highlights.bestStreakTeam = bestStreakCandidate;
      if (mostGuessesCandidate) highlights.mostGuessesTeam = mostGuessesCandidate;
      snapshot.highlights = highlights;
    }

    return snapshot;
  }

  subscribe(
    rawCode: string,
    role: LiveRole,
    token: string | undefined,
    req: IncomingMessage,
    res: ServerResponse
  ): void {
    const room = this.getRoomOrThrow(rawCode);
    let selfTeam: StoredTeam | undefined;
    if (role === 'host') {
      if (!token || token !== room.hostToken) {
        throw new LiveHttpError(403, 'Invalid host token');
      }
    } else if (role === 'team') {
      selfTeam = this.getTeamByTokenOrThrow(room, token);
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });

    const sub: Subscriber = {
      id: randomUUID(),
      role,
      teamId: selfTeam?.id,
      token,
      res,
    };

    let set = this.subscribers.get(room.code);
    if (!set) {
      set = new Set();
      this.subscribers.set(room.code, set);
    }
    set.add(sub);

    const initial = this.buildSnapshot(room, role, selfTeam);
    this.writeSseEvent(res, 'state', initial);

    req.on('close', () => {
      const currentSet = this.subscribers.get(room.code);
      if (currentSet) {
        currentSet.delete(sub);
        if (currentSet.size === 0) {
          this.subscribers.delete(room.code);
        }
      }
    });
  }

  private writeSseEvent(res: ServerResponse, eventName: string, data: unknown): void {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      // Ignorera trasig socket
    }
  }

  private broadcast(room: StoredRoom): void {
    const subs = this.subscribers.get(room.code);
    if (!subs || subs.size === 0) return;

    let screenSnapshot: LiveRoomSnapshot | null = null;
    let hostSnapshot: LiveRoomSnapshot | null = null;

    for (const sub of [...subs]) {
      if (sub.res.writableEnded || sub.res.destroyed) {
        subs.delete(sub);
        continue;
      }
      if (sub.role === 'screen') {
        if (!screenSnapshot) screenSnapshot = this.buildSnapshot(room, 'screen');
        this.writeSseEvent(sub.res, 'state', screenSnapshot);
      } else if (sub.role === 'host') {
        if (!hostSnapshot) hostSnapshot = this.buildSnapshot(room, 'host');
        this.writeSseEvent(sub.res, 'state', hostSnapshot);
      } else if (sub.role === 'team' && sub.teamId) {
        const team = room.teams.find((t) => t.id === sub.teamId);
        if (!team) {
          try {
            sub.res.end();
          } catch {}
          subs.delete(sub);
          continue;
        }
        this.writeSseEvent(sub.res, 'state', this.buildSnapshot(room, 'team', team));
      }
    }
  }

  private sendKeepalives(): void {
    for (const [code, subs] of this.subscribers.entries()) {
      for (const sub of [...subs]) {
        if (sub.res.writableEnded || sub.res.destroyed) {
          subs.delete(sub);
          continue;
        }
        try {
          sub.res.write(': ping\n\n');
        } catch {
          subs.delete(sub);
        }
      }
      if (subs.size === 0) {
        this.subscribers.delete(code);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.keepaliveInterval);
    for (const timer of this.roundTimers.values()) clearTimeout(timer);
    this.roundTimers.clear();
    for (const timer of this.autoEndTimers.values()) clearTimeout(timer);
    this.autoEndTimers.clear();
    for (const subs of this.subscribers.values()) {
      for (const sub of subs) {
        try {
          sub.res.end();
        } catch {}
      }
    }
    this.subscribers.clear();
  }
}
