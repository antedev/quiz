import { describe, expect, it } from 'vitest';
import { generateRandomPlayerName, generateRandomQuizName } from '../../../shared/randomName.ts';
import {
  MAX_QUIZ_PERSONS,
  MIN_QUIZ_PERSONS,
  isValidQuizId,
  sanitizeDisplayName,
  validatePersonIds,
  validateRoundResults,
} from '../../../shared/customQuiz.ts';
import { parseQuizIdFromPath } from '../customQuiz.ts';
import { QuizStore } from '../../../server/db.ts';
import { createApiHandler, loadPersonTiers } from '../../../server/index.ts';
import http from 'node:http';
import { join } from 'node:path';

describe('randomName', () => {
  it('generates English player names like "Brave Mammoth"', () => {
    const name = generateRandomPlayerName();
    expect(name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  });

  it('generates English quiz names like "The Golden Pioneers Challenge"', () => {
    const name = generateRandomQuizName();
    expect(name).toMatch(/^The [A-Z][a-z]+ [A-Z][a-z]+ (Quiz|Challenge|Expedition|Mystery|Showdown|Quest)$/);
  });

  it('produces predictable results with a deterministic seed', () => {
    let i = 0;
    const fakeRand = () => (i++ * 0.1) % 1;
    const name1 = generateRandomPlayerName(fakeRand);
    i = 0;
    const name2 = generateRandomPlayerName(fakeRand);
    expect(name1).toBe(name2);
  });
});

describe('customQuiz shared validation', () => {
  it('validates quiz IDs', () => {
    expect(isValidQuizId('abc123xyz')).toBe(true);
    expect(isValidQuizId('123456')).toBe(true);
    expect(isValidQuizId('short')).toBe(false);
    expect(isValidQuizId('has spaces')).toBe(false);
    expect(isValidQuizId('special!#$')).toBe(false);
  });

  it('parses quiz IDs from /q/<id> path', () => {
    expect(parseQuizIdFromPath('/q/abc12345')).toBe('abc12345');
    expect(parseQuizIdFromPath('/q/abc12345/')).toBe('abc12345');
    expect(parseQuizIdFromPath('/q/')).toBeNull();
    expect(parseQuizIdFromPath('/timeline')).toBeNull();
    expect(parseQuizIdFromPath('/q/invalid id')).toBeNull();
  });

  it('sanitizes display names cleanly', () => {
    expect(sanitizeDisplayName('  Hello   World  ', 20)).toBe('Hello World');
    expect(sanitizeDisplayName('a'.repeat(50), 10)).toBe('a'.repeat(10));
    expect(sanitizeDisplayName('Dangerous\u0000Control\u202EText', 30)).toBe('DangerousControlText');
    expect(sanitizeDisplayName(null, 10)).toBe('');
  });

  it('validates person IDs array', () => {
    const valid = ['Q762', 'Q55767', 'Q1048'];
    const res = validatePersonIds(valid);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value).toEqual(valid);

    // Deduplication
    const resDedup = validatePersonIds(['Q762', 'Q762', 'Q55767']);
    expect(resDedup.ok).toBe(true);
    if (resDedup.ok) expect(resDedup.value).toEqual(['Q762', 'Q55767']);

    // Empty array rejected
    expect(validatePersonIds([]).ok).toBe(false);

    // Exceeding MAX_QUIZ_PERSONS rejected
    const tooMany = Array.from({ length: MAX_QUIZ_PERSONS + 1 }, (_, idx) => `Q${idx + 1}`);
    expect(validatePersonIds(tooMany).ok).toBe(false);

    // Invalid format rejected
    expect(validatePersonIds(['not_a_qid']).ok).toBe(false);

    // KnownIds set enforcement
    const known = new Set(['Q762', 'Q55767']);
    expect(validatePersonIds(['Q762', 'Q99999999'], known).ok).toBe(false);
    expect(validatePersonIds(['Q762', 'Q55767'], known).ok).toBe(true);
  });

  it('validates round results accurately', () => {
    const quizPersons = ['Q0', 'Q1', 'Q2'];
    const tierMap = new Map([
      ['Q0', 'easy'], // max 800
      ['Q1', 'standard'], // max 1000
      ['Q2', 'hard'], // max 1200
    ]);

    // Valid submission
    const validRounds = [
      { personId: 'Q0', isSolved: true, score: 800 },
      { personId: 'Q1', isSolved: true, score: 925 },
      { personId: 'Q2', isSolved: false, score: 0 },
    ];
    const res = validateRoundResults(validRounds, quizPersons, (id) => tierMap.get(id));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.totalScore).toBe(1725);
      expect(res.value.solvedCount).toBe(2);
    }

    // Easy score exceeds 800
    const overEasyMax = [
      { personId: 'Q0', isSolved: true, score: 825 },
      { personId: 'Q1', isSolved: false, score: 0 },
      { personId: 'Q2', isSolved: false, score: 0 },
    ];
    expect(validateRoundResults(overEasyMax, quizPersons, (id) => tierMap.get(id)).ok).toBe(false);

    // Wrong person ID order
    const wrongOrder = [
      { personId: 'Q2', isSolved: true, score: 1000 },
      { personId: 'Q1', isSolved: true, score: 1000 },
      { personId: 'Q0', isSolved: true, score: 800 },
    ];
    expect(validateRoundResults(wrongOrder, quizPersons).ok).toBe(false);

    // Score not divisible by 25
    const badScoreStep = [
      { personId: 'Q0', isSolved: true, score: 800 },
      { personId: 'Q1', isSolved: true, score: 933 },
      { personId: 'Q2', isSolved: false, score: 0 },
    ];
    expect(validateRoundResults(badScoreStep, quizPersons).ok).toBe(false);

    // Score exceeds max tier points
    const overMax = [
      { personId: 'Q0', isSolved: true, score: 800 },
      { personId: 'Q1', isSolved: true, score: 1200 }, // Q1 standard max is 1000
      { personId: 'Q2', isSolved: false, score: 0 },
    ];
    expect(validateRoundResults(overMax, quizPersons, (id) => tierMap.get(id)).ok).toBe(false);

    // Unsolved round with non-zero score
    const unsolvedWithScore = [
      { personId: 'Q0', isSolved: false, score: 0 },
      { personId: 'Q1', isSolved: false, score: 500 },
      { personId: 'Q2', isSolved: false, score: 0 },
    ];
    expect(validateRoundResults(unsolvedWithScore, quizPersons).ok).toBe(false);
  });
});

describe('QuizStore (SQLite in-memory)', () => {
  it('creates and retrieves quizzes', () => {
    const store = new QuizStore(':memory:');
    const quiz = store.createQuiz('Test Quiz', ['Q762', 'Q55767']);
    expect(quiz.id).toBeDefined();
    expect(quiz.name).toBe('Test Quiz');
    expect(quiz.personIds).toEqual(['Q762', 'Q55767']);

    const retrieved = store.getQuiz(quiz.id);
    expect(retrieved).toEqual(quiz);
    expect(store.getQuiz('unknown99')).toBeNull();
    store.close();
  });

  it('records scores and ranks leaderboard', () => {
    const store = new QuizStore(':memory:');
    const quiz = store.createQuiz('Rank Quiz', ['Q1', 'Q2']);

    const res1 = store.addScore(quiz.id, 'Player A', 1500, 2, [
      { personId: 'Q1', isSolved: true, score: 800 },
      { personId: 'Q2', isSolved: true, score: 700 },
    ]);
    expect(res1.rank).toBe(1);
    expect(res1.totalEntries).toBe(1);

    const res2 = store.addScore(quiz.id, 'Player B', 1800, 2, [
      { personId: 'Q1', isSolved: true, score: 900 },
      { personId: 'Q2', isSolved: true, score: 900 },
    ]);
    expect(res2.rank).toBe(1); // Player B is now #1
    expect(res2.totalEntries).toBe(2);

    const res3 = store.addScore(quiz.id, 'Player C', 1200, 1, [
      { personId: 'Q1', isSolved: true, score: 1200 },
      { personId: 'Q2', isSolved: false, score: 0 },
    ]);
    expect(res3.rank).toBe(3);

    const leaderboard = store.getLeaderboard(quiz.id, 10);
    expect(leaderboard.length).toBe(3);
    expect(leaderboard[0]!.playerName).toBe('Player B');
    expect(leaderboard[0]!.totalScore).toBe(1800);
    expect(leaderboard[1]!.playerName).toBe('Player A');
    expect(leaderboard[1]!.totalScore).toBe(1500);
    expect(leaderboard[2]!.playerName).toBe('Player C');
    expect(leaderboard[2]!.totalScore).toBe(1200);

    store.close();
  });
});

describe('HTTP API handler', () => {
  function makeRequest(
    server: http.Server,
    method: string,
    path: string,
    body?: unknown
  ): Promise<{ status: number; body: any }> {
    return new Promise((resolve, reject) => {
      const addr = server.address() as { port: number };
      const payload = body ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          host: '127.0.0.1',
          port: addr.port,
          method,
          path,
          headers: payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload),
              }
            : {},
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            try {
              resolve({ status: res.statusCode ?? 500, body: JSON.parse(raw) });
            } catch {
              resolve({ status: res.statusCode ?? 500, body: raw });
            }
          });
        }
      );
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  it('runs the full custom quiz API lifecycle', async () => {
    const store = new QuizStore(':memory:');
    const personTiers = new Map([
      ['Q762', 'standard'],
      ['Q55767', 'hard'],
    ]);
    const handler = createApiHandler(store, { personTiers, writesPerHour: 0 });
    const server = http.createServer(handler);

    await new Promise<void>((res) => server.listen(0, res));

    try {
      // 1. Health check
      const health = await makeRequest(server, 'GET', '/api/health');
      expect(health.status).toBe(200);
      expect(health.body).toEqual({ ok: true });

      // 2. Create quiz with explicit name
      const createRes = await makeRequest(server, 'POST', '/api/quizzes', {
        name: 'My Special Quiz',
        personIds: ['Q762', 'Q55767'],
      });
      expect(createRes.status).toBe(201);
      expect(createRes.body.id).toBeDefined();
      expect(createRes.body.name).toBe('My Special Quiz');
      expect(createRes.body.personIds).toEqual(['Q762', 'Q55767']);
      const quizId = createRes.body.id;

      // 3. Create quiz with empty name -> gets a random English name
      const createAutoRes = await makeRequest(server, 'POST', '/api/quizzes', {
        name: '   ',
        personIds: ['Q762'],
      });
      expect(createAutoRes.status).toBe(201);
      expect(createAutoRes.body.name).toMatch(/^The [A-Z][a-z]+ [A-Z][a-z]+ /);

      // 4. Fetch quiz
      const getQuiz = await makeRequest(server, 'GET', `/api/quizzes/${quizId}`);
      expect(getQuiz.status).toBe(200);
      expect(getQuiz.body.name).toBe('My Special Quiz');

      // 5. Submit score with explicit player name
      const scoreRes1 = await makeRequest(server, 'POST', `/api/quizzes/${quizId}/scores`, {
        playerName: 'Alice',
        rounds: [
          { personId: 'Q762', isSolved: true, score: 900 },
          { personId: 'Q55767', isSolved: true, score: 1100 },
        ],
      });
      expect(scoreRes1.status).toBe(201);
      expect(scoreRes1.body.rank).toBe(1);
      expect(scoreRes1.body.entry.playerName).toBe('Alice');
      expect(scoreRes1.body.entry.totalScore).toBe(2000);

      // 6. Submit score with empty player name -> assigned a random Kahoot name
      const scoreRes2 = await makeRequest(server, 'POST', `/api/quizzes/${quizId}/scores`, {
        playerName: '',
        rounds: [
          { personId: 'Q762', isSolved: true, score: 1000 },
          { personId: 'Q55767', isSolved: true, score: 1200 },
        ],
      });
      expect(scoreRes2.status).toBe(201);
      expect(scoreRes2.body.rank).toBe(1); // Higher score -> now #1
      expect(scoreRes2.body.entry.playerName).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
      expect(scoreRes2.body.entry.totalScore).toBe(2200);

      // 7. Get leaderboard
      const leaderboard = await makeRequest(server, 'GET', `/api/quizzes/${quizId}/scores`);
      expect(leaderboard.status).toBe(200);
      expect(leaderboard.body.totalEntries).toBe(2);
      expect(leaderboard.body.entries[0].totalScore).toBe(2200);
      expect(leaderboard.body.entries[1].playerName).toBe('Alice');
    } finally {
      await new Promise<void>((res) => server.close(() => res()));
      store.close();
    }
  });

  it('loads compact person-tiers.json for server-side validation', () => {
    const tiers = loadPersonTiers(join(process.cwd(), 'public', 'data', 'person-tiers.json'));
    expect(tiers).toBeDefined();
    expect(tiers!.size).toBeGreaterThan(3500);
    expect(tiers!.get('Q302')).toBe('easy');
  });
});
