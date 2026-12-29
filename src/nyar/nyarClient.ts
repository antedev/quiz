/**
 * Klientbibliotek för Nyårsquiz (/nyar):
 * - Routing (/nyar, /nyar/tv, /nyar/admin)
 * - REST-anrop mot /api/nyar/*
 * - Realtidssynk via EventSource (SSE) med auto-reconnect
 * - QR-kodgenerering och lokal sessionssparning
 */

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type {
  JoinNewYearTeamRequest,
  JoinNewYearTeamResponse,
  NewYearAdminAction,
  NewYearRole,
  NewYearSnapshot,
  SubmitConfidenceAnswerRequest,
  SubmitMatchAnswerRequest,
  SubmitPortraitAnswerRequest,
} from '../../shared/newYearQuiz.ts';
import { readStorageJson, writeStorageJson } from '../engine/safeStorage.ts';

export type NewYearRoute =
  | { view: 'team' }
  | { view: 'tv' }
  | { view: 'admin' };

export interface StoredNyarTeamSession {
  teamId: string;
  teamName: string;
  teamToken: string;
  color: string;
}

const TEAM_SESSION_KEY = 'nyar_quiz_team_session_v1';
const ADMIN_PIN_KEY = 'nyar_quiz_admin_pin_v1';

export function parseNewYearRoute(pathname: string): NewYearRoute | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/nyar') return { view: 'team' };
  if (clean === '/nyar/tv' || clean === '/nyar/screen') return { view: 'tv' };
  if (clean === '/nyar/admin' || clean === '/nyar/host') return { view: 'admin' };
  return null;
}

export function getNyarUrl(view: 'team' | 'tv' | 'admin'): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (view === 'tv') return `${origin}/nyar/tv`;
  if (view === 'admin') return `${origin}/nyar/admin`;
  return `${origin}/nyar`;
}

function isFreshTabMode(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('fresh') === '1';
}

export function loadTeamSession(): StoredNyarTeamSession | null {
  if (typeof window !== 'undefined') {
    try {
      const fromSession = window.sessionStorage.getItem(TEAM_SESSION_KEY);
      if (fromSession) return JSON.parse(fromSession) as StoredNyarTeamSession;
    } catch {
      // ignore
    }
    if (isFreshTabMode()) return null;
  }
  return readStorageJson<StoredNyarTeamSession | null>(TEAM_SESSION_KEY, null);
}

export function saveTeamSession(session: StoredNyarTeamSession | null): void {
  if (typeof window !== 'undefined') {
    try {
      if (session) {
        window.sessionStorage.setItem(TEAM_SESSION_KEY, JSON.stringify(session));
      } else {
        window.sessionStorage.removeItem(TEAM_SESSION_KEY);
      }
    } catch {
      // ignore
    }
    if (isFreshTabMode()) return;
  }
  writeStorageJson(TEAM_SESSION_KEY, session);
}

export function loadAdminPin(): string {
  return readStorageJson<string>(ADMIN_PIN_KEY, '');
}

export function saveAdminPin(pin: string): void {
  writeStorageJson(ADMIN_PIN_KEY, pin);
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

export async function fetchNyarSnapshot(
  role: NewYearRole = 'screen',
  options?: { teamId?: string; adminPin?: string }
): Promise<NewYearSnapshot> {
  const params = new URLSearchParams({ role });
  if (options?.teamId) params.set('teamId', options.teamId);
  const headers: Record<string, string> = {};
  if (options?.adminPin) headers['X-Admin-Pin'] = options.adminPin;
  return apiJson<NewYearSnapshot>(`/api/nyar/state?${params.toString()}`, { headers });
}

export async function joinNyarTeam(req: JoinNewYearTeamRequest): Promise<JoinNewYearTeamResponse> {
  return apiJson<JoinNewYearTeamResponse>('/api/nyar/teams/join', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export async function submitConfidenceAnswer(
  teamToken: string,
  req: SubmitConfidenceAnswerRequest
): Promise<NewYearSnapshot> {
  return apiJson<NewYearSnapshot>('/api/nyar/teams/confidence-answer', {
    method: 'POST',
    headers: { 'X-Team-Token': teamToken },
    body: JSON.stringify(req),
  });
}

export async function submitPortraitAnswer(
  teamToken: string,
  req: SubmitPortraitAnswerRequest
): Promise<NewYearSnapshot> {
  return apiJson<NewYearSnapshot>('/api/nyar/teams/portrait-answer', {
    method: 'POST',
    headers: { 'X-Team-Token': teamToken },
    body: JSON.stringify(req),
  });
}

export async function submitMatchAnswer(
  teamToken: string,
  req: SubmitMatchAnswerRequest
): Promise<NewYearSnapshot> {
  return apiJson<NewYearSnapshot>('/api/nyar/teams/match-answer', {
    method: 'POST',
    headers: { 'X-Team-Token': teamToken },
    body: JSON.stringify(req),
  });
}

export async function verifyNyarAdminPin(pin: string): Promise<{ ok: true; snapshot: NewYearSnapshot }> {
  return apiJson<{ ok: true; snapshot: NewYearSnapshot }>('/api/nyar/admin/verify', {
    method: 'POST',
    headers: { 'X-Admin-Pin': pin },
    body: '{}',
  });
}

export async function sendNyarAdminAction(
  pin: string,
  action: NewYearAdminAction
): Promise<NewYearSnapshot> {
  return apiJson<NewYearSnapshot>('/api/nyar/admin/action', {
    method: 'POST',
    headers: { 'X-Admin-Pin': pin },
    body: JSON.stringify(action),
  });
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
  adminPin?: string;
  enabled?: boolean;
}

export interface UseNewYearSessionResult {
  snapshot: NewYearSnapshot | null;
  connected: boolean;
  error: string | null;
}

export function useNewYearSession(
  role: NewYearRole,
  options: UseNewYearSessionOptions = {}
): UseNewYearSessionResult {
  const { teamId, adminPin, enabled = true } = options;
  const [snapshot, setSnapshot] = useState<NewYearSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const params = new URLSearchParams({ role });
    if (teamId) params.set('teamId', teamId);
    if (role === 'admin' && adminPin) params.set('pin', adminPin);
    const streamUrl = `/api/nyar/stream?${params.toString()}`;

    fetchNyarSnapshot(role, { teamId, adminPin })
      .then((snap) => {
        if (active) setSnapshot((prev) => (prev && prev.version >= snap.version ? prev : snap));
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

    const handleUnload = () => {
      es.close();
    };
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);

    return () => {
      active = false;
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
      es.close();
    };
  }, [role, teamId, adminPin, enabled]);

  return { snapshot, connected, error };
}
