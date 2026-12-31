import { describe, expect, it } from 'vitest';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  computeConfidenceInterval,
  getConfidenceRevealTimings,
  getTrueFalseRevealTimings,
  isConfidenceHit,
  isPortraitGuessCorrect,
  scoreConfidenceGuess,
  scoreMatchMapping,
  scoreTrueFalseChoice,
  buildDefaultIntro,
} from '../../../shared/partyMechanics.ts';
import {
  createSampleTestItem,
  getQuizItemKindLabel,
  getQuizItemLabel,
  insertSectionIntros,
  validateQuizItems,
  type LiveQuizItem,
} from '../../../shared/quizPack.ts';
import { QuizStore } from '../../../server/db.ts';
import { reorderListByInsertIndex } from '../../hooks/useDragReorder.tsx';
import { getUrgentCountdownSeconds } from '../../components/live/CountdownEdgePulse.tsx';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import { createApiHandler } from '../../../server/index.ts';
import { LiveRoomManager } from '../../../server/liveRooms.ts';

function makeRequest(
  server: http.Server,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as AddressInfo;
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path,
        method,
        headers: {
          ...(payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': String(Buffer.byteLength(payload)),
              }
            : {}),
          ...headers,
        },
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

describe('shared partyMechanics (20p integer scale)', () => {
  it('computes Confidence intervals and +2p exact bonus on the 20p scale', () => {
    expect(computeConfidenceInterval(100, 0)).toEqual({ low: 100, high: 100, marginPct: 0, points: 30 });
    expect(computeConfidenceInterval(100, 5)).toEqual({ low: 95, high: 105, marginPct: 5, points: 20 });
    expect(computeConfidenceInterval(100, 10)).toEqual({ low: 90, high: 110, marginPct: 10, points: 16 });
    expect(computeConfidenceInterval(100, 20)).toEqual({ low: 80, high: 120, marginPct: 20, points: 12 });
    expect(computeConfidenceInterval(100, 35)).toEqual({ low: 65, high: 135, marginPct: 35, points: 8 });
    expect(computeConfidenceInterval(100, 50)).toEqual({ low: 50, high: 150, marginPct: 50, points: 4 });
    expect(computeConfidenceInterval(100, 75)).toEqual({ low: 25, high: 175, marginPct: 75, points: 2 });

    expect(isConfidenceHit(99, computeConfidenceInterval(100, 5))).toBe(true);
    expect(isConfidenceHit(94, computeConfidenceInterval(100, 5))).toBe(false);

    expect(scoreConfidenceGuess(100, 0, 100)).toMatchObject({ hit: true, exactHit: true, points: 32 });
    expect(scoreConfidenceGuess(100, 10, 100)).toMatchObject({ hit: true, exactHit: true, points: 18 });
    expect(scoreConfidenceGuess(98, 10, 100)).toMatchObject({ hit: true, exactHit: false, points: 16 });
  });

  it('matches "Vem är det?" by exact personId, name, alias, or minor typo', () => {
    expect(isPortraitGuessCorrect('Sam', 'Sam Neill', [], 'Q214309', 'Q214309')).toBe(true);
    expect(isPortraitGuessCorrect('Sam Neil', 'Sam Neill', ['Neill'])).toBe(true);
    expect(isPortraitGuessCorrect('Kung Harald', 'Harald V av Norge', ['Kung Harald'])).toBe(true);
    expect(isPortraitGuessCorrect('Elvis Presley', 'Sam Neill', ['Neill'], 'Q303', 'Q214309')).toBe(false);
  });

  it('scores Para ihop with 4p per right pair and no full-sweep bonus', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(scoreMatchMapping({ a: 'a', b: 'b', c: 'c', d: 'd' }, ids)).toEqual({
      correctPairIds: ['a', 'b', 'c', 'd'],
      correctCount: 4,
      fullSweep: true,
      points: 16,
    });
    expect(scoreMatchMapping({ a: 'a', b: 'c', c: 'b', d: 'd' }, ids)).toEqual({
      correctPairIds: ['a', 'd'],
      correctCount: 2,
      fullSweep: false,
      points: 8,
    });
  });

  it('builds default intros and auto-inserts section intros cleanly', () => {
    const def = buildDefaultIntro('portrait', 'sv');
    expect(def.eyebrow).toContain('VEM ÄR DET');
    const tfDef = buildDefaultIntro('true_false', 'sv');
    expect(tfDef.eyebrow).toContain('SANT ELLER FALSKT');
    expect(getQuizItemKindLabel('true_false', 'sv')).toBe('Sant eller falskt');
    expect(getQuizItemKindLabel('true_false', 'en')).toBe('True or False');

    const items: LiveQuizItem[] = [
      { id: 'tf1', kind: 'true_false', statement: 'En bläckfisk har tre hjärtan.', answer: true },
      { id: 'tf2', kind: 'true_false', style: 'quote', statement: 'Låt dem äta bakelser!', attribution: 'Marie Antoinette', answer: false },
      { id: 'c1', kind: 'confidence', prompt: 'Q1', unit: 'st', answer: 10 },
      { id: 'c2', kind: 'confidence', prompt: 'Q2', unit: 'st', answer: 20 },
      { id: 'g1', kind: 'geo', personId: 'Q937' },
    ];
    expect(getQuizItemLabel(items[1]!)).toBe('“Låt dem äta bakelser!”');
    const withIntros = insertSectionIntros(items, 'Testkväll', 'sv');
    expect(withIntros.map((i) => i.kind)).toEqual([
      'intro',
      'intro',
      'true_false',
      'true_false',
      'intro',
      'confidence',
      'confidence',
      'intro',
      'geo',
    ]);
  });

  it('scores and validates True/False items cleanly', () => {
    expect(scoreTrueFalseChoice(true, true)).toEqual({ correct: true, points: 10 });
    expect(scoreTrueFalseChoice(false, true)).toEqual({ correct: false, points: 0 });
    expect(scoreTrueFalseChoice(false, false, 15)).toEqual({ correct: true, points: 15 });
    expect(getTrueFalseRevealTimings(false).scorePopMs).toBeGreaterThan(getTrueFalseRevealTimings(true).scorePopMs);

    const okRes = validateQuizItems([
      {
        id: 'tf-quote',
        kind: 'true_false',
        style: 'quote',
        statement: 'Citat på\ntvå rader',
        attribution: 'Okänd',
        answer: false,
        explanation: 'Förklaring',
        points: 15,
        timeLimitSec: null,
      },
    ]);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.value[0]).toMatchObject({
        id: 'tf-quote',
        kind: 'true_false',
        style: 'quote',
        statement: 'Citat på\ntvå rader',
        attribution: 'Okänd',
        answer: false,
        explanation: 'Förklaring',
        points: 15,
        timeLimitSec: null,
      });
    }

    expect(
      validateQuizItems([{ id: 'bad1', kind: 'true_false', statement: '', answer: true }]).ok
    ).toBe(false);
    expect(
      validateQuizItems([{ id: 'bad2', kind: 'true_false', statement: 'Test', answer: 'yes' }]).ok
    ).toBe(false);
  });
});

describe('LiveRoomManager unified mechanics ("Vem är det?", Confidence, Match, Intros, adjust_score)', () => {
  it('allows re-guessing on every step of "Vem är det?" (last answer counts, identical no-op preserves step)', async () => {
    const store = new QuizStore(':memory:');
    const manager = new LiveRoomManager(store, { portraitStepMs: 60_000 });
    try {
      const room = manager.createRoom({
        name: 'Vem är det? Test',
        items: [
          {
            id: 'p1',
            kind: 'portrait',
            personId: 'Q214309',
            name: 'Sam Neill',
            aliases: ['Neill'],
            lifespan: '1947–2026',
            imageUrl: 'https://example.com/sam.jpg',
            clues: ['C1', 'C2', 'C3'],
            summary: 'Skådespelare',
            stepDurationSec: 15,
          },
        ],
      });

      const tKeep = manager.joinTeam(room.code, 'Behåll');
      const tFix = manager.joinTeam(room.code, 'Rättar sig');
      const tRegret = manager.joinTeam(room.code, 'Ångrar sig');
      const tSame = manager.joinTeam(room.code, 'Dubbelklick');

      manager.hostAction(room.code, room.hostToken, { action: 'start' });

      // Step 1 (20p)
      manager.submitPortraitAnswer(room.code, tKeep.teamToken, { guess: 'Sam Neill', personId: 'Q214309' });
      manager.submitPortraitAnswer(room.code, tFix.teamToken, { guess: 'Clint Eastwood', personId: 'Q43203' });
      manager.submitPortraitAnswer(room.code, tRegret.teamToken, { guess: 'Sam Neill', personId: 'Q214309' });
      manager.submitPortraitAnswer(room.code, tSame.teamToken, { guess: 'Sam Neill', personId: 'Q214309' });

      // Advance to Step 2 (12p)
      manager.hostAction(room.code, room.hostToken, { action: 'advance_portrait_step' });
      // Fix team changes wrong -> right => should get 12p
      manager.submitPortraitAnswer(room.code, tFix.teamToken, { guess: 'Sam Neill', personId: 'Q214309' });
      // Regret team changes right -> wrong => should get 0p (ONLY last answer counts!)
      manager.submitPortraitAnswer(room.code, tRegret.teamToken, { guess: 'Clint Eastwood', personId: 'Q43203' });
      // Double-click team re-submits IDENTICAL answer => must keep Step 1 (20p)!
      manager.submitPortraitAnswer(room.code, tSame.teamToken, { guess: 'Sam Neill', personId: 'Q214309' });

      const revealed = manager.hostAction(room.code, room.hostToken, { action: 'reveal_portrait_round' });
      expect(revealed.teams.find((t) => t.id === tKeep.teamId)?.totalScore).toBe(20);
      expect(revealed.teams.find((t) => t.id === tSame.teamId)?.totalScore).toBe(20);
      expect(revealed.teams.find((t) => t.id === tFix.teamId)?.totalScore).toBe(12);
      expect(revealed.teams.find((t) => t.id === tRegret.teamId)?.totalScore).toBe(0);
    } finally {
      manager.dispose();
      store.close();
    }
  });

  it('auto-advances "Vem är det?" steps on timer and locks after step 3', async () => {
    const store = new QuizStore(':memory:');
    const manager = new LiveRoomManager(store, { portraitStepMs: 45 });
    try {
      const room = manager.createRoom({
        name: 'Timer Test',
        items: [
          {
            id: 'p1',
            kind: 'portrait',
            name: 'Sam Neill',
            aliases: [],
            lifespan: '1947–2026',
            imageUrl: 'https://example.com/sam.jpg',
            clues: ['C1', 'C2', 'C3'],
            summary: 'Actor',
            stepDurationSec: 15,
          },
        ],
      });
      const t1 = manager.joinTeam(room.code, 'Lag A');
      manager.hostAction(room.code, room.hostToken, { action: 'start' });
      expect(manager.getSnapshot(room.code, 'screen').activePortraitRound?.step).toBe(1);

      await new Promise((r) => setTimeout(r, 70));
      expect(manager.getSnapshot(room.code, 'screen').activePortraitRound?.step).toBe(2);

      await new Promise((r) => setTimeout(r, 60));
      expect(manager.getSnapshot(room.code, 'screen').activePortraitRound?.step).toBe(3);

      await new Promise((r) => setTimeout(r, 70));
      expect(manager.getSnapshot(room.code, 'screen').activePortraitRound?.status).toBe('locked');
      expect(() =>
        manager.submitPortraitAnswer(room.code, t1.teamToken, { guess: 'Sam Neill' })
      ).toThrow(/låsta/);
    } finally {
      manager.dispose();
      store.close();
    }
  });

  it('supports intros, 2-step Confidence reveal, Match, and manual adjust_score', () => {
    const store = new QuizStore(':memory:');
    const manager = new LiveRoomManager(store);
    try {
      const room = manager.createRoom({
        name: 'Mixkväll',
        items: [
          {
            id: 'i1',
            kind: 'intro',
            introFor: 'quiz',
            title: 'Välkomna!',
            body: 'Nu kör vi!',
          },
          {
            id: 'c1',
            kind: 'confidence',
            prompt: 'Hur många?',
            unit: 'st',
            answer: 100,
          },
          {
            id: 'm1',
            kind: 'match',
            title: 'Para ihop',
            subtitle: '2 par',
            pairs: [
              { id: 'a', name: 'A', lifespan: '', imageUrl: 'https://example.com/a.jpg', workLabel: 'W1' },
              { id: 'b', name: 'B', lifespan: '', imageUrl: 'https://example.com/b.jpg', workLabel: 'W2' },
            ],
            distractors: [{ workId: 'fake-1', workLabel: 'W3' }],
          },
        ],
      });
      const t1 = manager.joinTeam(room.code, 'Ettan');
      const t2 = manager.joinTeam(room.code, 'Tvåan');

      const started = manager.hostAction(room.code, room.hostToken, { action: 'start' });
      expect(started.phase).toBe('intro');
      expect(started.questionNumber).toBe(0);
      expect(started.totalQuestions).toBe(2);

      const q1 = manager.hostAction(room.code, room.hostToken, { action: 'next_round' });
      expect(q1.phase).toBe('confidence');
      expect(q1.questionNumber).toBe(1);

      manager.submitConfidenceAnswer(room.code, t1.teamToken, 100, 5); // 20 + 2 exact = 22p
      manager.submitConfidenceAnswer(room.code, t2.teamToken, 92, 10); // 16p

      // 1. Show guesses -> no answer leaked, 0 points awarded yet
      manager.hostAction(room.code, room.hostToken, { action: 'reveal_confidence_guesses' });
      const screenPreview = manager.getSnapshot(room.code, 'screen');
      expect(screenPreview.activeConfidenceRound?.answer).toBeUndefined();
      expect(screenPreview.teams.every((t) => t.totalScore === 0)).toBe(true);

      // 2. Reveal answer -> scored once
      manager.hostAction(room.code, room.hostToken, { action: 'reveal_confidence_round' });
      const afterConf = manager.hostAction(room.code, room.hostToken, { action: 'reveal_confidence_round' });
      expect(afterConf.teams.find((t) => t.id === t1.teamId)?.totalScore).toBe(22);
      expect(afterConf.teams.find((t) => t.id === t2.teamId)?.totalScore).toBe(16);

      // Next -> Match
      const q2 = manager.hostAction(room.code, room.hostToken, { action: 'next_round' });
      expect(q2.phase).toBe('match');
      expect(q2.questionNumber).toBe(2);
      expect(manager.getSnapshot(room.code, 'screen').activeMatchRound?.solutionPairs).toBeUndefined();

      expect(() =>
        manager.submitMatchAnswer(room.code, t1.teamToken, { a: 'a', b: 'a' })
      ).toThrow(/bara kopplas/);
      manager.submitMatchAnswer(room.code, t1.teamToken, { a: 'a', b: 'b' }); // 2 * 4 = 8p
      const afterMatch = manager.hostAction(room.code, room.hostToken, { action: 'reveal_match_round' });
      expect(afterMatch.teams.find((t) => t.id === t1.teamId)?.totalScore).toBe(30);

      // Manual score adjustment (e.g. technical glitch compensation)
      const adjusted = manager.hostAction(room.code, room.hostToken, {
        action: 'adjust_score',
        teamId: t2.teamId,
        delta: 16,
        reason: 'Tekniskt fel',
      });
      expect(adjusted.teams.find((t) => t.id === t2.teamId)?.totalScore).toBe(32);
      expect(adjusted.teams[0]?.id).toBe(t2.teamId);
    } finally {
      manager.dispose();
      store.close();
    }
  });

  it('runs full True/False lifecycle with pause/add_time, spoiler-free 2-step reveal, and unified standings', () => {
    const store = new QuizStore(':memory:');
    let fakeNow = 1_700_000_000_000;
    const manager = new LiveRoomManager(store, { now: () => fakeNow });
    try {
      const room = manager.createRoom({
        name: 'Sant eller falskt-kväll',
        items: [
          {
            id: 'tf1',
            kind: 'true_false',
            style: 'statement',
            attribution: 'Naturvetenskap',
            statement: 'En bläckfisk har tre hjärtan.',
            answer: true,
            explanation: 'Två till gälarna, ett till kroppen.',
            points: 10,
            timeLimitSec: 20,
          },
          {
            id: 'tf2',
            kind: 'true_false',
            style: 'quote',
            attribution: 'Marie Antoinette',
            statement: 'Låt dem äta bakelser!',
            answer: false,
            explanation: 'Inga belägg för att hon sa det.',
            points: 15,
            timeLimitSec: null,
          },
        ],
      });

      const t1 = manager.joinTeam(room.code, 'Lag Alfa');
      const t2 = manager.joinTeam(room.code, 'Lag Beta');

      const started = manager.hostAction(room.code, room.hostToken, { action: 'start' });
      expect(started.phase).toBe('true_false');
      expect(started.questionNumber).toBe(1);
      expect(started.totalQuestions).toBe(2);

      // Screen and team must NOT see the answer while active
      const screenActive = manager.getSnapshot(room.code, 'screen');
      expect(screenActive.activeTrueFalseRound?.answer).toBeUndefined();
      expect(screenActive.activeTrueFalseRound?.results).toBeUndefined();

      // Teams submit and can switch before lock
      manager.submitTrueFalseAnswer(room.code, t1.teamToken, false);
      manager.submitTrueFalseAnswer(room.code, t1.teamToken, true);
      manager.submitTrueFalseAnswer(room.code, t2.teamToken, false);

      // Pause blocks submissions; resume + add_time works
      fakeNow += 5_000;
      const paused = manager.hostAction(room.code, room.hostToken, { action: 'pause' });
      expect(paused.activeTrueFalseRound?.pausedRemainingMs).toBe(15_000);
      expect(() => manager.submitTrueFalseAnswer(room.code, t2.teamToken, true)).toThrow(/pausat/);

      const plus = manager.hostAction(room.code, room.hostToken, { action: 'add_time', seconds: 10 });
      expect(plus.activeTrueFalseRound?.pausedRemainingMs).toBe(25_000);

      const resumed = manager.hostAction(room.code, room.hostToken, { action: 'resume' });
      expect(resumed.activeTrueFalseRound?.pausedRemainingMs).toBeNull();
      expect(resumed.activeTrueFalseRound?.endsAt).toBe(fakeNow + 25_000);

      // Timer expiry locks already-submitted teams
      fakeNow += 26_000;
      expect(() => manager.submitTrueFalseAnswer(room.code, t2.teamToken, true)).toThrow(/Tiden har gått ut/);

      // Step 1: Show team answers -> screen sees choices, NOT answer, 0 points awarded yet
      manager.hostAction(room.code, room.hostToken, { action: 'reveal_true_false_answers' });
      const screenAnswers = manager.getSnapshot(room.code, 'screen');
      expect(screenAnswers.activeTrueFalseRound?.status).toBe('answers_revealed');
      expect(screenAnswers.activeTrueFalseRound?.answer).toBeUndefined();
      expect(screenAnswers.activeTrueFalseRound?.results).toHaveLength(2);
      expect(screenAnswers.activeTrueFalseRound?.results?.[0]?.correct).toBeUndefined();
      expect(screenAnswers.teams.every((t) => t.totalScore === 0)).toBe(true);

      // Step 2: Reveal answer -> scored once (replay stays idempotent)
      manager.hostAction(room.code, room.hostToken, { action: 'reveal_true_false_round' });
      const afterReveal = manager.hostAction(room.code, room.hostToken, { action: 'reveal_true_false_round' });
      expect(afterReveal.activeTrueFalseRound?.answer).toBe(true);
      expect(afterReveal.teams.find((t) => t.id === t1.teamId)?.totalScore).toBe(10);
      expect(afterReveal.teams.find((t) => t.id === t2.teamId)?.totalScore).toBe(0);

      // Standings after Q1
      const lb = manager.hostAction(room.code, room.hostToken, { action: 'show_leaderboard' });
      expect(lb.phase).toBe('leaderboard');
      expect(lb.unifiedRoundHistory).toHaveLength(1);
      expect(lb.unifiedRoundHistory?.[0]).toMatchObject({
        kind: 'true_false',
        answerSummary: 'Sant',
        solvedCount: 1,
        totalTeams: 2,
      });
      expect(lb.teams.find((t) => t.id === t1.teamId)?.roundOutcomes).toEqual(['solved']);
      expect(lb.teams.find((t) => t.id === t2.teamId)?.roundOutcomes).toEqual(['missed']);

      // Q2 (quote, no timer, 15p) -> lock -> direct reveal -> finish
      const q2 = manager.hostAction(room.code, room.hostToken, { action: 'next_round' });
      expect(q2.phase).toBe('true_false');
      expect(q2.activeTrueFalseRound?.style).toBe('quote');
      expect(q2.activeTrueFalseRound?.endsAt).toBeNull();

      manager.submitTrueFalseAnswer(room.code, t1.teamToken, false);
      manager.submitTrueFalseAnswer(room.code, t2.teamToken, false);
      manager.hostAction(room.code, room.hostToken, { action: 'lock_true_false_round' });
      expect(() => manager.submitTrueFalseAnswer(room.code, t1.teamToken, true)).toThrow(/låsta/);

      const afterQ2 = manager.hostAction(room.code, room.hostToken, { action: 'reveal_true_false_round' });
      expect(afterQ2.teams.find((t) => t.id === t1.teamId)?.totalScore).toBe(25);
      expect(afterQ2.teams.find((t) => t.id === t2.teamId)?.totalScore).toBe(15);

      const finished = manager.hostAction(room.code, room.hostToken, { action: 'show_leaderboard' });
      expect(finished.phase).toBe('finished');
      expect(finished.unifiedRoundHistory).toHaveLength(2);
      expect(finished.unifiedRoundHistory?.[1]?.answerSummary).toBe('Falskt');
      expect(finished.progression?.roundNumbers).toEqual([0, 1, 2]);
    } finally {
      manager.dispose();
      store.close();
    }
  });
});

describe('Question Pack API (/api/packs) & concurrent multi-room isolation', () => {
  it('serves built-in packs, saves/updates custom packs in SQLite, and isolates concurrent rooms', async () => {
    const store = new QuizStore(':memory:');
    const handler = createApiHandler(store, { writesPerHour: 0 });
    const server = http.createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      // 1. List built-in packs
      const listRes = await makeRequest(server, 'GET', '/api/packs');
      expect(listRes.status).toBe(200);
      const ids = listRes.body.builtin.map((p: any) => p.id);
      expect(ids).toContain('nyar-2026');
      expect(ids).toContain('musik-svenska-klassiker');
      expect(ids).toContain('helkvall-mix-mall');
      const mixSummary = listRes.body.builtin.find((p: any) => p.id === 'helkvall-mix-mall');
      expect(mixSummary.countsByKind.true_false).toBe(2);

      // 2. Create custom pack in SQLite & verify X-Pack-Token enforcement
      const createPack = await makeRequest(server, 'POST', '/api/packs', {
        name: 'Mitt Testbatteri',
        subtitle: 'En egen mix',
        description: '',
        items: [
          { id: 'c1', kind: 'confidence', prompt: 'Fråga 1', unit: 'st', answer: 42 },
        ],
      });
      expect(createPack.status).toBe(201);
      const packId = createPack.body.pack.id;
      const editToken = createPack.body.editToken;

      const badUpdate = await makeRequest(
        server,
        'PUT',
        `/api/packs/${packId}`,
        {
          name: 'Hackat',
          subtitle: '',
          description: '',
          items: [{ id: 'c1', kind: 'confidence', prompt: 'Fråga 1', unit: 'st', answer: 42 }],
        },
        { 'X-Pack-Token': 'wrong-token' }
      );
      expect(badUpdate.status).toBe(403);

      const goodUpdate = await makeRequest(
        server,
        'PUT',
        `/api/packs/${packId}`,
        {
          name: 'Uppdaterat Testbatteri',
          subtitle: '',
          description: '',
          items: [{ id: 'c1', kind: 'confidence', prompt: 'Fråga 1', unit: 'st', answer: 99 }],
        },
        { 'X-Pack-Token': editToken }
      );
      expect(goodUpdate.status).toBe(200);
      expect(goodUpdate.body.pack.name).toBe('Uppdaterat Testbatteri');

      // 3. Spin up two concurrent rooms from different packs
      const roomA = await makeRequest(server, 'POST', '/api/live/rooms', { packId: 'nyar-2026' });
      const roomB = await makeRequest(server, 'POST', '/api/live/rooms', { packId });
      expect(roomA.status).toBe(201);
      expect(roomB.status).toBe(201);
      expect(roomA.body.code).not.toBe(roomB.body.code);

      const teamA = await makeRequest(server, 'POST', `/api/live/rooms/${roomA.body.code}/join`, { name: 'Lag A' });
      const teamB = await makeRequest(server, 'POST', `/api/live/rooms/${roomB.body.code}/join`, { name: 'Lag B' });

      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${roomA.body.code}/host/action`,
        { action: 'start' },
        { 'X-Live-Token': roomA.body.hostToken }
      );
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${roomB.body.code}/host/action`,
        { action: 'start' },
        { 'X-Live-Token': roomB.body.hostToken }
      );

      // Room A starts on intro; Room B starts directly on confidence
      const stateA = await makeRequest(server, 'GET', `/api/live/rooms/${roomA.body.code}/state?role=screen`);
      const stateB = await makeRequest(server, 'GET', `/api/live/rooms/${roomB.body.code}/state?role=screen`);
      expect(stateA.body.phase).toBe('intro');
      expect(stateB.body.phase).toBe('confidence');

      // Cross-room answer is rejected
      const cross = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${roomB.body.code}/team/confidence-answer`,
        { value: 99, marginPct: 0 },
        { 'X-Live-Token': teamA.body.teamToken }
      );
      expect(cross.status).toBe(401);

      // Own-room answer succeeds
      const okAns = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${roomB.body.code}/team/confidence-answer`,
        { value: 99, marginPct: 0 },
        { 'X-Live-Token': teamB.body.teamToken }
      );
      expect(okAns.status).toBe(200);

      // 4. Create & run a True/False pack end-to-end via HTTP API
      const createTfPack = await makeRequest(server, 'POST', '/api/packs', {
        name: 'Sant eller falskt API-test',
        subtitle: 'Snabbrunda',
        description: '',
        items: [
          {
            id: 'tf-api-1',
            kind: 'true_false',
            style: 'quote',
            statement: 'Veni, vidi, vici.',
            attribution: 'Julius Caesar',
            answer: true,
            points: 12,
            timeLimitSec: 20,
          },
        ],
      });
      expect(createTfPack.status).toBe(201);
      const tfRoom = await makeRequest(server, 'POST', '/api/live/rooms', {
        packId: createTfPack.body.pack.id,
      });
      expect(tfRoom.status).toBe(201);
      const tfTeam = await makeRequest(server, 'POST', `/api/live/rooms/${tfRoom.body.code}/join`, {
        name: 'Citatmästarna',
      });
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${tfRoom.body.code}/host/action`,
        { action: 'start' },
        { 'X-Live-Token': tfRoom.body.hostToken }
      );
      const tfAns = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${tfRoom.body.code}/team/true-false-answer`,
        { choice: true },
        { 'X-Live-Token': tfTeam.body.teamToken }
      );
      expect(tfAns.status).toBe(200);
      expect(tfAns.body.activeTrueFalseRound.mySubmission.choice).toBe(true);
      expect(tfAns.body.activeTrueFalseRound.answer).toBeUndefined();

      const tfReveal = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${tfRoom.body.code}/host/action`,
        { action: 'reveal_true_false_round' },
        { 'X-Live-Token': tfRoom.body.hostToken }
      );
      expect(tfReveal.status).toBe(200);
      expect(tfReveal.body.teams[0].totalScore).toBe(12);
    } finally {
      handler.dispose();
      server.close();
      store.close();
    }
  });

  it('keeps unified standings/history spoiler-free after intros + first Geo question, supports skip/finish, and runs music countdown in mixed rooms', async () => {
    const store = new QuizStore(':memory:');
    let fakeNow = 1_700_000_000_000;
    const personTiers = new Map<string, string>([
      ['Q1', 'easy'],
      ['Q2', 'standard'],
      ['Q3', 'easy'],
    ]);
    const manager = new LiveRoomManager(store, {
      personTiers,
      now: () => fakeNow,
      geoReadyCountdownMs: 0,
      musicCountdownGraceMs: 10,
    });

    try {
      const room = manager.createRoom({
        name: 'Italienquiz',
        items: [
          { id: 'intro-w', kind: 'intro', introFor: 'quiz', title: 'Välkommen', body: 'Hej' },
          { id: 'intro-g', kind: 'intro', introFor: 'geo', title: 'Livslinjen', body: 'Karta' },
          { id: 'g1', kind: 'geo', personId: 'Q1', roundDurationSeconds: 120 },
          { id: 'g2', kind: 'geo', personId: 'Q2', roundDurationSeconds: 120 },
          { id: 'g3', kind: 'geo', personId: 'Q3', roundDurationSeconds: 120 },
          { id: 'm1', kind: 'music', title: 'Volare', artist: 'Domenico Modugno' },
        ],
      });

      const t1 = manager.joinTeam(room.code, 'Jolly Fox');
      const t2 = manager.joinTeam(room.code, 'Lucky Dragon');

      // Start -> intro-w -> intro-g -> g1
      manager.hostAction(room.code, room.hostToken, { action: 'start' });
      manager.hostAction(room.code, room.hostToken, { action: 'next_round' });
      manager.hostAction(room.code, room.hostToken, { action: 'next_round' });

      // Jolly Fox solves Q1 after 10s
      fakeNow += 10_000;
      manager.submitGuess(room.code, t1.teamToken, 'Q1');
      manager.hostAction(room.code, room.hostToken, { action: 'end_round' });
      const lb = manager.hostAction(room.code, room.hostToken, { action: 'show_leaderboard' });

      // Standings must show ONLY 1 played question (no intro dots, no unplayed Q2/Q3 spoiler!)
      expect(lb.roundHistory).toBeUndefined();
      expect(lb.questionNumber).toBe(1);
      expect(lb.totalQuestions).toBe(4);
      expect(lb.hasMoreQuestions).toBe(true);
      expect(lb.unifiedRoundHistory).toHaveLength(1);
      expect(lb.unifiedRoundHistory?.[0]?.personId).toBe('Q1');
      expect(lb.unifiedRoundHistory?.[0]?.solvedCount).toBe(1);
      expect(lb.unifiedRoundHistory?.[0]?.fastestTeamName).toBe('Jolly Fox');
      expect(lb.unifiedRoundHistory?.[0]?.fastestSolveMs).toBe(10_000);
      expect(lb.highlights?.fastestSolve?.roundIndex).toBe(0);
      expect(lb.highlights?.fastestSolve?.personId).toBe('Q1');
      expect(lb.teams.find((t) => t.id === t1.teamId)?.roundOutcomes).toEqual(['solved']);
      expect(lb.teams.find((t) => t.id === t2.teamId)?.roundOutcomes).toEqual(['missed']);
      expect(lb.teams.find((t) => t.id === t1.teamId)?.lastRoundSolved).toBe(true);

      // Next -> g2, skip_geo_round should succeed and advance to g3 with totalQuestions = 3
      const g2Snap = manager.hostAction(room.code, room.hostToken, { action: 'next_round' });
      expect(g2Snap.currentItemId).toBe('g2');
      const afterSkip = manager.hostAction(room.code, room.hostToken, { action: 'skip_geo_round' });
      expect(afterSkip.currentItemId).toBe('g3');
      expect(afterSkip.totalQuestions).toBe(3);

      // finish_geo_quiz from active g3 ends the unified room cleanly preserving completed g1
      const finished = manager.hostAction(room.code, room.hostToken, { action: 'finish_geo_quiz' });
      expect(finished.phase).toBe('finished');
      expect(finished.unifiedRoundHistory).toHaveLength(1);
      expect(finished.totalQuestions).toBe(1);

      // Verify music countdown works in a mixed unified room
      const room2 = manager.createRoom({
        name: 'Mix Musik',
        items: [
          { id: 'c1', kind: 'confidence', prompt: 'Hur många?', unit: 'st', answer: 10 },
          { id: 'm1', kind: 'music', title: 'Test', artist: 'Artist' },
        ],
      });
      manager.joinTeam(room2.code, 'Team M');
      manager.hostAction(room2.code, room2.hostToken, { action: 'start' });
      manager.hostAction(room2.code, room2.hostToken, { action: 'start_item', itemIndex: 1 });
      const cdSnap = manager.hostAction(room2.code, room2.hostToken, {
        action: 'start_music_countdown',
        seconds: 10,
      });
      expect(cdSnap.phase).toBe('music_part1');
      expect(cdSnap.roundEndsAt).not.toBeNull();
      const plusSnap = manager.hostAction(room2.code, room2.hostToken, {
        action: 'add_time',
        seconds: 5,
      });
      expect(plusSnap.roundEndsAt).toBe((cdSnap.roundEndsAt ?? 0) + 5000);
    } finally {
      manager.dispose();
      store.close();
    }
  });
});

describe('Testfråga (0-point practice rounds)', () => {
  it('excludes isTest items from totalScore, solvedCount, roundOutcomes, and history in unified packs', () => {
    const store = new QuizStore(':memory:');
    const manager = new LiveRoomManager(store, { now: () => 1_700_000_000_000 });
    try {
      const room = manager.createRoom({
        name: 'Testfråga Mix',
        items: [
          { id: 'tf-test', kind: 'true_false', statement: 'En vecka har 7 dagar.', answer: true, points: 10, isTest: true },
          { id: 'tf-real', kind: 'true_false', statement: 'Sveriges huvudstad är Stockholm.', answer: true, points: 10 },
        ],
      });
      expect(room.totalRounds).toBe(1);
      const team = manager.joinTeam(room.code, 'Övningslag');

      // Start item 0 (test question)
      const activeTest = manager.hostAction(room.code, room.hostToken, { action: 'start' });
      expect(activeTest.currentRoundIsTest).toBe(true);
      expect(activeTest.questionNumber).toBe(0);
      expect(activeTest.totalQuestions).toBe(1);
      expect(activeTest.totalTestQuestions).toBe(1);

      manager.submitTrueFalseAnswer(room.code, team.teamToken, true);
      const revealedTest = manager.hostAction(room.code, room.hostToken, { action: 'reveal_true_false_round' });
      // Example points shown in round result, 0 real points in standings
      expect(revealedTest.activeTrueFalseRound?.results?.[0]?.points).toBe(10);
      expect(revealedTest.teams[0]?.totalScore).toBe(0);
      expect(revealedTest.teams[0]?.solvedCount).toBe(0);

      const lbAfterTest = manager.hostAction(room.code, room.hostToken, { action: 'show_leaderboard' });
      expect(lbAfterTest.unifiedRoundHistory).toHaveLength(0);
      expect(lbAfterTest.teams[0]?.roundOutcomes).toEqual([]);
      expect(lbAfterTest.teams[0]?.lastRoundScore).toBeUndefined();

      // toggle_test_round rejects completed question (item 0), succeeds on unplayed (item 1)
      expect(() =>
        manager.hostAction(room.code, room.hostToken, { action: 'toggle_test_round', itemIndex: 0 })
      ).toThrow();
      const toggled = manager.hostAction(room.code, room.hostToken, { action: 'toggle_test_round', itemIndex: 1 });
      expect(toggled.hostPlaylist?.[1]?.isTest).toBe(true);
      const untoggled = manager.hostAction(room.code, room.hostToken, { action: 'toggle_test_round', itemIndex: 1 });
      expect(untoggled.hostPlaylist?.[1]?.isTest).toBeUndefined();

      // Real question #1 scores normally
      const activeReal = manager.hostAction(room.code, room.hostToken, { action: 'next_round' });
      expect(activeReal.currentRoundIsTest).toBeUndefined();
      expect(activeReal.questionNumber).toBe(1);
      expect(activeReal.totalQuestions).toBe(1);

      manager.submitTrueFalseAnswer(room.code, team.teamToken, true);
      const revealedReal = manager.hostAction(room.code, room.hostToken, { action: 'reveal_true_false_round' });
      expect(revealedReal.teams[0]?.totalScore).toBe(10);
      expect(revealedReal.teams[0]?.solvedCount).toBe(1);

      const finalLb = manager.hostAction(room.code, room.hostToken, { action: 'show_leaderboard' });
      expect(finalLb.phase).toBe('finished');
      expect(finalLb.unifiedRoundHistory).toHaveLength(1);
      expect(finalLb.unifiedRoundHistory?.[0]?.itemId).toBe('tf-real');
      expect(finalLb.teams[0]?.roundOutcomes).toEqual(['solved']);
    } finally {
      manager.dispose();
      store.close();
    }
  });

  it('excludes testRoundIndices from standalone geo scoring and history, and supports toggle_test_round', () => {
    const store = new QuizStore(':memory:');
    const manager = new LiveRoomManager(store, { now: () => 1_700_000_000_000, geoReadyCountdownMs: 0 });
    try {
      const room = manager.createRoom({
        name: 'Geo Testfråga',
        personIds: ['Q937', 'Q42'],
        testRoundIndices: [0],
      });
      expect(room.totalRounds).toBe(1);
      const team = manager.joinTeam(room.code, 'Kartlag');

      // Round 0 is test
      const r0 = manager.hostAction(room.code, room.hostToken, { action: 'start' });
      expect(r0.currentRoundIsTest).toBe(true);
      expect(r0.questionNumber).toBe(0);
      expect(r0.totalQuestions).toBe(1);
      expect(r0.totalTestQuestions).toBe(1);
      expect(r0.hostTestRoundIndices).toEqual([0]);

      manager.submitGuess(room.code, team.teamToken, 'Q937');
      const reveal0 = manager.hostAction(room.code, room.hostToken, { action: 'end_round' });
      expect(reveal0.teams[0]?.totalScore).toBe(0);
      expect(reveal0.teams[0]?.solvedCount).toBe(0);
      expect(reveal0.teams[0]?.lastRoundScore).toBeUndefined();

      const lb0 = manager.hostAction(room.code, room.hostToken, { action: 'show_leaderboard' });
      expect(lb0.roundHistory).toHaveLength(0);
      expect(lb0.teams[0]?.roundOutcomes).toEqual([]);

      // Toggle round 1 on & off
      const toggled = manager.hostAction(room.code, room.hostToken, { action: 'toggle_test_round', roundIndex: 1 });
      expect(toggled.hostTestRoundIndices).toEqual([0, 1]);
      const untoggled = manager.hostAction(room.code, room.hostToken, { action: 'toggle_test_round', roundIndex: 1 });
      expect(untoggled.hostTestRoundIndices).toEqual([0]);

      // Round 1 is real question 1/1
      const r1 = manager.hostAction(room.code, room.hostToken, { action: 'next_round' });
      expect(r1.currentRoundIsTest).toBeUndefined();
      expect(r1.questionNumber).toBe(1);
      expect(r1.totalQuestions).toBe(1);

      manager.submitGuess(room.code, team.teamToken, 'Q42');
      const reveal1 = manager.hostAction(room.code, room.hostToken, { action: 'end_round' });
      expect(reveal1.teams[0]?.totalScore).toBeGreaterThan(0);
      expect(reveal1.teams[0]?.solvedCount).toBe(1);

      const finalLb = manager.hostAction(room.code, room.hostToken, { action: 'show_leaderboard' });
      expect(finalLb.roundHistory).toHaveLength(1);
      expect(finalLb.roundHistory?.[0]?.personId).toBe('Q42');
    } finally {
      manager.dispose();
      store.close();
    }
  });

  it('excludes isTest tracks from standalone music scoring and history', () => {
    const store = new QuizStore(':memory:');
    const manager = new LiveRoomManager(store, { now: () => 1_700_000_000_000 });
    try {
      const room = manager.createRoom({
        name: 'Musik Testlåt',
        mode: 'music',
        musicTracks: [
          { id: 't-test', title: 'Testlåt', artist: 'Testartist', isTest: true },
          { id: 't-real', title: 'Riktig låt', artist: 'Riktig artist' },
        ],
      });
      expect(room.totalRounds).toBe(1);
      const team = manager.joinTeam(room.code, 'Musiklag');

      // Track 0 is test
      const t0 = manager.hostAction(room.code, room.hostToken, { action: 'start' });
      expect(t0.currentRoundIsTest).toBe(true);
      expect(t0.questionNumber).toBe(0);
      expect(t0.totalQuestions).toBe(1);
      expect(t0.totalTestQuestions).toBe(1);

      manager.submitMusicAnswer(room.code, team.teamToken, { artist: 'Testartist', title: 'Testlåt' });
      manager.hostAction(room.code, room.hostToken, { action: 'lock_music_round' });
      const reveal0 = manager.hostAction(room.code, room.hostToken, { action: 'reveal_music_round' });
      expect(reveal0.teams[0]?.totalScore).toBe(0);
      expect(reveal0.teams[0]?.solvedCount).toBe(0);
      expect(reveal0.musicGradingTeams?.[0]?.totalScore).toBeGreaterThan(0);

      const lb0 = manager.hostAction(room.code, room.hostToken, { action: 'show_leaderboard' });
      expect(lb0.musicRoundHistory).toHaveLength(0);

      // Track 1 is real
      const t1 = manager.hostAction(room.code, room.hostToken, { action: 'next_round' });
      expect(t1.currentRoundIsTest).toBeUndefined();
      expect(t1.questionNumber).toBe(1);
      expect(t1.totalQuestions).toBe(1);

      manager.submitMusicAnswer(room.code, team.teamToken, { artist: 'Riktig artist', title: 'Riktig låt' });
      manager.hostAction(room.code, room.hostToken, { action: 'lock_music_round' });
      const reveal1 = manager.hostAction(room.code, room.hostToken, { action: 'reveal_music_round' });
      expect(reveal1.teams[0]?.totalScore).toBeGreaterThan(0);
      expect(reveal1.teams[0]?.solvedCount).toBe(1);

      const finalLb = manager.hostAction(room.code, room.hostToken, { action: 'show_leaderboard' });
      expect(finalLb.musicRoundHistory).toHaveLength(1);
      expect(finalLb.musicRoundHistory?.[0]?.trackId).toBe('t-real');
    } finally {
      manager.dispose();
      store.close();
    }
  });

  it('provides valid Jesus-themed sample test questions across all 6 mechanics', () => {
    const tf = createSampleTestItem('true_false', 'sv');
    const conf = createSampleTestItem('confidence', 'sv');
    const portrait = createSampleTestItem('portrait', 'sv');
    const match = createSampleTestItem('match', 'sv');
    const music = createSampleTestItem('music', 'sv');
    const geo = createSampleTestItem('geo', 'sv');

    for (const s of [tf, conf, portrait, match, music, geo]) {
      expect(s.isTest).toBe(true);
    }

    if (tf.kind === 'true_false') {
      expect(tf.statement).toContain('Jesus');
      expect(tf.answer).toBe(true);
    }
    if (conf.kind === 'confidence') {
      expect(conf.prompt).toContain('Jesus');
      expect(conf.answer).toBe(12);
    }
    if (portrait.kind === 'portrait') {
      expect(portrait.personId).toBe('Q302');
      expect(portrait.name).toBe('Jesus');
    }
    if (match.kind === 'match') {
      expect(match.pairs.map((p) => [p.name, p.workLabel])).toEqual([
        ['Jesus', 'Nya testamentet'],
        ['Leonardo DiCaprio', 'Titanic'],
        ['Freddie Mercury', 'Bohemian Rhapsody'],
      ]);
      expect(match.distractors?.map((d) => d.workLabel)).toEqual([
        'Terminator',
        'All I Want for Christmas',
      ]);
    }
    if (music.kind === 'music') {
      expect(music.title).toBe('Personal Jesus');
      expect(music.artist).toBe('Depeche Mode');
    }
    if (geo.kind === 'geo') {
      expect(geo.personId).toBe('Q302');
    }

    const validated = validateQuizItems([tf, conf, portrait, match, music, geo]);
    expect(validated.ok).toBe(true);
  });
});

describe('Drag-and-drop reorderListByInsertIndex', () => {
  it('moves items down, up, to ends, and preserves order on no-op or invalid indices', () => {
    const list = ['A', 'B', 'C', 'D', 'E'];
    // Move A (0) to before D (insert 3) -> ['B', 'C', 'A', 'D', 'E']
    expect(reorderListByInsertIndex(list, 0, 3)).toEqual(['B', 'C', 'A', 'D', 'E']);
    // Move A (0) to end (insert 5) -> ['B', 'C', 'D', 'E', 'A']
    expect(reorderListByInsertIndex(list, 0, 5)).toEqual(['B', 'C', 'D', 'E', 'A']);
    // Move E (4) to start (insert 0) -> ['E', 'A', 'B', 'C', 'D']
    expect(reorderListByInsertIndex(list, 4, 0)).toEqual(['E', 'A', 'B', 'C', 'D']);
    // Move D (3) to before B (insert 1) -> ['A', 'D', 'B', 'C', 'E']
    expect(reorderListByInsertIndex(list, 3, 1)).toEqual(['A', 'D', 'B', 'C', 'E']);
    // No-op when dropping at own slot or immediately after own slot
    expect(reorderListByInsertIndex(list, 2, 2)).toEqual(list);
    expect(reorderListByInsertIndex(list, 2, 3)).toEqual(list);
    // Invalid indices return unchanged copy
    expect(reorderListByInsertIndex(list, -1, 2)).toEqual(list);
    expect(reorderListByInsertIndex(list, 2, 99)).toEqual(list);
    // Does not mutate original array
    expect(list).toEqual(['A', 'B', 'C', 'D', 'E']);
  });
});

describe('Intro backgroundUrl validation & /api/media image uploads', () => {
  it('preserves valid https and /api/media backgroundUrl and strips invalid schemes', () => {
    const res = validateQuizItems([
      { id: 'i1', kind: 'intro', introFor: 'quiz', title: 'Välkommen', body: 'Hej', backgroundUrl: 'https://example.com/bg.jpg' },
      { id: 'i2', kind: 'intro', introFor: 'music', title: 'Musik', body: '', backgroundUrl: '/api/media/0123456789abcdef01234567.png' },
      { id: 'i3', kind: 'intro', introFor: 'geo', title: 'Geo', body: '', backgroundUrl: 'javascript:alert(1)' },
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value[0]?.kind === 'intro' && res.value[0].backgroundUrl).toBe('https://example.com/bg.jpg');
    expect(res.value[1]?.kind === 'intro' && res.value[1].backgroundUrl).toBe('/api/media/0123456789abcdef01234567.png');
    expect(res.value[2]?.kind === 'intro' && res.value[2].backgroundUrl).toBeUndefined();
  });

  it('accepts valid PNG uploads via POST /api/media, serves them back, and rejects SVG/invalid files & traversal', async () => {
    const store = new QuizStore(':memory:');
    const tempDir = mkdtempSync(join(tmpdir(), 'quiz-media-test-'));
    const handler = createApiHandler(store, { writesPerHour: 0, mediaDir: tempDir });
    const server = http.createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    const sendRaw = (method: string, path: string, body?: Buffer, contentType?: string) =>
      new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
        const addr = server.address() as AddressInfo;
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: addr.port,
            path,
            method,
            headers: body
              ? {
                  'Content-Type': contentType ?? 'application/octet-stream',
                  'Content-Length': body.length,
                }
              : undefined,
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c) => chunks.push(c as Buffer));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
          }
        );
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
      });

    try {
      // Minimal valid PNG header + dummy bytes
      const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
      const uploadRes = await sendRaw('POST', '/api/media', pngBuf, 'image/png');
      expect(uploadRes.status).toBe(201);
      const parsed = JSON.parse(uploadRes.body.toString('utf8')) as { url: string; mime: string };
      expect(parsed.url).toMatch(/^\/api\/media\/[a-f0-9]{24}\.png$/);
      expect(parsed.mime).toBe('image/png');

      const fetchRes = await sendRaw('GET', parsed.url);
      expect(fetchRes.status).toBe(200);
      expect(fetchRes.headers['content-type']).toBe('image/png');
      expect(fetchRes.body.equals(pngBuf)).toBe(true);

      // SVG / plain text must be rejected with 415
      const svgRes = await sendRaw('POST', '/api/media', Buffer.from('<svg></svg>'), 'image/svg+xml');
      expect(svgRes.status).toBe(415);

      // Path traversal / invalid filenames must 404
      const travRes = await sendRaw('GET', '/api/media/..%2Fpackage.json');
      expect(travRes.status).toBe(404);
    } finally {
      server.close();
      handler.dispose();
      store.close();
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('getUrgentCountdownSeconds (final 10s red edge pulse)', () => {
  const baseSnap = (overrides: Partial<LiveRoomSnapshot> = {}): LiveRoomSnapshot => ({
    code: 'ABCD',
    name: 'Test',
    phase: 'lobby',
    role: 'screen',
    serverNow: 100_000,
    roundIndex: 0,
    totalRounds: 1,
    roundDurationSeconds: 60,
    roundStartedAt: 90_000,
    roundEndsAt: null,
    pausedAt: null,
    remainingMs: 0,
    autoEndAt: null,
    currentPersonId: null,
    currentPersonIsLiving: false,
    teams: [],
    ...overrides,
  });

  it('handles confidence, match, and true_false boundaries, expiry, and pause', () => {
    const now = 100_000;
    expect(
      getUrgentCountdownSeconds(
        baseSnap({
          phase: 'confidence',
          activeConfidenceRound: {
            questionId: 'c1',
            prompt: '?',
            unit: 'st',
            status: 'answering',
            startedAt: 80_000,
            endsAt: now + 10_500,
            revealNonce: 0,
            revealAnswerAt: null,
            answeredTeamIds: [],
          },
        }),
        now
      )
    ).toBeNull();
    expect(
      getUrgentCountdownSeconds(
        baseSnap({
          phase: 'match',
          activeMatchRound: {
            setId: 'm1',
            title: 'M',
            subtitle: '',
            status: 'answering',
            startedAt: 80_000,
            endsAt: now + 9_500,
            revealNonce: 0,
            revealAnswerAt: null,
            pairCount: 2,
            workCount: 3,
            portraits: [],
            works: [],
            answeredTeamIds: [],
          },
        }),
        now
      )
    ).toBe(10);
    expect(
      getUrgentCountdownSeconds(
        baseSnap({
          phase: 'true_false',
          activeTrueFalseRound: {
            questionId: 'tf1',
            statement: '?',
            style: 'statement',
            points: 10,
            status: 'answering',
            startedAt: 80_000,
            endsAt: now + 500,
            revealNonce: 0,
            revealAnswerAt: null,
            answeredTeamIds: [],
          },
        }),
        now
      )
    ).toBe(1);
    expect(
      getUrgentCountdownSeconds(
        baseSnap({
          phase: 'true_false',
          activeTrueFalseRound: {
            questionId: 'tf1',
            statement: '?',
            style: 'statement',
            points: 10,
            status: 'answering',
            startedAt: 80_000,
            endsAt: now,
            revealNonce: 0,
            revealAnswerAt: null,
            answeredTeamIds: [],
          },
        }),
        now
      )
    ).toBeNull();
    expect(
      getUrgentCountdownSeconds(
        baseSnap({
          phase: 'true_false',
          activeTrueFalseRound: {
            questionId: 'tf1',
            statement: '?',
            style: 'statement',
            points: 10,
            status: 'answering',
            startedAt: 80_000,
            endsAt: now + 5_000,
            pausedRemainingMs: 5_000,
            revealNonce: 0,
            revealAnswerAt: null,
            answeredTeamIds: [],
          },
        }),
        now
      )
    ).toBeNull();
  });

  it('pulses portrait on every step (1, 2, and 3), and handles music and geo (skips solved team)', () => {
    const now = 100_000;
    const portraitBase = {
      questionId: 'p1',
      imageUrl: 'https://example.com/a.jpg',
      status: 'active' as const,
      stepDurationSec: 15,
      stepEndsAt: now + 5_000,
      pausedRemainingMs: null,
      visibleClues: ['c1'],
      startedAt: 80_000,
      answeredTeams: [],
    };
    expect(getUrgentCountdownSeconds(baseSnap({ phase: 'portrait', activePortraitRound: { ...portraitBase, step: 1 } }), now)).toBe(5);
    expect(getUrgentCountdownSeconds(baseSnap({ phase: 'portrait', activePortraitRound: { ...portraitBase, step: 2 } }), now)).toBe(5);
    expect(getUrgentCountdownSeconds(baseSnap({ phase: 'portrait', activePortraitRound: { ...portraitBase, step: 1, stepEndsAt: now + 12_000 } }), now)).toBeNull();
    expect(getUrgentCountdownSeconds(baseSnap({ phase: 'portrait', activePortraitRound: { ...portraitBase, step: 3, stepEndsAt: now + 8_200 } }), now)).toBe(9);
    expect(getUrgentCountdownSeconds(baseSnap({ phase: 'portrait', activePortraitRound: { ...portraitBase, step: 2, status: 'locked' } }), now)).toBeNull();
    expect(getUrgentCountdownSeconds(baseSnap({ phase: 'portrait', activePortraitRound: { ...portraitBase, step: 2, pausedRemainingMs: 5_000 } }), now)).toBeNull();

    expect(getUrgentCountdownSeconds(baseSnap({ phase: 'music_part1', roundEndsAt: now + 6_000 }), now)).toBe(6);
    expect(getUrgentCountdownSeconds(baseSnap({ phase: 'question', roundEndsAt: now + 7_000 }), now)).toBe(7);
      expect(
        getUrgentCountdownSeconds(
          baseSnap({
            phase: 'question',
            role: 'team',
            roundEndsAt: now + 7_000,
            selfTeam: {
              id: 't1',
              name: 'A',
              color: '#fff',
              pin: '1234',
              totalScore: 20,
              solvedCount: 1,
              rank: 1,
              prevRank: null,
              currentRound: {
                status: 'solved',
                purchasedClues: [],
                wrongGuessIds: [],
                baseScore: 20,
                timeBonus: 0,
                roundScore: 20,
                solveMs: 5000,
              },
              history: [],
            },
          }),
          now
        )
      ).toBeNull();
  });

  it('uses brisk, ordered reveal timings for confidence number line', () => {
    const t = getConfidenceRevealTimings(6, 6, false);
    expect(t.firstDotMs).toBeLessThan(t.firstGrowthMs);
    expect(t.firstGrowthMs).toBeLessThanOrEqual(t.answerLineMs);
    expect(t.answerLineMs).toBeLessThan(t.scorePopMs);
    expect(t.scorePopMs).toBeLessThan(7000);
  });
});
