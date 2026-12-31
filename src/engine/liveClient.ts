/**
 * Klientbibliotek för Live Team Mode (/live): routing, REST-anrop, QR-kod och localStorage-sessioner.
 */

import QRCode from 'qrcode';
import type { ClueType } from '../../shared/scoring.ts';
import {
  isValidRoomCode,
  normalizeRoomCode,
  type CreateLiveRoomRequest,
  type CreateLiveRoomResponse,
  type HostActionRequest,
  type JoinLiveTeamResponse,
  type LiveRoomPublicInfo,
  type LiveRoomSnapshot,
} from '../../shared/liveRoom.ts';
import type { MusicTrack } from '../../shared/musicQuiz.ts';
import type { ConfidenceMarginPct } from '../../shared/partyMechanics.ts';
import type {
  QuizPack,
  QuizPackSummary,
  ValidatedQuizPackPayload,
} from '../../shared/quizPack.ts';
import { isValidPackId } from '../../shared/quizPack.ts';
import { isValidQuizId } from '../../shared/customQuiz.ts';
import { readStorageJson, writeStorageJson } from './safeStorage.ts';

export type LiveRoute =
  | { view: 'join' }
  | { view: 'control'; presetQuizId: string | null; presetPackId: string | null }
  | { view: 'team'; code: string }
  | { view: 'screen'; code: string }
  | { view: 'host'; code: string; tokenFromUrl: string | null }
  | { view: 'invalid'; rawCode: string };

const API_BASE = '/api/live/rooms';
const PACKS_API_BASE = '/api/packs';
const REQUEST_TIMEOUT_MS = 12_000;
const HOST_SESSIONS_KEY = 'livslinjen_live_hosts_v1';
const TEAM_SESSIONS_KEY = 'livslinjen_live_teams_v1';
const RECENT_ROOMS_KEY = 'livslinjen_live_recent_v1';
const MY_PACKS_KEY = 'livslinjen_my_packs_v1';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function isFreshTabMode(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('fresh') === '1';
}

export function parseLiveRoute(pathname: string, search = ''): LiveRoute | null {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  if (cleanPath === '/live') {
    return { view: 'join' };
  }
  if (cleanPath === '/live/control') {
    const params = new URLSearchParams(search);
    const q = params.get('quiz');
    const p = params.get('pack');
    return {
      view: 'control',
      presetQuizId: q && isValidQuizId(q) ? q : null,
      presetPackId: p && isValidPackId(p) ? p : null,
    };
  }

  const m = /^\/live\/([^/?#]+)(?:\/(screen|host))?$/i.exec(cleanPath);
  if (!m) {
    if (cleanPath.startsWith('/live/')) {
      let rawCode = cleanPath.slice(6).split('/')[0] ?? '';
      try {
        rawCode = decodeURIComponent(rawCode);
      } catch {}
      return { view: 'invalid', rawCode };
    }
    return null;
  }

  let decodedSegment = m[1]!;
  try {
    decodedSegment = decodeURIComponent(decodedSegment);
  } catch {}
  const code = normalizeRoomCode(decodedSegment);
  if (!isValidRoomCode(code)) {
    return { view: 'invalid', rawCode: decodedSegment };
  }

  const sub = m[2]?.toLowerCase();
  if (sub === 'screen') {
    return { view: 'screen', code };
  }
  if (sub === 'host') {
    const params = new URLSearchParams(search);
    const token = params.get('token');
    return { view: 'host', code, tokenFromUrl: token && token.trim() ? token.trim() : null };
  }
  return { view: 'team', code };
}

export function getLiveHubUrl(): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/live`;
}

export function getLiveControlUrl(): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/live/control`;
}

export function getLiveJoinUrl(code: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/live/${encodeURIComponent(normalizeRoomCode(code))}`;
}

export function getLiveScreenUrl(code: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/live/${encodeURIComponent(normalizeRoomCode(code))}/screen`;
}

export function getLiveHostUrl(code: string, hostToken?: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const base = `${origin}/live/${encodeURIComponent(normalizeRoomCode(code))}/host`;
  return hostToken ? `${base}?token=${encodeURIComponent(hostToken)}` : base;
}

export async function generateQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    margin: 2,
    width: 320,
    color: {
      dark: '#1e293b',
      light: '#ffffff',
    },
  });
}

async function liveRequest<T>(path: string, init?: RequestInit, token?: string): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init?.headers as Record<string, string> | undefined),
    };
    if (token) headers['X-Live-Token'] = token;
    res = await fetch(`${API_BASE}${path}`, { ...init, headers, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('timeout');
    }
    throw new Error('network');
  } finally {
    clearTimeout(timeoutId);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {}
  if (!res.ok) {
    const msg =
      body && typeof body === 'object' && 'error' in body
        ? String((body as { error: unknown }).error)
        : `HTTP ${res.status}`;
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return body as T;
}

export function formatLiveActionError(err: unknown, isSv: boolean): string {
  const msg = err instanceof Error ? err.message : '';
  switch (msg) {
    case 'timeout':
      return isSv
        ? 'Servern svarade inte i tid – försök igen.'
        : 'Request timed out – please try again.';
    case 'network':
      return isSv
        ? 'Anslutningsfel – kontrollera nätverket och försök igen.'
        : 'Connection error – check your network and try again.';
    case 'Round is starting':
      return isSv ? 'Frågan startar alldeles strax!' : 'Round is starting!';
    case 'Cannot pause during countdown':
      return isSv ? 'Vänta tills nedräkningen är klar.' : 'Wait for the countdown to finish.';
    case 'Cannot skip the only round':
      return isSv ? 'Det går inte att hoppa över den enda frågan.' : 'Cannot skip the only round.';
    case 'Game is paused':
      return isSv ? 'Spelet är pausat.' : 'Game is paused.';
    case 'Time is up':
      return isSv ? 'Tiden gick precis ut!' : 'Time is up!';
    case 'Round is not active':
      return isSv ? 'Frågan är redan avslutad.' : 'Round has already ended.';
    case 'Round already finished for your team':
      return isSv ? 'Ert lag är redan klara med frågan.' : 'Round already finished for your team.';
    case 'Music answers are currently locked':
      return isSv ? 'Svaren är redan låsta!' : 'Answers are already locked!';
    default:
      return msg || (isSv ? 'Åtgärden misslyckades.' : 'Action failed.');
  }
}

export function createLiveRoom(req: CreateLiveRoomRequest): Promise<CreateLiveRoomResponse> {
  return liveRequest<CreateLiveRoomResponse>('', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export function fetchLiveRoomInfo(code: string): Promise<LiveRoomPublicInfo> {
  return liveRequest<LiveRoomPublicInfo>(`/${encodeURIComponent(normalizeRoomCode(code))}`);
}

export function joinLiveRoom(code: string, name: string, color?: string): Promise<JoinLiveTeamResponse> {
  return liveRequest<JoinLiveTeamResponse>(`/${encodeURIComponent(normalizeRoomCode(code))}/join`, {
    method: 'POST',
    body: JSON.stringify({ name, color }),
  });
}

export function claimLiveTeam(code: string, teamId: string, pin: string): Promise<JoinLiveTeamResponse> {
  return liveRequest<JoinLiveTeamResponse>(`/${encodeURIComponent(normalizeRoomCode(code))}/claim`, {
    method: 'POST',
    body: JSON.stringify({ teamId, pin }),
  });
}

export function sendTeamClue(code: string, teamToken: string, clue: ClueType): Promise<LiveRoomSnapshot> {
  return liveRequest<LiveRoomSnapshot>(
    `/${encodeURIComponent(normalizeRoomCode(code))}/team/clue`,
    { method: 'POST', body: JSON.stringify({ clue }) },
    teamToken
  );
}

export function sendTeamGuess(code: string, teamToken: string, personId: string): Promise<LiveRoomSnapshot> {
  return liveRequest<LiveRoomSnapshot>(
    `/${encodeURIComponent(normalizeRoomCode(code))}/team/guess`,
    { method: 'POST', body: JSON.stringify({ personId }) },
    teamToken
  );
}

export function sendTeamSurrender(code: string, teamToken: string): Promise<LiveRoomSnapshot> {
  return liveRequest<LiveRoomSnapshot>(
    `/${encodeURIComponent(normalizeRoomCode(code))}/team/surrender`,
    { method: 'POST', body: JSON.stringify({}) },
    teamToken
  );
}

export function sendTeamMusicAnswer(
  code: string,
  teamToken: string,
  artist: string,
  title: string
): Promise<LiveRoomSnapshot> {
  return liveRequest<LiveRoomSnapshot>(
    `/${encodeURIComponent(normalizeRoomCode(code))}/team/music-answer`,
    { method: 'POST', body: JSON.stringify({ artist, title }) },
    teamToken
  );
}

export function sendTeamConfidenceAnswer(
  code: string,
  teamToken: string,
  value: number,
  marginPct: ConfidenceMarginPct
): Promise<LiveRoomSnapshot> {
  return liveRequest<LiveRoomSnapshot>(
    `/${encodeURIComponent(normalizeRoomCode(code))}/team/confidence-answer`,
    { method: 'POST', body: JSON.stringify({ value, marginPct }) },
    teamToken
  );
}

export function sendTeamPortraitAnswer(
  code: string,
  teamToken: string,
  guess: string,
  personId?: string
): Promise<LiveRoomSnapshot> {
  return liveRequest<LiveRoomSnapshot>(
    `/${encodeURIComponent(normalizeRoomCode(code))}/team/portrait-answer`,
    { method: 'POST', body: JSON.stringify({ guess, ...(personId ? { personId } : {}) }) },
    teamToken
  );
}

export function sendTeamMatchAnswer(
  code: string,
  teamToken: string,
  mapping: Record<string, string>
): Promise<LiveRoomSnapshot> {
  return liveRequest<LiveRoomSnapshot>(
    `/${encodeURIComponent(normalizeRoomCode(code))}/team/match-answer`,
    { method: 'POST', body: JSON.stringify({ mapping }) },
    teamToken
  );
}

export function sendTeamTrueFalseAnswer(
  code: string,
  teamToken: string,
  choice: boolean
): Promise<LiveRoomSnapshot> {
  return liveRequest<LiveRoomSnapshot>(
    `/${encodeURIComponent(normalizeRoomCode(code))}/team/true-false-answer`,
    { method: 'POST', body: JSON.stringify({ choice }) },
    teamToken
  );
}

export async function uploadQuizImage(file: File): Promise<{ url: string }> {
  const res = await fetch('/api/media', {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  });
  let payload: { url?: string; error?: string } | null = null;
  try {
    payload = (await res.json()) as { url?: string; error?: string };
  } catch {
    payload = null;
  }
  if (!res.ok || !payload?.url) {
    throw new Error(payload?.error || `Bilduppladdning misslyckades (HTTP ${res.status})`);
  }
  return { url: payload.url };
}

// ---------------------------------------------------------------------------
// Frågebatterier (Quiz Packs) API & localStorage
// ---------------------------------------------------------------------------

export interface SavedPackRef {
  id: string;
  name: string;
  editToken: string;
  savedAt: number;
}

async function packRequest<T>(path: string, init?: RequestInit, editToken?: string): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (editToken) headers['X-Pack-Token'] = editToken;
  const res = await fetch(`${PACKS_API_BASE}${path}`, { ...init, headers });
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) {
    throw new Error(body?.error || `HTTP ${res.status}`);
  }
  return body as T;
}

export function fetchQuizPacks(): Promise<{ builtin: QuizPackSummary[]; custom: QuizPackSummary[] }> {
  return packRequest<{ builtin: QuizPackSummary[]; custom: QuizPackSummary[] }>('');
}

export function fetchQuizPack(id: string): Promise<QuizPack> {
  return packRequest<QuizPack>(`/${encodeURIComponent(id)}`);
}

export function createCustomQuizPack(
  payload: ValidatedQuizPackPayload
): Promise<{ pack: QuizPack; editToken: string }> {
  return packRequest<{ pack: QuizPack; editToken: string }>('', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateCustomQuizPack(
  id: string,
  editToken: string,
  payload: ValidatedQuizPackPayload
): Promise<{ pack: QuizPack }> {
  return packRequest<{ pack: QuizPack }>(
    `/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    editToken
  );
}

export function loadMyPacks(): SavedPackRef[] {
  const list = readStorageJson<SavedPackRef[]>(MY_PACKS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function rememberMyPack(ref: Omit<SavedPackRef, 'savedAt'>): void {
  const prev = loadMyPacks().filter((p) => p.id !== ref.id);
  writeStorageJson(MY_PACKS_KEY, [{ ...ref, savedAt: Date.now() }, ...prev].slice(0, 30));
}

export async function fetchDefaultMusicTracks(): Promise<MusicTrack[]> {
  const res = await fetch('/music/tracks.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as unknown;
  if (!Array.isArray(data)) throw new Error('Invalid tracks.json');
  return data as MusicTrack[];
}

export function sendHostAction(
  code: string,
  hostToken: string,
  action: HostActionRequest
): Promise<LiveRoomSnapshot> {
  return liveRequest<LiveRoomSnapshot>(
    `/${encodeURIComponent(normalizeRoomCode(code))}/host/action`,
    { method: 'POST', body: JSON.stringify(action) },
    hostToken
  );
}

// ---------------------------------------------------------------------------
// Sessionshantering i localStorage
// ---------------------------------------------------------------------------

interface StoredHostEntry {
  hostToken: string;
  name: string;
  savedAt: number;
}

export interface StoredTeamSession {
  teamId: string;
  teamToken: string;
  pin: string;
  teamName: string;
  savedAt: number;
}

export interface RecentLiveRoom {
  code: string;
  name: string;
  role: 'host' | 'team';
  savedAt: number;
}

function pruneExpiredMap<T extends { savedAt: number }>(map: Record<string, T>): Record<string, T> {
  const cutoff = Date.now() - SESSION_TTL_MS;
  const next: Record<string, T> = {};
  for (const [k, v] of Object.entries(map)) {
    if (v && typeof v.savedAt === 'number' && v.savedAt >= cutoff) {
      next[k] = v;
    }
  }
  return next;
}

export function saveHostSession(code: string, hostToken: string, name: string): void {
  const norm = normalizeRoomCode(code);
  const current = pruneExpiredMap(readStorageJson<Record<string, StoredHostEntry>>(HOST_SESSIONS_KEY, {}));
  current[norm] = { hostToken, name, savedAt: Date.now() };
  writeStorageJson(HOST_SESSIONS_KEY, current);
  rememberRecentLiveRoom({ code: norm, name, role: 'host' });
}

export function loadHostToken(code: string): string | null {
  const norm = normalizeRoomCode(code);
  const current = pruneExpiredMap(readStorageJson<Record<string, StoredHostEntry>>(HOST_SESSIONS_KEY, {}));
  return current[norm]?.hostToken ?? null;
}

export function saveTeamSession(
  code: string,
  session: Omit<StoredTeamSession, 'savedAt'>,
  roomName?: string
): void {
  const norm = normalizeRoomCode(code);
  const full: StoredTeamSession = { ...session, savedAt: Date.now() };
  if (typeof window !== 'undefined' && isFreshTabMode()) {
    try {
      window.sessionStorage.setItem(`${TEAM_SESSIONS_KEY}_${norm}`, JSON.stringify(full));
    } catch {}
    return;
  }
  const current = pruneExpiredMap(readStorageJson<Record<string, StoredTeamSession>>(TEAM_SESSIONS_KEY, {}));
  current[norm] = full;
  writeStorageJson(TEAM_SESSIONS_KEY, current);
  rememberRecentLiveRoom({ code: norm, name: roomName ?? norm, role: 'team' });
}

export function loadTeamSession(code: string): StoredTeamSession | null {
  const norm = normalizeRoomCode(code);
  if (typeof window !== 'undefined' && isFreshTabMode()) {
    try {
      const raw = window.sessionStorage.getItem(`${TEAM_SESSIONS_KEY}_${norm}`);
      return raw ? (JSON.parse(raw) as StoredTeamSession) : null;
    } catch {
      return null;
    }
  }
  const current = pruneExpiredMap(readStorageJson<Record<string, StoredTeamSession>>(TEAM_SESSIONS_KEY, {}));
  return current[norm] ?? null;
}

export function clearTeamSession(code: string): void {
  const norm = normalizeRoomCode(code);
  if (typeof window !== 'undefined' && isFreshTabMode()) {
    try {
      window.sessionStorage.removeItem(`${TEAM_SESSIONS_KEY}_${norm}`);
    } catch {}
    return;
  }
  const current = readStorageJson<Record<string, StoredTeamSession>>(TEAM_SESSIONS_KEY, {});
  delete current[norm];
  writeStorageJson(TEAM_SESSIONS_KEY, current);
}

export function rememberRecentLiveRoom(entry: Omit<RecentLiveRoom, 'savedAt'>): void {
  const cutoff = Date.now() - SESSION_TTL_MS;
  const list = readStorageJson<RecentLiveRoom[]>(RECENT_ROOMS_KEY, []).filter(
    (r) => r && r.savedAt >= cutoff && !(r.code === entry.code && r.role === entry.role)
  );
  const next: RecentLiveRoom[] = [{ ...entry, savedAt: Date.now() }, ...list].slice(0, 10);
  writeStorageJson(RECENT_ROOMS_KEY, next);
}

export function loadRecentLiveRooms(): RecentLiveRoom[] {
  const cutoff = Date.now() - SESSION_TTL_MS;
  return readStorageJson<RecentLiveRoom[]>(RECENT_ROOMS_KEY, []).filter(
    (r) => r && typeof r.savedAt === 'number' && r.savedAt >= cutoff && isValidRoomCode(r.code)
  );
}
