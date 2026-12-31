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

import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QuizStore } from './db.ts';
import { LiveHttpError, LiveRoomManager } from './liveRooms.ts';
import { PackLoader } from './packLoader.ts';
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
import { isValidPackId, validateQuizPackPayload } from '../shared/quizPack.ts';
import { generateRandomPlayerName, generateRandomQuizName } from '../shared/randomName.ts';

const MAX_BODY_BYTES = 256 * 1024;
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
const MEDIA_FILENAME_RE = /^[a-f0-9]{24}\.(jpg|png|webp)$/;
const MEDIA_MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function detectImageType(buf: Buffer): { ext: 'jpg' | 'png' | 'webp'; mime: string } | null {
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

async function readBinaryBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new HttpError(413, 'Image file too large (max 10 MB)');
    chunks.push(chunk as Buffer);
  }
  if (size === 0) throw new HttpError(400, 'Empty file');
  return Buffer.concat(chunks);
}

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
  /** Test-hook för snabbare steg-timer i "Vem är det?". */
  portraitStepMs?: number;
  /** Sökväg för inbyggda JSON-frågebatterier (default: ./data/packs). */
  packsDir?: string;
  /** Sökväg för uppladdade bakgrundsbilder (default: ./server-data/media). */
  mediaDir?: string;
}

export type ApiHandler = ((req: IncomingMessage, res: ServerResponse) => void) & {
  dispose: () => void;
  liveManager: LiveRoomManager;
  packLoader: PackLoader;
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
    portraitStepMs: options.portraitStepMs,
  });
  const packLoader = new PackLoader({
    packsDir: options.packsDir,
    knownPersonIds: knownIds,
  });
  const mediaDir = options.mediaDir ?? resolve('server-data/media');

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean); // ['api', ...]
    const method = req.method ?? 'GET';

    if (parts[0] !== 'api') throw new HttpError(404, 'Not found');

    if (parts[1] === 'health' && parts.length === 2) {
      return sendJson(res, 200, { ok: true });
    }

    // Uppladdade högupplösta bilder: POST /api/media, GET/HEAD /api/media/:filename
    if (parts[1] === 'media') {
      if (parts.length === 2) {
        if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
        if (!allowWrite(clientIp(req))) throw new HttpError(429, 'Too many requests, try again later');
        const buf = await readBinaryBody(req, MAX_MEDIA_BYTES);
        const detected = detectImageType(buf);
        if (!detected) {
          throw new HttpError(415, 'Unsupported image format (use JPG, PNG, or WebP)');
        }
        const hash = createHash('sha256').update(buf).digest('hex').slice(0, 24);
        const filename = `${hash}.${detected.ext}`;
        mkdirSync(mediaDir, { recursive: true });
        const filePath = join(mediaDir, filename);
        if (!existsSync(filePath)) {
          writeFileSync(filePath, buf);
        }
        return sendJson(res, 201, {
          url: `/api/media/${filename}`,
          size: buf.length,
          mime: detected.mime,
        });
      }

      if (parts.length === 3) {
        if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
        const filename = parts[2]!;
        const match = MEDIA_FILENAME_RE.exec(filename);
        if (!match) throw new HttpError(404, 'Not found');
        const filePath = join(mediaDir, filename);
        if (!existsSync(filePath)) throw new HttpError(404, 'Not found');
        const data = readFileSync(filePath);
        const mime = MEDIA_MIME_BY_EXT[match[1]!] ?? 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': data.length,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
        });
        if (method === 'HEAD') res.end();
        else res.end(data);
        return;
      }

      throw new HttpError(404, 'Not found');
    }

    // Frågebatterier (Quiz Packs): /api/packs...
    if (parts[1] === 'packs') {
      if (parts.length === 2) {
        if (method === 'GET') {
          return sendJson(res, 200, packLoader.listAllSummaries(store));
        }
        if (method === 'POST') {
          if (!allowWrite(clientIp(req))) throw new HttpError(429, 'Too many requests, try again later');
          const body = await readJsonBody(req);
          const validated = validateQuizPackPayload(body, { knownPersonIds: knownIds });
          if (!validated.ok) throw new HttpError(400, validated.error);
          return sendJson(res, 201, store.createQuizPack(validated.value));
        }
        throw new HttpError(405, 'Method not allowed');
      }

      if (parts.length === 3) {
        const packId = parts[2]!;
        if (!isValidPackId(packId)) throw new HttpError(404, 'Pack not found');
        if (method === 'GET') {
          const pack = packLoader.getPackById(packId, store);
          if (!pack) throw new HttpError(404, 'Pack not found');
          return sendJson(res, 200, pack);
        }
        if (method === 'PUT') {
          if (!allowWrite(clientIp(req))) throw new HttpError(429, 'Too many requests, try again later');
          const editToken =
            (typeof req.headers['x-pack-token'] === 'string' ? req.headers['x-pack-token'] : '').trim();
          const body = await readJsonBody(req);
          const validated = validateQuizPackPayload(body, { knownPersonIds: knownIds });
          if (!validated.ok) throw new HttpError(400, validated.error);
          const updated = store.updateQuizPack(packId, editToken, validated.value);
          if (!updated.ok) throw new HttpError(updated.status, updated.error);
          return sendJson(res, 200, { pack: updated.pack });
        }
        throw new HttpError(405, 'Method not allowed');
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
        if ((!body.items || body.items.length === 0) && body.packId) {
          const pack = packLoader.getPackById(body.packId, store);
          if (!pack) throw new HttpError(404, `Pack ${body.packId} not found`);
          body.items = pack.items;
          if (!body.name) body.name = pack.name;
          if (!body.extraSearchNames && pack.extraSearchNames) {
            body.extraSearchNames = pack.extraSearchNames;
          }
        }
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
        if (action === 'confidence-answer') {
          const body = (await readJsonBody(req)) as { value?: unknown; marginPct?: unknown };
          return sendJson(
            res,
            200,
            liveManager.submitConfidenceAnswer(code, token, body.value, body.marginPct)
          );
        }
        if (action === 'portrait-answer') {
          const body = (await readJsonBody(req)) as { guess?: unknown; personId?: unknown };
          return sendJson(res, 200, liveManager.submitPortraitAnswer(code, token, body));
        }
        if (action === 'match-answer') {
          const body = (await readJsonBody(req)) as { mapping?: unknown };
          return sendJson(res, 200, liveManager.submitMatchAnswer(code, token, body.mapping));
        }
        if (action === 'true-false-answer') {
          const body = (await readJsonBody(req)) as { choice?: unknown };
          return sendJson(res, 200, liveManager.submitTrueFalseAnswer(code, token, body.choice));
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
      if (err instanceof HttpError || err instanceof LiveHttpError) {
        if (!res.headersSent) sendJson(res, err.status, { error: err.message });
      } else {
        console.error('[api] Unexpected error:', err);
        if (!res.headersSent) sendJson(res, 500, { error: 'Internal server error' });
      }
    });
  }) as ApiHandler;

  handler.dispose = () => {
    liveManager.dispose();
  };
  handler.liveManager = liveManager;
  handler.packLoader = packLoader;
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
  const apiHandler = createApiHandler(store, {
    personTiers,
    writesPerHour: Number(process.env.WRITES_PER_HOUR ?? 60),
    mediaDir: resolve(dirname(dbPath), 'media'),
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
