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
import { CLUE_COSTS, type ClueType } from '../shared/scoring.ts';
import {
  AUTO_END_DELAY_MS,
  DEFAULT_ROUND_SECONDS,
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
  type LiveActivityEvent,
  type LiveHighlightStats,
  type LiveHostTeamDetail,
  type LivePhase,
  type LiveRole,
  type LiveRoomPublicInfo,
  type LiveRoomSnapshot,
  type LiveRoundHistorySummary,
  type LiveScreenGhost,
  type LiveSelfRoundHistoryEntry,
  type LiveTeamPublic,
  type LiveTeamRevealDetail,
  type TeamRoundStatus,
} from '../shared/liveRoom.ts';

const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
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
  rounds: Record<number, TeamRoundRecord>;
}

interface StoredRoom {
  code: string;
  name: string;
  hostToken: string;
  personIds: string[];
  livingPersonIds: string[];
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
        }
      } catch {
        // Ignorera korrupt rad
      }
    }
  }

  private persist(room: StoredRoom): void {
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

  private computeRemainingMs(room: StoredRoom, nowMs: number): number {
    if (room.phase !== 'question') return 0;
    if (room.pausedAt !== null) {
      return Math.max(0, room.remainingMsAtPause ?? 0);
    }
    if (room.roundEndsAt === null) return 0;
    return Math.max(0, room.roundEndsAt - nowMs);
  }

  private computeTeamTotals(room: StoredRoom, team: StoredTeam): {
    totalScore: number;
    solvedCount: number;
    totalSolveMs: number;
  } {
    let totalScore = 0;
    let solvedCount = 0;
    let totalSolveMs = 0;
    for (const [idxStr, rec] of Object.entries(team.rounds)) {
      const idx = Number(idxStr);
      // Räkna inte med pågående ronds resultat förrän ronden avslutats för rankingen, men när laget redan löst är det slutgiltigt
      if (idx > room.roundIndex) continue;
      if (rec.status === 'solved') {
        totalScore += rec.roundScore;
        solvedCount += 1;
        totalSolveMs += rec.solveMs ?? 0;
      }
    }
    return { totalScore, solvedCount, totalSolveMs };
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
    detail?: string
  ): void {
    const nowMs = this.now();
    const elapsedMs =
      room.phase === 'question' && room.roundStartedAt !== null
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
    };
    room.activityFeed.unshift(event);
    if (room.activityFeed.length > 40) {
      room.activityFeed.length = 40;
    }
  }

  createRoom(body: CreateLiveRoomRequest): CreateLiveRoomResponse {
    if (!Array.isArray(body.personIds)) {
      throw new LiveHttpError(400, 'personIds must be an array');
    }
    const seen = new Set<string>();
    const personIds: string[] = [];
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
    if (personIds.length > MAX_LIVE_ROUNDS) {
      throw new LiveHttpError(400, `At most ${MAX_LIVE_ROUNDS} persons are allowed`);
    }

    const personSet = new Set(personIds);
    const livingPersonIds: string[] = [];
    if (Array.isArray(body.livingPersonIds)) {
      for (const id of body.livingPersonIds) {
        if (typeof id === 'string' && personSet.has(id) && !livingPersonIds.includes(id)) {
          livingPersonIds.push(id);
        }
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
    const room: StoredRoom = {
      code,
      name,
      hostToken: randomBytes(18).toString('hex'),
      personIds,
      livingPersonIds,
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
      createdAt: nowMs,
      updatedAt: nowMs,
    };

    this.rooms.set(code, room);
    this.persist(room);

    return {
      code: room.code,
      hostToken: room.hostToken,
      name: room.name,
      totalRounds: room.personIds.length,
      roundDurationSeconds: room.roundDurationSeconds,
    };
  }

  getPublicInfo(rawCode: string): LiveRoomPublicInfo | null {
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) return null;
    const room = this.rooms.get(code);
    if (!room) return null;
    return {
      code: room.code,
      name: room.name,
      phase: room.phase,
      totalRounds: room.personIds.length,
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

    const currentPersonId = room.personIds[room.roundIndex] ?? '';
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

    const targetId = room.personIds[room.roundIndex] ?? '';
    if (rawPersonId === targetId) {
      const remainingMs = this.computeRemainingMs(room, nowMs);
      const tier = this.personTiers?.get(targetId) ?? 'standard';
      const scored = computeLiveRoundScore(tier, rec.purchasedClues, rec.wrongGuessIds.length, remainingMs);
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
        this.beginRound(room, 0, nowMs);
        break;
      }

      case 'pause': {
        if (room.phase !== 'question' || room.pausedAt !== null) {
          throw new LiveHttpError(409, 'Cannot pause right now');
        }
        room.remainingMsAtPause = this.computeRemainingMs(room, nowMs);
        room.pausedAt = nowMs;
        this.clearRoomTimers(room.code);
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'resume': {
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
        if (room.phase !== 'question') {
          throw new LiveHttpError(409, 'Can only add time during an active question');
        }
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

      case 'end_round': {
        if (room.phase !== 'question') {
          throw new LiveHttpError(409, 'No active question to end');
        }
        this.finalizeRound(room);
        this.broadcast(room);
        break;
      }

      case 'show_leaderboard': {
        if (room.phase !== 'reveal') {
          throw new LiveHttpError(409, 'Can only show leaderboard after reveal');
        }
        room.phase = room.roundIndex + 1 >= room.personIds.length ? 'finished' : 'leaderboard';
        this.persist(room);
        this.broadcast(room);
        break;
      }

      case 'next_round': {
        if (room.phase !== 'leaderboard' && room.phase !== 'reveal') {
          throw new LiveHttpError(409, 'Cannot advance round from current phase');
        }
        if (room.roundIndex + 1 >= room.personIds.length) {
          room.phase = 'finished';
          this.persist(room);
          this.broadcast(room);
        } else {
          this.beginRound(room, room.roundIndex + 1, nowMs);
        }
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
    // Spara nuvarande ranking som prevRank innan ronden börjar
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

    this.clearRoomTimers(room.code);
    room.roundIndex = nextIndex;
    room.phase = 'question';
    room.roundStartedAt = nowMs;
    room.roundEndsAt = nowMs + room.roundDurationSeconds * 1000;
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
    const ranked = this.computeRankedTeams(room);
    const currentPersonId = room.phase === 'lobby' ? null : (room.personIds[room.roundIndex] ?? null);
    const currentPersonIsLiving = currentPersonId ? room.livingPersonIds.includes(currentPersonId) : false;

    const showSummaryStats = room.phase === 'leaderboard' || room.phase === 'finished';
    const completedCount =
      room.phase === 'finished'
        ? room.personIds.length
        : room.phase === 'leaderboard'
          ? Math.min(room.roundIndex + 1, room.personIds.length)
          : 0;

    let sharpestCandidate:
      | { teamName: string; teamColor: string; avgClues: number; solvedCount: number; totalScore: number }
      | undefined;
    let bestStreakCandidate: { teamName: string; teamColor: string; streak: number } | undefined;
    let mostGuessesCandidate: { teamName: string; teamColor: string; wrongGuesses: number } | undefined;

    const teams: LiveTeamPublic[] = ranked.map(({ team, totalScore, solvedCount, totalSolveMs, rank }) => {
      const rec = team.rounds[room.roundIndex];
      const showLastRound = room.phase === 'reveal' || room.phase === 'leaderboard' || room.phase === 'finished';

      let summaryFields: Partial<LiveTeamPublic> = {};
      if (showSummaryStats) {
        const roundOutcomes: Array<'solved' | 'missed'> = [];
        let runningStreak = 0;
        let bestStreak = 0;
        let totalCluesUsed = 0;
        let solvedCluesUsed = 0;
        let solvedRounds = 0;
        let totalWrongGuesses = 0;

        for (let i = 0; i < completedCount; i++) {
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
            solvedRounds++;
          } else {
            runningStreak = 0;
          }
        }

        summaryFields = {
          roundOutcomes,
          currentStreak: runningStreak,
          bestStreak,
          totalCluesUsed,
          totalWrongGuesses,
        };

        if (solvedRounds > 0) {
          const avgClues = Math.round((solvedCluesUsed / solvedRounds) * 10) / 10;
          if (
            !sharpestCandidate ||
            avgClues < sharpestCandidate.avgClues ||
            (avgClues === sharpestCandidate.avgClues &&
              (solvedRounds > sharpestCandidate.solvedCount ||
                (solvedRounds === sharpestCandidate.solvedCount && totalScore > sharpestCandidate.totalScore)))
          ) {
            sharpestCandidate = {
              teamName: team.name,
              teamColor: team.color,
              avgClues,
              solvedCount: solvedRounds,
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
        ...(showLastRound && rec
          ? {
              lastRoundScore: rec.roundScore,
              lastRoundBaseScore: rec.baseScore,
              lastRoundTimeBonus: rec.timeBonus,
              lastRoundSolved: rec.status === 'solved',
            }
          : {}),
        ...summaryFields,
      };
    });

    const snapshot: LiveRoomSnapshot = {
      code: room.code,
      name: room.name,
      phase: room.phase,
      role,
      serverNow: nowMs,
      roundIndex: room.roundIndex,
      totalRounds: room.personIds.length,
      roundDurationSeconds: room.roundDurationSeconds,
      roundStartedAt: room.roundStartedAt,
      roundEndsAt: room.roundEndsAt,
      pausedAt: room.pausedAt,
      remainingMs: this.computeRemainingMs(room, nowMs),
      autoEndAt: room.autoEndAt,
      currentPersonId,
      currentPersonIsLiving,
      teams,
    };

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

    if (role === 'screen' && (room.phase === 'question' || room.phase === 'reveal')) {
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
          if (ev.type === 'clue') return ev;
          // Dölj gissad person och exakt poäng i skärmens flöde för att undvika spoilers
          const { detail: _omitted, ...safe } = ev;
          return safe;
        });
    }

    if (role === 'host') {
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
      const maxRound = room.phase === 'lobby' ? -1 : room.roundIndex;
      for (let i = 0; i <= maxRound; i++) {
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

    if (showSummaryStats) {
      let fastestSolve: LiveHighlightStats['fastestSolve'];
      const roundHistory: LiveRoundHistorySummary[] = room.personIds
        .slice(0, completedCount)
        .map((pid, idx) => {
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
