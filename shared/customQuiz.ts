/**
 * Egna quiz ("Skapa ditt eget quiz") – gemensamma typer, gränser och validering.
 *
 * Delas mellan klienten (src/) och API-servern (server/), så filen får inte ha några beroenden
 * utöver andra filer i shared/.
 */

export const MIN_QUIZ_PERSONS = 1;
export const MAX_QUIZ_PERSONS = 15;
export const MAX_QUIZ_NAME_LENGTH = 60;
export const MAX_PLAYER_NAME_LENGTH = 30;
export const LEADERBOARD_LIMIT = 50;

/** Baspoäng per svårighetsgrad – måste hållas i synk med getBasePoints() i GeoGuesserView. */
export const TIER_BASE_POINTS: Record<string, number> = {
  standard: 1000,
  hard: 1200,
  very_hard: 1500,
};
export const MAX_BASE_POINTS = 1500;
export const MIN_SOLVED_ROUND_SCORE = 100;
/** Alla ledtrådskostnader (75/150/200/300/350) och felgissningsavdraget (100) är jämnt delbara med 25. */
export const SCORE_STEP = 25;

export interface CustomQuiz {
  id: string;
  name: string;
  personIds: string[];
  createdAt: string;
}

export interface CustomQuizRoundResult {
  personId: string;
  score: number;
  isSolved: boolean;
}

export interface LeaderboardEntry {
  id: string;
  playerName: string;
  totalScore: number;
  solvedCount: number;
  createdAt: string;
}

export interface CreateQuizRequest {
  name?: string;
  personIds: string[];
}

export interface SubmitScoreRequest {
  playerName?: string;
  rounds: CustomQuizRoundResult[];
}

export interface SubmitScoreResponse {
  entry: LeaderboardEntry;
  rank: number;
  totalEntries: number;
}

const PERSON_ID_RE = /^Q\d{1,12}$/;
const QUIZ_ID_RE = /^[A-Za-z0-9]{6,16}$/;

export function isValidQuizId(id: unknown): id is string {
  return typeof id === 'string' && QUIZ_ID_RE.test(id);
}

/** Tar bort styrtecken, slår ihop blanksteg och kapar längden. */
export function sanitizeDisplayName(raw: unknown, maxLength: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
    .trim();
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** Validerar och normaliserar en lista med person-ID:n (Wikidata Q-ID:n) för ett nytt quiz. */
export function validatePersonIds(raw: unknown, knownIds?: Set<string>): ValidationResult<string[]> {
  if (!Array.isArray(raw)) return { ok: false, error: 'personIds must be an array' };
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const id of raw) {
    if (typeof id !== 'string' || !PERSON_ID_RE.test(id)) return { ok: false, error: `Invalid person id: ${String(id)}` };
    if (knownIds && !knownIds.has(id)) return { ok: false, error: `Unknown person id: ${id}` };
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  if (ids.length < MIN_QUIZ_PERSONS) return { ok: false, error: `A quiz needs at least ${MIN_QUIZ_PERSONS} person` };
  if (ids.length > MAX_QUIZ_PERSONS) return { ok: false, error: `A quiz can have at most ${MAX_QUIZ_PERSONS} persons` };
  return { ok: true, value: ids };
}

/**
 * Validerar ett inskickat resultat mot quizets personer. Ronderna måste komma i quizets ordning,
 * och varje rondpoäng måste vara möjlig att uppnå enligt spelets poängregler.
 */
export function validateRoundResults(
  raw: unknown,
  quizPersonIds: string[],
  tierOf?: (personId: string) => string | undefined
): ValidationResult<{ rounds: CustomQuizRoundResult[]; totalScore: number; solvedCount: number }> {
  if (!Array.isArray(raw)) return { ok: false, error: 'rounds must be an array' };
  if (raw.length !== quizPersonIds.length) return { ok: false, error: 'Wrong number of rounds' };

  const rounds: CustomQuizRoundResult[] = [];
  for (let i = 0; i < raw.length; i++) {
    const expectedPersonId = quizPersonIds[i];
    const r = raw[i] as Partial<CustomQuizRoundResult> | null;
    if (!r || typeof r !== 'object' || !expectedPersonId) return { ok: false, error: `Round ${i + 1} is invalid` };
    if (r.personId !== expectedPersonId) return { ok: false, error: `Round ${i + 1} has the wrong person` };
    if (typeof r.isSolved !== 'boolean') return { ok: false, error: `Round ${i + 1} is missing isSolved` };
    if (typeof r.score !== 'number' || !Number.isInteger(r.score)) return { ok: false, error: `Round ${i + 1} has an invalid score` };

    const tier = tierOf?.(expectedPersonId);
    const maxScore = (tier && TIER_BASE_POINTS[tier]) || MAX_BASE_POINTS;
    if (r.isSolved) {
      if (r.score < MIN_SOLVED_ROUND_SCORE || r.score > maxScore || r.score % SCORE_STEP !== 0) {
        return { ok: false, error: `Round ${i + 1} has an impossible score` };
      }
    } else if (r.score !== 0) {
      return { ok: false, error: `Round ${i + 1} was not solved but has points` };
    }
    rounds.push({ personId: expectedPersonId, score: r.score, isSolved: r.isSolved });
  }

  return {
    ok: true,
    value: {
      rounds,
      totalScore: rounds.reduce((sum, r) => sum + r.score, 0),
      solvedCount: rounds.filter((r) => r.isSolved).length,
    },
  };
}
