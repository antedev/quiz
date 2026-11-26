/**
 * Klient för egna quiz: API-anrop, delningslänkar och lokalt minne av skapade quiz/egna resultat.
 */

import type {
  CustomQuiz,
  CustomQuizRoundResult,
  LeaderboardEntry,
  SubmitScoreResponse,
} from '../../shared/customQuiz.ts';
import { isValidQuizId } from '../../shared/customQuiz.ts';

export type { CustomQuiz, CustomQuizRoundResult, LeaderboardEntry, SubmitScoreResponse };
export {
  MAX_QUIZ_PERSONS,
  MAX_QUIZ_NAME_LENGTH,
  MAX_PLAYER_NAME_LENGTH,
} from '../../shared/customQuiz.ts';
export { generateRandomPlayerName, generateRandomQuizName } from '../../shared/randomName.ts';

const API_BASE = '/api';
const MY_QUIZZES_KEY = 'livslinjen_my_quizzes_v1';
const MY_ENTRIES_KEY = 'livslinjen_my_leaderboard_entries_v1';
const PLAYER_NAME_KEY = 'livslinjen_leaderboard_name_v1';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new Error('network');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {}
  if (!res.ok) {
    const msg = body && typeof body === 'object' && 'error' in body ? String((body as { error: unknown }).error) : `HTTP ${res.status}`;
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return body as T;
}

export function createCustomQuiz(name: string, personIds: string[]): Promise<CustomQuiz> {
  return request<CustomQuiz>('/quizzes', { method: 'POST', body: JSON.stringify({ name, personIds }) });
}

export function fetchCustomQuiz(id: string): Promise<CustomQuiz> {
  return request<CustomQuiz>(`/quizzes/${encodeURIComponent(id)}`);
}

export function fetchLeaderboard(id: string): Promise<{ entries: LeaderboardEntry[]; totalEntries: number }> {
  return request(`/quizzes/${encodeURIComponent(id)}/scores`);
}

export function submitQuizScore(
  id: string,
  playerName: string,
  rounds: CustomQuizRoundResult[]
): Promise<SubmitScoreResponse> {
  return request<SubmitScoreResponse>(`/quizzes/${encodeURIComponent(id)}/scores`, {
    method: 'POST',
    body: JSON.stringify({ playerName, rounds }),
  });
}

// ---------------------------------------------------------------------------
// Delningslänkar: /q/<id>
// ---------------------------------------------------------------------------

export function getQuizShareUrl(id: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/q/${id}`;
}

/** Läser ut quiz-ID ur en sökväg som "/q/abc123" (eller null). */
export function parseQuizIdFromPath(pathname: string): string | null {
  const m = /^\/q\/([^/?#]+)\/?$/.exec(pathname);
  if (!m) return null;
  const id = decodeURIComponent(m[1]!);
  return isValidQuizId(id) ? id : null;
}

// ---------------------------------------------------------------------------
// Lokalt minne (localStorage)
// ---------------------------------------------------------------------------

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export interface SavedQuizRef {
  id: string;
  name: string;
  personCount: number;
  createdAt: string;
}

/** Quiz som skapats på den här enheten, så att man hittar tillbaka till länkarna. */
export function loadMyQuizzes(): SavedQuizRef[] {
  const list = readJson<SavedQuizRef[]>(MY_QUIZZES_KEY, []);
  return Array.isArray(list) ? list.filter((q) => q && isValidQuizId(q.id)) : [];
}

export function rememberMyQuiz(quiz: CustomQuiz): SavedQuizRef[] {
  const ref: SavedQuizRef = { id: quiz.id, name: quiz.name, personCount: quiz.personIds.length, createdAt: quiz.createdAt };
  const next = [ref, ...loadMyQuizzes().filter((q) => q.id !== quiz.id)].slice(0, 50);
  writeJson(MY_QUIZZES_KEY, next);
  return next;
}

export function forgetMyQuiz(id: string): SavedQuizRef[] {
  const next = loadMyQuizzes().filter((q) => q.id !== id);
  writeJson(MY_QUIZZES_KEY, next);
  return next;
}

/** ID:n på topplisteposter som skickats från den här enheten (för att markera "du" i listan). */
export function loadMyEntryIds(): Set<string> {
  const list = readJson<string[]>(MY_ENTRIES_KEY, []);
  return new Set(Array.isArray(list) ? list : []);
}

export function rememberMyEntryId(entryId: string): void {
  const list = Array.from(loadMyEntryIds());
  writeJson(MY_ENTRIES_KEY, [entryId, ...list.filter((id) => id !== entryId)].slice(0, 200));
}

/** Senast valda (egna, ej slumpade) topplistenamn. */
export function loadPreferredPlayerName(): string {
  const v = readJson<string>(PLAYER_NAME_KEY, '');
  return typeof v === 'string' ? v : '';
}

export function savePreferredPlayerName(name: string): void {
  writeJson(PLAYER_NAME_KEY, name);
}
