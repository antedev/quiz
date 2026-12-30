import { describe, expect, it } from 'vitest';
import http from 'node:http';
import {
  FIRST_SOLVE_BONUS,
  computeLiveRoundScore,
  isValidRoomCode,
  normalizeRoomCode,
  sortLiveStandings,
  type LiveRoomSnapshot,
} from '../../../shared/liveRoom.ts';
import { parseLiveRoute } from '../liveClient.ts';
import { QuizStore } from '../../../server/db.ts';
import { createApiHandler } from '../../../server/index.ts';
import { LiveRoomManager } from '../../../server/liveRooms.ts';

function makeRequest(
  server: http.Server,
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as { port: number };
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request(
      {
        host: '127.0.0.1',
        port: addr.port,
        method,
        path,
        headers: {
          ...(payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': String(Buffer.byteLength(payload)),
              }
            : {}),
          ...(headers ?? {}),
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

function openSseReader(
  server: http.Server,
  path: string
): {
  events: LiveRoomSnapshot[];
  waitFor: (pred: (s: LiveRoomSnapshot) => boolean, timeoutMs?: number) => Promise<LiveRoomSnapshot>;
  close: () => void;
} {
  const addr = server.address() as { port: number };
  const events: LiveRoomSnapshot[] = [];
  const waiters: Array<{ pred: (s: LiveRoomSnapshot) => boolean; resolve: (s: LiveRoomSnapshot) => void }> = [];
  let buffer = '';

  const req = http.request(
    {
      host: '127.0.0.1',
      port: addr.port,
      method: 'GET',
      path,
    },
    (res) => {
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        buffer += chunk;
        let idx: number;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          for (const line of frame.split('\n')) {
            if (line.startsWith('data: ')) {
              const snap = JSON.parse(line.slice(6)) as LiveRoomSnapshot;
              events.push(snap);
              for (let i = waiters.length - 1; i >= 0; i--) {
                const w = waiters[i]!;
                if (w.pred(snap)) {
                  waiters.splice(i, 1);
                  w.resolve(snap);
                }
              }
            }
          }
        }
      });
    }
  );
  req.on('error', () => {});
  req.end();

  return {
    events,
    waitFor: (pred, timeoutMs = 2000) => {
      const existing = events.find(pred);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for SSE event')), timeoutMs);
        waiters.push({
          pred,
          resolve: (s) => {
            clearTimeout(timer);
            resolve(s);
          },
        });
      });
    },
    close: () => {
      try {
        req.destroy();
      } catch {}
    },
  };
}

describe('shared liveRoom helpers', () => {
  it('normalizes and validates room codes', () => {
    expect(normalizeRoomCode(' k7-m4 ')).toBe('K7M4');
    expect(isValidRoomCode('K7M4')).toBe(true);
    expect(isValidRoomCode('K7M4AB')).toBe(true);
    expect(isValidRoomCode('O1IL')).toBe(false); // ambiguous chars O, 1, I, L excluded
    expect(isValidRoomCode('AB')).toBe(false);
  });

  it('computes first-solve bonus and combined round score', () => {
    expect(FIRST_SOLVE_BONUS).toBe(2);

    // Easy (16) - profile (2) = 14 base + 2 first-solve = 16
    expect(computeLiveRoundScore('easy', ['profile'], 0, true)).toEqual({
      baseScore: 14,
      timeBonus: 2,
      totalScore: 16,
    });

    // Standard (20) - profile (2) - 1 wrong (2) = 16 base + 0 (not first) = 16
    expect(computeLiveRoundScore('standard', ['profile'], 1, false)).toEqual({
      baseScore: 16,
      timeBonus: 0,
      totalScore: 16,
    });

    // Base score floors at 2, first-solve bonus adds on top
    expect(computeLiveRoundScore('standard', ['profile', 'occupation', 'initials', 'wikiSummary', 'portrait'], 5, true)).toEqual({
      baseScore: 2,
      timeBonus: 2,
      totalScore: 4,
    });
  });

  it('sorts standings by totalScore DESC, solvedCount DESC, totalSolveMs ASC, joinedAt ASC', () => {
    const sorted = sortLiveStandings([
      { id: 'slow', totalScore: 1000, solvedCount: 1, totalSolveMs: 12000, joinedAt: 100 },
      { id: 'fast', totalScore: 1000, solvedCount: 1, totalSolveMs: 5000, joinedAt: 200 },
      { id: 'top', totalScore: 1500, solvedCount: 2, totalSolveMs: 25000, joinedAt: 300 },
    ]);
    expect(sorted.map((t) => t.id)).toEqual(['top', 'fast', 'slow']);
  });
});

describe('liveClient route parsing', () => {
  it('parses /live routes and leaves non-live paths null', () => {
    expect(parseLiveRoute('/live')).toEqual({ view: 'join' });
    expect(parseLiveRoute('/live/')).toEqual({ view: 'join' });
    expect(parseLiveRoute('/live/control')).toEqual({ view: 'control', presetQuizId: null, presetPackId: null });
    expect(parseLiveRoute('/live/control/', '?quiz=abc12345')).toEqual({
      view: 'control',
      presetQuizId: 'abc12345',
      presetPackId: null,
    });
    expect(parseLiveRoute('/live/control', '?pack=nyar-2026')).toEqual({
      view: 'control',
      presetQuizId: null,
      presetPackId: 'nyar-2026',
    });
    expect(parseLiveRoute('/live/k7m4')).toEqual({ view: 'team', code: 'K7M4' });
    expect(parseLiveRoute('/live/K7M4/screen')).toEqual({ view: 'screen', code: 'K7M4' });
    expect(parseLiveRoute('/live/k7m4/host', '?token=tok123')).toEqual({
      view: 'host',
      code: 'K7M4',
      tokenFromUrl: 'tok123',
    });
    expect(parseLiveRoute('/live/1010')).toEqual({ view: 'invalid', rawCode: '1010' });
    expect(parseLiveRoute('/live/TOOLONG99')).toEqual({ view: 'invalid', rawCode: 'TOOLONG99' });
    expect(parseLiveRoute('/live/K7M4/badsub')).toEqual({ view: 'invalid', rawCode: 'K7M4' });
    expect(parseLiveRoute('/')).toBeNull();
    expect(parseLiveRoute('/q/abc12345')).toBeNull();
  });
});

describe('LiveRoomManager + HTTP/SSE API integration', () => {
  it('runs full multiplayer lifecycle with role-scoped SSE, living free clue, auto-end, pause/resume, claim, and persistence', async () => {
    let fakeNow = 1_000_000;
    const store = new QuizStore(':memory:');
    const personTiers = new Map([
      ['Q762', 'standard'], // deceased
      ['Q22686', 'hard'], // living
      ['Q937', 'standard'], // guess distractor
    ]);

    const handler = createApiHandler(store, {
      personTiers,
      writesPerHour: 0,
      now: () => fakeNow,
      autoEndDelayMs: 40,
      geoReadyCountdownMs: 0,
    });
    const server = http.createServer(handler);
    await new Promise<void>((res) => server.listen(0, res));

    const readers: Array<{ close: () => void }> = [];

    try {
      // 1. Create live room with 2 questions (second is living)
      const createRes = await makeRequest(server, 'POST', '/api/live/rooms', {
        name: 'Friday Quiz Night',
        personIds: ['Q762', 'Q22686'],
        livingPersonIds: ['Q22686'],
        roundDurationSeconds: 120,
      });
      expect(createRes.status).toBe(201);
      const { code, hostToken } = createRes.body;
      expect(isValidRoomCode(code)).toBe(true);

      // 1b. Custom round duration validation (15..600s allowed)
      const customDurOk = await makeRequest(server, 'POST', '/api/live/rooms', {
        name: 'Quick Blitz',
        personIds: ['Q762'],
        roundDurationSeconds: 45,
      });
      expect(customDurOk.status).toBe(201);
      expect(customDurOk.body.roundDurationSeconds).toBe(45);

      const customDurTooShort = await makeRequest(server, 'POST', '/api/live/rooms', {
        name: 'Too Short',
        personIds: ['Q762'],
        roundDurationSeconds: 10,
      });
      expect(customDurTooShort.status).toBe(400);

      const customDurTooLong = await makeRequest(server, 'POST', '/api/live/rooms', {
        name: 'Too Long',
        personIds: ['Q762'],
        roundDurationSeconds: 700,
      });
      expect(customDurTooLong.status).toBe(400);

      // 2. Public room info
      const infoRes = await makeRequest(server, 'GET', `/api/live/rooms/${code}`);
      expect(infoRes.status).toBe(200);
      expect(infoRes.body.name).toBe('Friday Quiz Night');
      expect(infoRes.body.mode).toBe('geo');

      // 3. Join two teams
      const join1 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'Team Alpha' });
      const join2 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'Team Beta' });
      expect(join1.status).toBe(201);
      expect(join2.status).toBe(201);
      expect(join1.body.pin).toMatch(/^\d{4}$/);
      expect(join1.body.snapshot.selfTeam.color).not.toBe(join2.body.snapshot.selfTeam.color);

      // 4. Open SSE streams for screen, host, and team1
      const screenStream = openSseReader(server, `/api/live/rooms/${code}/stream?role=screen`);
      const hostStream = openSseReader(server, `/api/live/rooms/${code}/stream?role=host&token=${hostToken}`);
      const team1Stream = openSseReader(server, `/api/live/rooms/${code}/stream?role=team&token=${join1.body.teamToken}`);
      readers.push(screenStream, hostStream, team1Stream);

      const initialScreen = await screenStream.waitFor((s) => s.phase === 'lobby');
      expect(initialScreen.currentPersonId).toBeNull();
      expect(initialScreen.teams.length).toBe(2);

      // 5. Start game
      const startRes = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'start' },
        { 'X-Live-Token': hostToken }
      );
      expect(startRes.status).toBe(200);
      expect(startRes.body.revision).toBeGreaterThan(infoRes.body.revision ?? 0);

      const qScreen = await screenStream.waitFor((s) => s.phase === 'question' && s.roundIndex === 0);
      expect(qScreen.currentPersonId).toBe('Q762');
      expect(qScreen.revealDetails).toBeUndefined(); // Screen must NOT see wrongGuessIds/details mid-question

      // 6. Team 1 buys occupation (-150), guesses wrong twice (duplicate Q937 ignored), then solves after 10s
      fakeNow += 10_000;
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/clue`,
        { clue: 'occupation' },
        { 'X-Live-Token': join1.body.teamToken }
      );
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/guess`,
        { personId: 'Q937' },
        { 'X-Live-Token': join1.body.teamToken }
      );
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/guess`,
        { personId: 'Q937' }, // duplicate wrong guess -> no extra penalty
        { 'X-Live-Token': join1.body.teamToken }
      );

      // Host stream sees live wrong guess & activity feed
      const hostMid = await hostStream.waitFor((s) => (s.activityFeed?.some((e) => e.type === 'wrong_guess') ?? false));
      expect(hostMid.hostTeams?.find((t) => t.teamId === join1.body.teamId)?.wrongGuessIds).toEqual(['Q937']);

      // Screen stream gets live anonymous ghost + spoiler-free activity feed (wrong_guess detail omitted, clue kept, elapsedMs present)
      const screenMid = await screenStream.waitFor((s) => (s.screenLiveGhosts?.length ?? 0) === 1);
      expect(screenMid.screenLiveGhosts?.[0]?.personId).toBe('Q937');
      const screenWrongEv = screenMid.screenActivityFeed?.find((e) => e.type === 'wrong_guess');
      expect(screenWrongEv?.detail).toBeUndefined();
      expect(screenWrongEv?.elapsedMs).toBe(10_000);
      const screenClueEv = screenMid.screenActivityFeed?.find((e) => e.type === 'clue');
      expect(screenClueEv?.detail).toBe('occupation');

      // REST /state endpoint (polling fallback for corporate proxies) respects role scoping & auth
      const stateScreen = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=screen`);
      expect(stateScreen.status).toBe(200);
      expect(stateScreen.body.revealDetails).toBeUndefined();
      expect(stateScreen.body.screenLiveGhosts?.length).toBe(1);

      const stateHostOk = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=host`, undefined, {
        'X-Live-Token': hostToken,
      });
      expect(stateHostOk.status).toBe(200);
      expect(stateHostOk.body.hostTeams?.length).toBe(2);

      const stateHostBad = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=host`, undefined, {
        'X-Live-Token': 'wrong',
      });
      expect(stateHostBad.status).toBe(403);

      const stateTeamOk = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=team`, undefined, {
        'X-Live-Token': join1.body.teamToken,
      });
      expect(stateTeamOk.status).toBe(200);
      expect(stateTeamOk.body.selfTeam?.id).toBe(join1.body.teamId);

      const stateTeamMissing = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=team`);
      expect(stateTeamMissing.status).toBe(401);

      const stateNotFound = await makeRequest(server, 'GET', '/api/live/rooms/ZZZZ/state?role=screen');
      expect(stateNotFound.status).toBe(404);

      const solve1 = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/guess`,
        { personId: 'Q762' },
        { 'X-Live-Token': join1.body.teamToken }
      );
      expect(solve1.status).toBe(200);
      // 20 - 3 (occupation) - 2 (1 wrong) = 15 base + 2 (first solve) = 17
      expect(solve1.body.selfTeam.currentRound.baseScore).toBe(15);
      expect(solve1.body.selfTeam.currentRound.timeBonus).toBe(2);
      expect(solve1.body.selfTeam.currentRound.roundScore).toBe(17);

      // 7. Team 2 surrenders -> auto-end triggers transition to reveal!
      const surr2 = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/surrender`,
        {},
        { 'X-Live-Token': join2.body.teamToken }
      );
      expect(surr2.status).toBe(200);

      const revealScreen = await screenStream.waitFor((s) => s.phase === 'reveal' && s.roundIndex === 0);
      expect(revealScreen.revealDetails?.find((d) => d.teamId === join1.body.teamId)?.wrongGuessIds).toEqual(['Q937']);

      // 8. Host advances reveal -> leaderboard -> next_round (living person Q22686)
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'show_leaderboard' },
        { 'X-Live-Token': hostToken }
      );
      const lb1Screen = await screenStream.waitFor((s) => s.phase === 'leaderboard');
      expect(lb1Screen.roundHistory?.length).toBe(1);
      expect(lb1Screen.roundHistory?.[0]?.personId).toBe('Q762');
      expect(lb1Screen.roundHistory?.[0]?.fastestTeamName).toBe('Team Alpha');
      expect(lb1Screen.highlights?.fastestSolve?.teamName).toBe('Team Alpha');
      expect(lb1Screen.highlights?.mostGuessesTeam?.teamName).toBe('Team Alpha');
      expect(lb1Screen.highlights?.mostGuessesTeam?.wrongGuesses).toBe(1);
      expect(lb1Screen.teams[0]?.roundOutcomes).toEqual(['solved']);

      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'next_round' },
        { 'X-Live-Token': hostToken }
      );
      const q2Screen = await screenStream.waitFor((s) => s.phase === 'question' && s.roundIndex === 1);
      expect(q2Screen.currentPersonId).toBe('Q22686');
      expect(q2Screen.currentPersonIsLiving).toBe(true);

      // 9. Claim Team 1 with wrong PIN -> 403, valid PIN -> 200 & new token
      const badClaim = await makeRequest(server, 'POST', `/api/live/rooms/${code}/claim`, {
        teamId: join1.body.teamId,
        pin: '9999',
      });
      if (join1.body.pin !== '9999') expect(badClaim.status).toBe(403);

      const goodClaim = await makeRequest(server, 'POST', `/api/live/rooms/${code}/claim`, {
        teamId: join1.body.teamId,
        pin: join1.body.pin,
      });
      expect(goodClaim.status).toBe(200);
      const newTeam1Token = goodClaim.body.teamToken;

      // 10. Living person free 'profile' clue costs 0 pts, pause/resume +30s works, then solve
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/clue`,
        { clue: 'profile' },
        { 'X-Live-Token': newTeam1Token }
      );

      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'pause' },
        { 'X-Live-Token': hostToken }
      );
      fakeNow += 5_000;
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'resume' },
        { 'X-Live-Token': hostToken }
      );

      const solve2 = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/guess`,
        { personId: 'Q22686' },
        { 'X-Live-Token': newTeam1Token }
      );
      expect(solve2.status).toBe(200);
      // Q22686 is 'hard' (24 base), profile was free -> 24 base + 2 (first solve) = 26
      expect(solve2.body.selfTeam.currentRound.baseScore).toBe(24);
      expect(solve2.body.selfTeam.currentRound.timeBonus).toBe(2);
      expect(solve2.body.selfTeam.currentRound.roundScore).toBe(26);

      // Second team solving Round 2 gets 0 first-solve bonus
      const solve2Beta = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/guess`,
        { personId: 'Q22686' },
        { 'X-Live-Token': join2.body.teamToken }
      );
      expect(solve2Beta.status).toBe(200);
      expect(solve2Beta.body.selfTeam.currentRound.baseScore).toBe(24);
      expect(solve2Beta.body.selfTeam.currentRound.timeBonus).toBe(0);
      expect(solve2Beta.body.selfTeam.currentRound.roundScore).toBe(24);

      // 11. End round early & show final podium
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'end_round' },
        { 'X-Live-Token': hostToken }
      );
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'show_leaderboard' },
        { 'X-Live-Token': hostToken }
      );
      const finishedScreen = await screenStream.waitFor((s) => s.phase === 'finished');
      expect(finishedScreen.roundHistory?.length).toBe(2);
      expect(finishedScreen.highlights?.bestStreakTeam?.teamName).toBe('Team Alpha');
      expect(finishedScreen.highlights?.bestStreakTeam?.streak).toBe(2);
      expect(finishedScreen.teams[0]?.roundOutcomes).toEqual(['solved', 'solved']);
      expect(finishedScreen.teams[0]?.currentStreak).toBe(2);

      // 12. SQLite persistence check: fresh LiveRoomManager restores the room
      const restored = new LiveRoomManager(store, { personTiers, now: () => fakeNow });
      expect(restored.getPublicInfo(code)?.name).toBe('Friday Quiz Night');
      expect(restored.getSnapshot(code, 'screen').phase).toBe('finished');
      restored.dispose();
    } finally {
      for (const r of readers) r.close();
      handler.dispose();
      await new Promise<void>((res) => server.close(() => res()));
      store.close();
    }
  });

  it('supports 3s ready countdown, hostPersonIds isolation, skip_geo_round, finish_geo_quiz, and resetScores switch_to_music', async () => {
    let fakeNow = 2_000_000;
    const store = new QuizStore(':memory:');
    const personTiers = new Map([
      ['Q1', 'easy'],
      ['Q2', 'standard'],
      ['Q3', 'hard'],
      ['Q4', 'standard'],
    ]);
    const handler = createApiHandler(store, {
      personTiers,
      writesPerHour: 0,
      now: () => fakeNow,
      autoEndDelayMs: 40,
      geoReadyCountdownMs: 3000,
    });
    const server = http.createServer(handler);
    await new Promise<void>((res) => server.listen(0, res));

    try {
      const createRes = await makeRequest(server, 'POST', '/api/live/rooms', {
        name: 'Ready & Queue Test',
        personIds: ['Q1', 'Q2', 'Q3', 'Q4'],
        roundDurationSeconds: 60,
        queuedMusicTracks: [
          { id: 'qm1', title: 'Queued Track 1', artist: 'Queued Artist 1' },
          { id: 'qm2', title: 'Queued Track 2', artist: 'Queued Artist 2' },
        ],
      });
      const { code, hostToken } = createRes.body;
      const join1 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'Alpha' });

      // hostPersonIds & hostQueuedMusicTracks are ONLY exposed to host
      const hostLobby = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=host`, undefined, { 'X-Live-Token': hostToken });
      const screenLobby = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=screen`);
      const teamLobby = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=team`, undefined, { 'X-Live-Token': join1.body.teamToken });
      expect(hostLobby.body.hostPersonIds).toEqual(['Q1', 'Q2', 'Q3', 'Q4']);
      expect(hostLobby.body.hostQueuedMusicTracks?.map((t: any) => t.id)).toEqual(['qm1', 'qm2']);
      expect(screenLobby.body.hostPersonIds).toBeUndefined();
      expect(screenLobby.body.hostQueuedMusicTracks).toBeUndefined();
      expect(teamLobby.body.hostPersonIds).toBeUndefined();
      expect(teamLobby.body.hostQueuedMusicTracks).toBeUndefined();

      // Lobby skip removes Q2
      const skipLobby = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'skip_geo_round', roundIndex: 1 },
        { 'X-Live-Token': hostToken }
      );
      expect(skipLobby.status).toBe(200);
      expect(skipLobby.body.hostPersonIds).toEqual(['Q1', 'Q3', 'Q4']);

      // Start round 1 -> 3s ready countdown
      const startRes = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'start' },
        { 'X-Live-Token': hostToken }
      );
      expect(startRes.body.phase).toBe('question');
      expect(startRes.body.roundStartedAt).toBe(fakeNow + 3000);
      expect(startRes.body.remainingMs).toBe(60_000);

      // Blocked during countdown
      const earlyClue = await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/clue`, { clue: 'profile' }, { 'X-Live-Token': join1.body.teamToken });
      const earlyGuess = await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/guess`, { personId: 'Q1' }, { 'X-Live-Token': join1.body.teamToken });
      const earlyPause = await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'pause' }, { 'X-Live-Token': hostToken });
      expect(earlyClue.status).toBe(409);
      expect(earlyGuess.status).toBe(409);
      expect(earlyPause.status).toBe(409);

      // Cannot finish early before completing at least 1 round
      const tooEarlyFinish = await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'finish_geo_quiz' }, { 'X-Live-Token': hostToken });
      expect(tooEarlyFinish.status).toBe(409);

      // Advance past countdown -> skip active Q1 -> moves to Q3
      fakeNow += 3000;
      const skipActive = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'skip_geo_round' },
        { 'X-Live-Token': hostToken }
      );
      expect(skipActive.status).toBe(200);
      expect(skipActive.body.currentPersonId).toBe('Q3');
      expect(skipActive.body.totalRounds).toBe(2);

      // Advance past Q3 countdown & solve it
      fakeNow += 3000;
      const solveQ3 = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/guess`,
        { personId: 'Q3' },
        { 'X-Live-Token': join1.body.teamToken }
      );
      expect(solveQ3.status).toBe(200);
      expect(solveQ3.body.selfTeam.currentRound.roundScore).toBe(26);

      // End round & finish early (truncates Q4)
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'end_round' }, { 'X-Live-Token': hostToken });
      const fin = await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'finish_geo_quiz' }, { 'X-Live-Token': hostToken });
      expect(fin.status).toBe(200);
      expect(fin.body.phase).toBe('finished');
      expect(fin.body.totalRounds).toBe(1);
      expect(fin.body.teams[0].totalScore).toBe(26);

      // Switch to music with resetScores: true and omitted tracks -> uses queuedMusicTracks automatically
      const sw = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        {
          action: 'switch_to_music',
          resetScores: true,
        },
        { 'X-Live-Token': hostToken }
      );
      expect(sw.status).toBe(200);
      expect(sw.body.mode).toBe('music');
      expect(sw.body.musicTotalTracks).toBe(2);
      expect(sw.body.musicHostTracks?.map((t: any) => t.id)).toEqual(['qm1', 'qm2']);
      expect(sw.body.teams.length).toBe(1);
      expect(sw.body.teams[0].totalScore).toBe(0);
    } finally {
      handler.dispose();
      await new Promise<void>((res) => server.close(() => res()));
      store.close();
    }
  });
});
