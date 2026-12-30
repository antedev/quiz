/**
 * Litet API för egna quiz och quiz-specifika topplistor.
 *
 *   POST /api/quizzes                 { name?, personIds[] }        -> CustomQuiz
 *   GET  /api/quizzes/:id                                           -> CustomQuiz
 *   GET  /api/quizzes/:id/scores                                    -> { entries, totalEntries }
 *   POST /api/quizzes/:id/scores      { playerName?, rounds[] }     -> SubmitScoreResponse
 *   GET  /api/health                                                -> { ok: true }
 *
 * Körs med Node 22+ utan beroenden:  node --experimental-strip-types server/index.ts
 * Miljövariabler: PORT (8787), DB_PATH (./server-data/quiz.sqlite), PEOPLE_JSON (./public/data/people.json)
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QuizStore } from './db.ts';
import { LiveHttpError, LiveRoomManager } from './liveRooms.ts';
import { NewYearHttpError, NewYearQuizManager } from './newYearQuiz.ts';
import {
  LEADERBOARD_LIMIT,
  MAX_PLAYER_NAME_LENGTH,
  MAX_QUIZ_NAME_LENGTH,
  isValidQuizId,
  sanitizeDisplayName,
  validatePersonIds,
  validateRoundResults,
} from '../shared/customQuiz.ts';
import type { CreateLiveRoomRequest, HostActionRequest, LiveRole } from '../shared/liveRoom.ts';
import {
  isValidNewYearRole,
  type CreateNewYearGameRequest,
  type JoinNewYearTeamRequest,
  type NewYearAdminAction,
  type SubmitConfidenceAnswerRequest,
  type SubmitMatchAnswerRequest,
  type SubmitPortraitAnswerRequest,
} from '../shared/newYearQuiz.ts';
import { generateRandomPlayerName, generateRandomQuizName } from '../shared/randomName.ts';

const MAX_BODY_BYTES = 16 * 1024;

export interface ApiOptions {
  /** Person-ID -> svårighetsgrad. Om satt valideras att personerna finns och att poängen är rimliga. */
  personTiers?: Map<string, string>;
  /** Max antal skrivningar (skapa quiz/rum + skicka resultat) per IP och timme. 0 = obegränsat. */
  writesPerHour?: number;
  /** Test-hook för deterministisk tid i LiveRoomManager. */
  now?: () => number;
  /** Test-hook för snabbare auto-avslut i LiveRoomManager. */
  autoEndDelayMs?: number;
  /** Test-hook för förnedräkning före Geo-fråga i LiveRoomManager. */
  geoReadyCountdownMs?: number;
  /** Test-hook för musiknedräkningens grace-period i LiveRoomManager. */
  musicCountdownGraceMs?: number;
  /** Sökväg för Nyårsquiz state-fil (null = rent minnesläge i tester). */
  nyarStatePath?: string | null;
  /** Admin-PIN för Nyårsquiz (/nyar/admin). */
  nyarAdminPin?: string;
}

export type ApiHandler = ((req: IncomingMessage, res: ServerResponse) => void) & {
  dispose: () => void;
  liveManager: LiveRoomManager;
  nyarManager: NewYearQuizManager;
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request body too large');
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

function clientIp(req: IncomingMessage): string {
  const cf = req.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && cf) return cf;
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0]!.trim();
  return req.socket.remoteAddress ?? 'unknown';
}

/** Enkel minnesbaserad hastighetsbegränsning (glidande fönster på en timme) med FIFO-rensning. */
function createRateLimiter(limitPerHour: number, maxEntries = 10_000) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    if (limitPerHour <= 0) return true;
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= limitPerHour) {
      hits.delete(key);
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.delete(key);
    hits.set(key, recent);
    while (hits.size > maxEntries) {
      const oldest = hits.keys().next().value;
      if (oldest === undefined) break;
      hits.delete(oldest);
    }
    return true;
  };
}

function extractLiveToken(req: IncomingMessage, url: URL): string | undefined {
  const headerToken = req.headers['x-live-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  const auth = req.headers['authorization'];
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  const queryToken = url.searchParams.get('token');
  return queryToken && queryToken.trim() ? queryToken.trim() : undefined;
}

export function createApiHandler(store: QuizStore, options: ApiOptions = {}): ApiHandler {
  const { personTiers } = options;
  const knownIds = personTiers ? new Set(personTiers.keys()) : undefined;
  const allowWrite = createRateLimiter(options.writesPerHour ?? 60);
  const liveManager = new LiveRoomManager(store, {
    personTiers,
    now: options.now,
    autoEndDelayMs: options.autoEndDelayMs,
    geoReadyCountdownMs: options.geoReadyCountdownMs,
    musicCountdownGraceMs: options.musicCountdownGraceMs,
  });
  const nyarManager = new NewYearQuizManager({
    statePath: options.nyarStatePath,
    adminPin: options.nyarAdminPin,
    now: options.now,
  });

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean); // ['api', ...]
    const method = req.method ?? 'GET';

    if (parts[0] !== 'api') throw new HttpError(404, 'Not found');

    if (parts[1] === 'health' && parts.length === 2) {
      return sendJson(res, 200, { ok: true });
    }

    // Nyårsquiz endpoints: /api/nyar/games...
    if (parts[1] === 'nyar' && parts[2] === 'games') {
      // POST /api/nyar/games -> skapa nytt spel med unik 4-teckens rumskod
      if (parts.length === 3) {
        if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
        if (!allowWrite(clientIp(req))) throw new HttpError(429, 'Too many requests, try again later');
        const body = (await readJsonBody(req)) as CreateNewYearGameRequest;
        return sendJson(res, 201, nyarManager.createGame(body));
      }

      const code = parts[3]!;
      // GET /api/nyar/games/:code -> publik info om spelet
      if (parts.length === 4) {
        if (method !== 'GET') throw new HttpError(405, 'Method not allowed');
        const info = nyarManager.getPublicInfo(code);
        if (!info) throw new HttpError(404, `Spelet ${code.toUpperCase()} hittades inte`);
        return sendJson(res, 200, info);
      }

      const sub = parts[4];
      const extractAdminAuth = () => ({
        pin:
          (typeof req.headers['x-admin-pin'] === 'string' ? req.headers['x-admin-pin'] : undefined) ??
          url.searchParams.get('pin') ??
          undefined,
        hostToken:
          (typeof req.headers['x-host-token'] === 'string' ? req.headers['x-host-token'] : undefined) ??
          url.searchParams.get('token') ??
          undefined,
      });

      // GET /api/nyar/games/:code/state?role=screen|team|admin&teamId=...
      if (parts.length === 5 && sub === 'state') {
        if (method !== 'GET') throw new HttpError(405, 'Method not allowed');
        const rawRole = url.searchParams.get('role') ?? 'screen';
        if (!isValidNewYearRole(rawRole)) throw new HttpError(400, 'Invalid role');
        if (rawRole === 'admin') {
          nyarManager.verifyAdminAuth(code, extractAdminAuth());
        }
        const teamId = url.searchParams.get('teamId') ?? undefined;
        return sendJson(res, 200, nyarManager.getSnapshot(code, rawRole, teamId));
      }

      // GET /api/nyar/games/:code/stream?role=screen|team|admin&teamId=...&pin=...&token=...
      if (parts.length === 5 && sub === 'stream') {
        if (method !== 'GET') throw new HttpError(405, 'Method not allowed');
        const rawRole = url.searchParams.get('role') ?? 'screen';
        if (!isValidNewYearRole(rawRole)) throw new HttpError(400, 'Invalid role');
        if (rawRole === 'admin') {
          nyarManager.verifyAdminAuth(code, extractAdminAuth());
        }
        const teamId = url.searchParams.get('teamId') ?? undefined;
        nyarManager.subscribe(code, rawRole, teamId, req, res);
        return;
      }

      // POST /api/nyar/games/:code/teams/...
      if (parts.length === 6 && sub === 'teams') {
        if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
        const action = parts[5];
        if (action === 'join') {
          const body = (await readJsonBody(req)) as JoinNewYearTeamRequest;
          return sendJson(res, 201, nyarManager.joinTeam(code, body.name, body.color, body.isKidsTeam));
        }
        const teamToken = typeof req.headers['x-team-token'] === 'string' ? req.headers['x-team-token'] : undefined;
        if (action === 'confidence-answer') {
          const body = (await readJsonBody(req)) as SubmitConfidenceAnswerRequest;
          return sendJson(
            res,
            200,
            nyarManager.submitConfidenceAnswer(code, teamToken, body.teamId, body.value, body.marginPct)
          );
        }
        if (action === 'portrait-answer') {
          const body = (await readJsonBody(req)) as SubmitPortraitAnswerRequest;
          return sendJson(
            res,
            200,
            nyarManager.submitPortraitAnswer(code, teamToken, body.teamId, body.guess)
          );
        }
        if (action === 'match-answer') {
          const body = (await readJsonBody(req)) as SubmitMatchAnswerRequest;
          return sendJson(
            res,
            200,
            nyarManager.submitMatchAnswer(code, teamToken, body.teamId, body.mapping)
          );
        }
        throw new HttpError(404, 'Not found');
      }

      // POST /api/nyar/games/:code/admin/(verify|action)
      if (parts.length === 6 && sub === 'admin') {
        if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
        const auth = extractAdminAuth();
        if (parts[5] === 'verify') {
          nyarManager.verifyAdminAuth(code, auth);
          return sendJson(res, 200, { ok: true, snapshot: nyarManager.getSnapshot(code, 'admin') });
        }
        if (parts[5] === 'action') {
          const body = (await readJsonBody(req)) as NewYearAdminAction;
          return sendJson(res, 200, nyarManager.adminAction(code, auth, body));
        }
        throw new HttpError(404, 'Not found');
      }

      throw new HttpError(404, 'Not found');
    }

    // Live Team Mode endpoints: /api/live/rooms...
    if (parts[1] === 'live' && parts[2] === 'rooms') {
      // POST /api/live/rooms
      if (parts.length === 3) {
        if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
        if (!allowWrite(clientIp(req))) throw new HttpError(429, 'Too many requests, try again later');
        const body = (await readJsonBody(req)) as CreateLiveRoomRequest;
        return sendJson(res, 201, liveManager.createRoom(body));
      }

      const code = parts[3]!;
      // GET /api/live/rooms/:code
      if (parts.length === 4) {
        if (method !== 'GET') throw new HttpError(405, 'Method not allowed');
        const info = liveManager.getPublicInfo(code);
        if (!info) throw new HttpError(404, 'Room not found');
        return sendJson(res, 200, info);
      }

      const sub = parts[4];
      // POST /api/live/rooms/:code/join
      if (parts.length === 5 && sub === 'join') {
        if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
        const body = (await readJsonBody(req)) as { name?: unknown; color?: unknown };
        return sendJson(res, 201, liveManager.joinTeam(code, body.name, body.color));
      }

      // POST /api/live/rooms/:code/claim
      if (parts.length === 5 && sub === 'claim') {
        if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
        const body = (await readJsonBody(req)) as { teamId?: unknown; pin?: unknown };
        return sendJson(res, 200, liveManager.claimTeam(code, body.teamId, body.pin));
      }

      // GET /api/live/rooms/:code/state?role=screen|host|team
      if (parts.length === 5 && sub === 'state') {
        if (method !== 'GET') throw new HttpError(405, 'Method not allowed');
        const rawRole = url.searchParams.get('role') ?? 'screen';
        if (rawRole !== 'screen' && rawRole !== 'host' && rawRole !== 'team') {
          throw new HttpError(400, 'Invalid role');
        }
        const token = extractLiveToken(req, url);
        return sendJson(res, 200, liveManager.getSnapshot(code, rawRole as LiveRole, token));
      }

      // GET /api/live/rooms/:code/stream?role=screen|host|team&token=...
      if (parts.length === 5 && sub === 'stream') {
        if (method !== 'GET') throw new HttpError(405, 'Method not allowed');
        const rawRole = url.searchParams.get('role') ?? 'screen';
        if (rawRole !== 'screen' && rawRole !== 'host' && rawRole !== 'team') {
          throw new HttpError(400, 'Invalid role');
        }
        const token = extractLiveToken(req, url);
        liveManager.subscribe(code, rawRole as LiveRole, token, req, res);
        return;
      }

      // POST /api/live/rooms/:code/team/(clue|guess|surrender)
      if (parts.length === 6 && sub === 'team') {
        if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
        const token = extractLiveToken(req, url);
        const action = parts[5];
        if (action === 'clue') {
          const body = (await readJsonBody(req)) as { clue?: unknown };
          return sendJson(res, 200, liveManager.buyClue(code, token, body.clue));
        }
        if (action === 'guess') {
          const body = (await readJsonBody(req)) as { personId?: unknown };
          return sendJson(res, 200, liveManager.submitGuess(code, token, body.personId));
        }
        if (action === 'surrender') {
          return sendJson(res, 200, liveManager.surrender(code, token));
        }
        if (action === 'music-answer') {
          const body = (await readJsonBody(req)) as { artist?: unknown; title?: unknown };
          return sendJson(res, 200, liveManager.submitMusicAnswer(code, token, body));
        }
        throw new HttpError(404, 'Not found');
      }

      // POST /api/live/rooms/:code/host/action
      if (parts.length === 6 && sub === 'host' && parts[5] === 'action') {
        if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
        const token = extractLiveToken(req, url);
        const body = (await readJsonBody(req)) as HostActionRequest;
        return sendJson(res, 200, liveManager.hostAction(code, token, body));
      }

      throw new HttpError(404, 'Not found');
    }

    if (parts[1] !== 'quizzes') throw new HttpError(404, 'Not found');

    // POST /api/quizzes
    if (parts.length === 2) {
      if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
      if (!allowWrite(clientIp(req))) throw new HttpError(429, 'Too many requests, try again later');
      const body = (await readJsonBody(req)) as { name?: unknown; personIds?: unknown };
      const ids = validatePersonIds(body.personIds, knownIds);
      if (!ids.ok) throw new HttpError(400, ids.error);
      const name = sanitizeDisplayName(body.name, MAX_QUIZ_NAME_LENGTH) || generateRandomQuizName();
      return sendJson(res, 201, store.createQuiz(name, ids.value));
    }

    const quizId = parts[2];
    if (!isValidQuizId(quizId)) throw new HttpError(404, 'Quiz not found');
    const quiz = store.getQuiz(quizId);
    if (!quiz) throw new HttpError(404, 'Quiz not found');

    // GET /api/quizzes/:id
    if (parts.length === 3) {
      if (method !== 'GET') throw new HttpError(405, 'Method not allowed');
      return sendJson(res, 200, quiz);
    }

    if (parts[3] === 'scores' && parts.length === 4) {
      // GET /api/quizzes/:id/scores
      if (method === 'GET') {
        const requested = Number(url.searchParams.get('limit') ?? LEADERBOARD_LIMIT);
        const limit = Number.isFinite(requested) ? Math.min(Math.max(1, Math.floor(requested)), LEADERBOARD_LIMIT) : LEADERBOARD_LIMIT;
        return sendJson(res, 200, { entries: store.getLeaderboard(quiz.id, limit), totalEntries: store.countScores(quiz.id) });
      }
      // POST /api/quizzes/:id/scores
      if (method === 'POST') {
        if (!allowWrite(clientIp(req))) throw new HttpError(429, 'Too many requests, try again later');
        const body = (await readJsonBody(req)) as { playerName?: unknown; rounds?: unknown };
        const result = validateRoundResults(body.rounds, quiz.personIds, personTiers ? (id) => personTiers.get(id) : undefined);
        if (!result.ok) throw new HttpError(400, result.error);
        const playerName = sanitizeDisplayName(body.playerName, MAX_PLAYER_NAME_LENGTH) || generateRandomPlayerName();
        const { rounds, totalScore, solvedCount } = result.value;
        return sendJson(res, 201, store.addScore(quiz.id, playerName, totalScore, solvedCount, rounds));
      }
      throw new HttpError(405, 'Method not allowed');
    }

    throw new HttpError(404, 'Not found');
  };

  const handler = ((req: IncomingMessage, res: ServerResponse): void => {
    handle(req, res).catch((err: unknown) => {
      if (err instanceof HttpError || err instanceof LiveHttpError || err instanceof NewYearHttpError) {
        if (!res.headersSent) sendJson(res, err.status, { error: err.message });
      } else {
        console.error('[api] Unexpected error:', err);
        if (!res.headersSent) sendJson(res, 500, { error: 'Internal server error' });
      }
    });
  }) as ApiHandler;

  handler.dispose = () => {
    liveManager.dispose();
    nyarManager.dispose();
  };
  handler.liveManager = liveManager;
  handler.nyarManager = nyarManager;
  return handler;
}

/** Läser in person-ID -> svårighetsgrad från person-tiers.json eller people.json (för validering). */
export function loadPersonTiers(path: string): Map<string, string> | undefined {
  if (!existsSync(path)) return undefined;
  const raw = JSON.parse(readFileSync(path, 'utf8')) as
    | { people: { id: string; tier: string }[] }
    | Record<string, string>;
  const map = new Map<string, string>();
  const normalize = (tier: string) => (tier === 'medium' ? 'hard' : tier);

  if (Array.isArray((raw as { people?: unknown }).people)) {
    for (const p of (raw as { people: { id: string; tier: string }[] }).people) {
      map.set(p.id, normalize(p.tier));
    }
  } else {
    for (const [id, tier] of Object.entries(raw as Record<string, string>)) {
      if (typeof tier === 'string') map.set(id, normalize(tier));
    }
  }
  return map;
}

const isMain = !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const port = Number(process.env.PORT ?? 8787);
  const dbPath = resolve(process.env.DB_PATH ?? 'server-data/quiz.sqlite');
  const tiersPath = resolve(process.env.PERSON_TIERS_JSON ?? 'public/data/person-tiers.json');
  const legacyPeoplePath = resolve(process.env.PEOPLE_JSON ?? 'public/data/people.json');
  const validationPath = existsSync(tiersPath) ? tiersPath : legacyPeoplePath;

  const personTiers = loadPersonTiers(validationPath);
  if (personTiers) {
    console.log(`[api] Loaded ${personTiers.size} people from ${validationPath} for validation`);
  } else {
    console.warn(`[api] ${validationPath} not found – person ids and scores are only format-validated`);
  }

  const store = new QuizStore(dbPath);
  const nyarStatePath = resolve(process.env.NYAR_STATE_PATH ?? 'server-data/nyar-state.json');
  const apiHandler = createApiHandler(store, {
    personTiers,
    writesPerHour: Number(process.env.WRITES_PER_HOUR ?? 60),
    nyarStatePath,
  });
  const server = createServer(apiHandler);
  server.listen(port, () => console.log(`[api] Listening on :${port} (db: ${dbPath})`));

  const shutdown = () => {
    apiHandler.dispose();
    server.close(() => {
      store.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
