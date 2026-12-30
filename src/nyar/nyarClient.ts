/**
 * Klientbibliotek för Nyårsquiz (/nyar):
 * - Multi-game routing (/nyar, /nyar/:code, /nyar/:code/tv, /nyar/:code/admin)
 * - REST-anrop mot /api/nyar/games/:code/*
 * - Realtidssynk via EventSource (SSE) per rumskod med auto-reconnect
 * - QR-kodgenerering och lokal sessionssparning nycklad per rumskod
 */

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  normalizeNewYearGameCode,
  type CreateNewYearGameRequest,
  type CreateNewYearGameResponse,
  type JoinNewYearTeamRequest,
  type JoinNewYearTeamResponse,
  type NewYearAdminAction,
  type NewYearGamePublicInfo,
  type NewYearRole,
  type NewYearSnapshot,
  type SubmitConfidenceAnswerRequest,
  type SubmitMatchAnswerRequest,
  type SubmitPortraitAnswerRequest,
} from '../../shared/newYearQuiz.ts';
import { readStorageJson, writeStorageJson } from '../engine/safeStorage.ts';

export type NewYearRoute =
  | { view: 'hub' }
  | { view: 'team'; code: string }
  | { view: 'tv'; code: string }
  | { view: 'admin'; code: string };

export interface StoredNyarTeamSession {
  teamId: string;
  teamName: string;
  teamToken: string;
  color: string;
}

export interface StoredNyarAdminAuth {
  pin?: string;
  hostToken?: string;
}

export interface RecentNyarGame {
  code: string;
  title: string;
  role: 'admin' | 'team' | 'tv';
  updatedAt: number;
}

const TEAM_SESSION_PREFIX = 'nyar_quiz_team_session_v2_';
const ADMIN_AUTH_PREFIX = 'nyar_quiz_admin_auth_v2_';
const RECENT_GAMES_KEY = 'nyar_quiz_recent_games_v1';

export function parseNewYearRoute(pathname: string): NewYearRoute | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/nyar') return { view: 'hub' };

  const parts = clean.split('/').filter(Boolean);
  if (parts[0] !== 'nyar') return null;

  // Äldre bokmärken utan rumskod (/nyar/tv, /nyar/admin) landar i hubben
  if (parts.length === 2 && (parts[1] === 'tv' || parts[1] === 'screen' || parts[1] === 'admin' || parts[1] === 'host')) {
    return { view: 'hub' };
  }

  const code = normalizeNewYearGameCode(parts[1]);
  if (!code) return { view: 'hub' };

  if (parts.length === 2) return { view: 'team', code };
  if (parts.length === 3 && (parts[2] === 'tv' || parts[2] === 'screen')) {
    return { view: 'tv', code };
  }
  if (parts.length === 3 && (parts[2] === 'admin' || parts[2] === 'host')) {
    return { view: 'admin', code };
  }
  return { view: 'hub' };
}

export function getNyarUrl(view: 'hub' | 'team' | 'tv' | 'admin', code?: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (view === 'hub' || !code) return `${origin}/nyar`;
  const norm = code.toUpperCase();
  if (view === 'tv') return `${origin}/nyar/${norm}/tv`;
  if (view === 'admin') return `${origin}/nyar/${norm}/admin`;
  return `${origin}/nyar/${norm}`;
}

function isFreshTabMode(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('fresh') === '1';
}

export function loadTeamSession(code: string): StoredNyarTeamSession | null {
  const key = `${TEAM_SESSION_PREFIX}${code.toUpperCase()}`;
  if (typeof window !== 'undefined') {
    try {
      const fromSession = window.sessionStorage.getItem(key);
      if (fromSession) return JSON.parse(fromSession) as StoredNyarTeamSession;
    } catch {
      // ignore
    }
    if (isFreshTabMode()) return null;
  }
  return readStorageJson<StoredNyarTeamSession | null>(key, null);
}

export function saveTeamSession(code: string, session: StoredNyarTeamSession | null): void {
  const key = `${TEAM_SESSION_PREFIX}${code.toUpperCase()}`;
  if (typeof window !== 'undefined') {
    try {
      if (session) {
        window.sessionStorage.setItem(key, JSON.stringify(session));
      } else {
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
    if (isFreshTabMode()) return;
  }
  writeStorageJson(key, session);
}

export function loadAdminAuth(code: string): StoredNyarAdminAuth | null {
  return readStorageJson<StoredNyarAdminAuth | null>(
    `${ADMIN_AUTH_PREFIX}${code.toUpperCase()}`,
    null
  );
}

export function saveAdminAuth(code: string, auth: StoredNyarAdminAuth | null): void {
  writeStorageJson(`${ADMIN_AUTH_PREFIX}${code.toUpperCase()}`, auth);
}

export function loadRecentGames(): RecentNyarGame[] {
  const list = readStorageJson<RecentNyarGame[]>(RECENT_GAMES_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function rememberRecentGame(entry: Omit<RecentNyarGame, 'updatedAt'>): void {
  const code = entry.code.toUpperCase();
  const prev = loadRecentGames().filter((g) => g.code !== code);
  const next: RecentNyarGame[] = [
    { ...entry, code, updatedAt: Date.now() },
    ...prev,
  ].slice(0, 8);
  writeStorageJson(RECENT_GAMES_KEY, next);
}

export function removeRecentGame(code: string): void {
  const norm = code.toUpperCase();
  const next = loadRecentGames().filter((g) => g.code !== norm);
  writeStorageJson(RECENT_GAMES_KEY, next);
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function adminAuthHeaders(auth?: StoredNyarAdminAuth | null): Record<string, string> {
  const headers: Record<string, string> = {};
  if (auth?.hostToken) headers['X-Host-Token'] = auth.hostToken;
  if (auth?.pin) headers['X-Admin-Pin'] = auth.pin;
  return headers;
}

export async function createNyarGame(
  req: CreateNewYearGameRequest = {}
): Promise<CreateNewYearGameResponse> {
  return apiJson<CreateNewYearGameResponse>('/api/nyar/games', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export async function fetchNyarGameInfo(code: string): Promise<NewYearGamePublicInfo> {
  return apiJson<NewYearGamePublicInfo>(`/api/nyar/games/${encodeURIComponent(code.toUpperCase())}`);
}

export async function fetchNyarSnapshot(
  code: string,
  role: NewYearRole = 'screen',
  options?: { teamId?: string; adminAuth?: StoredNyarAdminAuth | null }
): Promise<NewYearSnapshot> {
  const params = new URLSearchParams({ role });
  if (options?.teamId) params.set('teamId', options.teamId);
  return apiJson<NewYearSnapshot>(
    `/api/nyar/games/${encodeURIComponent(code.toUpperCase())}/state?${params.toString()}`,
    { headers: adminAuthHeaders(options?.adminAuth) }
  );
}

export async function joinNyarTeam(
  code: string,
  req: JoinNewYearTeamRequest
): Promise<JoinNewYearTeamResponse> {
  return apiJson<JoinNewYearTeamResponse>(
    `/api/nyar/games/${encodeURIComponent(code.toUpperCase())}/teams/join`,
    {
      method: 'POST',
      body: JSON.stringify(req),
    }
  );
}

export async function submitConfidenceAnswer(
  code: string,
  teamToken: string,
  req: SubmitConfidenceAnswerRequest
): Promise<NewYearSnapshot> {
  return apiJson<NewYearSnapshot>(
    `/api/nyar/games/${encodeURIComponent(code.toUpperCase())}/teams/confidence-answer`,
    {
      method: 'POST',
      headers: { 'X-Team-Token': teamToken },
      body: JSON.stringify(req),
    }
  );
}

export async function submitPortraitAnswer(
  code: string,
  teamToken: string,
  req: SubmitPortraitAnswerRequest
): Promise<NewYearSnapshot> {
  return apiJson<NewYearSnapshot>(
    `/api/nyar/games/${encodeURIComponent(code.toUpperCase())}/teams/portrait-answer`,
    {
      method: 'POST',
      headers: { 'X-Team-Token': teamToken },
      body: JSON.stringify(req),
    }
  );
}

export async function submitMatchAnswer(
  code: string,
  teamToken: string,
  req: SubmitMatchAnswerRequest
): Promise<NewYearSnapshot> {
  return apiJson<NewYearSnapshot>(
    `/api/nyar/games/${encodeURIComponent(code.toUpperCase())}/teams/match-answer`,
    {
      method: 'POST',
      headers: { 'X-Team-Token': teamToken },
      body: JSON.stringify(req),
    }
  );
}

export async function verifyNyarAdminAuth(
  code: string,
  auth: StoredNyarAdminAuth
): Promise<{ ok: true; snapshot: NewYearSnapshot }> {
  return apiJson<{ ok: true; snapshot: NewYearSnapshot }>(
    `/api/nyar/games/${encodeURIComponent(code.toUpperCase())}/admin/verify`,
    {
      method: 'POST',
      headers: adminAuthHeaders(auth),
      body: '{}',
    }
  );
}

export async function sendNyarAdminAction(
  code: string,
  auth: StoredNyarAdminAuth,
  action: NewYearAdminAction
): Promise<NewYearSnapshot> {
  return apiJson<NewYearSnapshot>(
    `/api/nyar/games/${encodeURIComponent(code.toUpperCase())}/admin/action`,
    {
      method: 'POST',
      headers: adminAuthHeaders(auth),
      body: JSON.stringify(action),
    }
  );
}

export async function generateJoinQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 240,
    margin: 2,
    color: {
      dark: '#0b1021',
      light: '#fffaf0',
    },
  });
}

export interface UseNewYearSessionOptions {
  teamId?: string;
  adminAuth?: StoredNyarAdminAuth | null;
  enabled?: boolean;
}

export interface UseNewYearSessionResult {
  snapshot: NewYearSnapshot | null;
  connected: boolean;
  error: string | null;
}

export function useNewYearSession(
  code: string,
  role: NewYearRole,
  options: UseNewYearSessionOptions = {}
): UseNewYearSessionResult {
  const { teamId, adminAuth, enabled = true } = options;
  const authPin = adminAuth?.pin ?? '';
  const authToken = adminAuth?.hostToken ?? '';
  const [snapshot, setSnapshot] = useState<NewYearSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !code) return;
    let active = true;
    const normCode = code.toUpperCase();
    const params = new URLSearchParams({ role });
    if (teamId) params.set('teamId', teamId);
    if (role === 'admin' && authToken) params.set('token', authToken);
    if (role === 'admin' && authPin) params.set('pin', authPin);
    const streamUrl = `/api/nyar/games/${encodeURIComponent(normCode)}/stream?${params.toString()}`;

    const authObj: StoredNyarAdminAuth | undefined =
      authToken || authPin ? { ...(authToken ? { hostToken: authToken } : {}), ...(authPin ? { pin: authPin } : {}) } : undefined;

    fetchNyarSnapshot(normCode, role, { teamId, adminAuth: authObj })
      .then((snap) => {
        if (active) {
          setSnapshot((prev) =>
            prev && prev.code === snap.code && prev.version >= snap.version ? prev : snap
          );
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Kunde inte nå servern');
      });

    const es = new EventSource(streamUrl);

    es.onopen = () => {
      if (!active) return;
      setConnected(true);
      setError(null);
    };

    es.addEventListener('state', (ev) => {
      if (!active) return;
      try {
        const next = JSON.parse((ev as MessageEvent<string>).data) as NewYearSnapshot;
        setSnapshot(next);
        setConnected(true);
        setError(null);
      } catch {
        // ignorera trasig payload
      }
    });

    es.onerror = () => {
      if (!active) return;
      setConnected(false);
    };

    const closeStream = () => {
      try {
        es.close();
      } catch {
        // ignore
      }
    };
    window.addEventListener('beforeunload', closeStream);
    window.addEventListener('pagehide', closeStream);

    return () => {
      active = false;
      window.removeEventListener('beforeunload', closeStream);
      window.removeEventListener('pagehide', closeStream);
      closeStream();
    };
  }, [code, role, teamId, authPin, authToken, enabled]);

  return { snapshot, connected, error };
}
