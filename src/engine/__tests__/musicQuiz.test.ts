import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { QuizStore } from '../../../server/db.ts';
import { createApiHandler } from '../../../server/index.ts';
import { LiveRoomManager } from '../../../server/liveRooms.ts';
import {
  autoGradeMusicAnswer,
  createEmptyMusicAnswer,
  formatMusicOrdinal,
  fuzzyMatchMusicAnswer,
  normalizeMusicText,
  resolveMusicAudioUrl,
  resolveSpotifyTrackUrl,
  scoreMusicRound,
  type MusicTrack,
} from '../../../shared/musicQuiz.ts';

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
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed: any = text;
          try {
            parsed = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode ?? 0, body: parsed });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('shared musicQuiz helpers', () => {
  it('fuzzy-matches common typos and aliases', () => {
    expect(fuzzyMatchMusicAnswer('Karola', 'Carola', ['Carola Häggkvist'])).toBe(true);
    expect(fuzzyMatchMusicAnswer('carola haggkvist', 'Carola', ['Carola Häggkvist'])).toBe(true);
    expect(
      fuzzyMatchMusicAnswer('Glenmark Erikson Strömstedt', 'GES', [
        'Glenmark Eriksson Strömstedt',
      ])
    ).toBe(true);
    expect(fuzzyMatchMusicAnswer('Tusen biter', 'Tusen bitar')).toBe(true);
    expect(fuzzyMatchMusicAnswer('ABBA', 'Carola')).toBe(false);
    expect(fuzzyMatchMusicAnswer('', 'Carola')).toBe(false);
  });

  it('computes ranking speed bonuses and forfeits speed bonus on early wrong Part 1 guess', () => {
    const t1 = createEmptyMusicAnswer();
    t1.part1Artist = 'Carola';
    t1.part1ArtistAt = 1000;
    t1.part1Title = 'Fångad av en stormvind';
    t1.part1TitleAt = 1500;
    t1.artistGrade = 'part1';
    t1.titleGrade = 'part1';

    const t2 = createEmptyMusicAnswer();
    // Team 2 guessed wrong artist in Part 1, then fixed it in Part 2 -> forfeits artist speed bonus!
    t2.part1Artist = 'ABBA';
    t2.part1ArtistAt = 800;
    t2.part2Artist = 'Carola';
    t2.part2ArtistAt = 5000;
    t2.artistGrade = 'part2';
    // Team 2 left title blank in Part 1, answered in Part 2 -> keeps 2nd place title speed bonus (+40)!
    t2.part2Title = 'Fångad av en stormvind';
    t2.part2TitleAt = 5000;
    t2.titleGrade = 'part2';

    const t3 = createEmptyMusicAnswer();
    // Team 3 left artist blank in Part 1, answered in Part 2 -> gets 2nd place artist speed bonus (+40)!
    t3.part2Artist = 'Carola';
    t3.part2ArtistAt = 6000;
    t3.artistGrade = 'part2';
    t3.titleGrade = 'wrong';

    scoreMusicRound([
      { teamId: 't1', answer: t1 },
      { teamId: 't2', answer: t2 },
      { teamId: 't3', answer: t3 },
    ]);

    // Team 1: 8+8 = 16 base + 2 + 2 = 20
    expect(t1.baseScore).toBe(16);
    expect(t1.artistSpeedBonus).toBe(2);
    expect(t1.titleSpeedBonus).toBe(2);
    expect(t1.artistSpeedRank).toBe(1);
    expect(t1.titleSpeedRank).toBe(1);
    expect(t1.totalScore).toBe(20);

    // Team 2: 4+4 = 8 base + 0 artist speed (lost!) + 1 title speed = 9
    expect(t2.baseScore).toBe(8);
    expect(t2.artistSpeedBonus).toBe(0);
    expect(t2.titleSpeedBonus).toBe(1);
    expect(t2.artistSpeedRank).toBeNull();
    expect(t2.titleSpeedRank).toBe(2);
    expect(t2.totalScore).toBe(9);

    // Team 3: 4 base + 1 artist speed = 5
    expect(t3.baseScore).toBe(4);
    expect(t3.artistSpeedBonus).toBe(1);
    expect(t3.titleSpeedBonus).toBe(0);
    expect(t3.artistSpeedRank).toBe(2);
    expect(t3.titleSpeedRank).toBeNull();
    expect(t3.totalScore).toBe(5);

    expect(resolveMusicAudioUrl('rock/1A.mp3')).toBe('/music/rock/1A.mp3');
    expect(resolveMusicAudioUrl('../secret.mp3')).toBeNull();

    expect(formatMusicOrdinal(1, true)).toBe('1:a');
    expect(formatMusicOrdinal(2, true)).toBe('2:a');
    expect(formatMusicOrdinal(3, true)).toBe('3:e');
    expect(formatMusicOrdinal(1, false)).toBe('1st');
    expect(formatMusicOrdinal(2, false)).toBe('2nd');
    expect(formatMusicOrdinal(11, false)).toBe('11th');
  });

  it('autoGradeMusicAnswer keeps Part 1 grade when Part 2 retains valid answer', () => {
    const track: MusicTrack = {
      id: 't1',
      title: 'Fångad av en stormvind',
      artist: 'Carola',
    };
    const ans = createEmptyMusicAnswer();
    ans.part1Artist = 'Karola';
    ans.part1Title = 'Fångad av en stormvind';
    autoGradeMusicAnswer(track, ans);
    expect(ans.artistGrade).toBe('part1');
    expect(ans.titleGrade).toBe('part1');
  });

  it('preserves stopword-only and punctuation-only answers in normalizeMusicText and matches compact hyphenated names', () => {
    expect(normalizeMusicText('The The')).toBe('the the');
    expect(normalizeMusicText('En')).toBe('en');
    expect(normalizeMusicText('!!!')).toBe('!!!');
    expect(normalizeMusicText('   ')).toBe('');
    expect(fuzzyMatchMusicAnswer('Aha', 'a-ha')).toBe(true);
    expect(fuzzyMatchMusicAnswer('GES', 'G.E.S.')).toBe(true);
    expect(
      resolveSpotifyTrackUrl({
        spotifyUrl: 'https://open.spotify.com/track/7yWCxpivUiPsfrxPGU1vhE',
        title: 'Fångad av en stormvind',
        artist: 'Carola',
      })
    ).toBe('https://open.spotify.com/track/7yWCxpivUiPsfrxPGU1vhE');
    expect(
      resolveSpotifyTrackUrl({ title: 'Mer jul', artist: 'Adolphson & Falk' })
    ).toBe('https://open.spotify.com/search/Adolphson%20%26%20Falk%20Mer%20jul');
    expect(resolveSpotifyTrackUrl({})).toBeNull();
  });
});

describe('Music Quiz HTTP integration + Geo-to-Music continuation', () => {
  it('carries over Geo scores, runs Part 1 -> Part 2 -> Grading -> Reveal -> Leaderboard', async () => {
    const store = new QuizStore(':memory:');
    const personTiers = new Map<string, string>([['Q762', 'easy']]);
    let fakeNow = 1_700_000_000_000;
    const handler = createApiHandler(store, {
      personTiers,
      now: () => fakeNow,
      autoEndDelayMs: 10,
      geoReadyCountdownMs: 0,
      writesPerHour: 1000,
    });
    const server = http.createServer(handler);
    await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));

    try {
      // 1. Create Geo room & join 2 teams
      const createRes = await makeRequest(server, 'POST', '/api/live/rooms', {
        name: 'Quiz Night',
        personIds: ['Q762'],
        roundDurationSeconds: 120,
      });
      const { code, hostToken } = createRes.body;
      const join1 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'Team Alpha' });
      const join2 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'Team Beta' });

      // 2. Play 1 Geo round: Team Alpha solves at +5s (1000 + 230 = 1230), Team Beta surrenders
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'start' }, { 'X-Live-Token': hostToken });
      fakeNow += 5_000;
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/guess`, { personId: 'Q762' }, { 'X-Live-Token': join1.body.teamToken });
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/surrender`, {}, { 'X-Live-Token': join2.body.teamToken });
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'end_round' }, { 'X-Live-Token': hostToken });
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'show_leaderboard' }, { 'X-Live-Token': hostToken });

      // 3. Switch to Music Quiz preserving teams & carryOverScores
      const tracks: MusicTrack[] = [
        {
          id: 'm1',
          title: 'Fångad av en stormvind',
          artist: 'Carola',
          part1File: '1A.mp3',
          part2File: '1B.mp3',
          imageUrl: '/music/artists/carola.jpg',
          spotifyUrl: 'https://open.spotify.com/track/7yWCxpivUiPsfrxPGU1vhE',
        },
        { id: 'm2', title: 'Tusen bitar', artist: 'Björn Afzelius', part1File: '2A.mp3', part2File: '2B.mp3', imageUrl: '/music/artists/bjorn-afzelius.jpg' },
      ];
      const sw = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'switch_to_music', tracks },
        { 'X-Live-Token': hostToken }
      );
      expect(sw.status).toBe(200);
      expect(sw.body.mode).toBe('music');
      expect(sw.body.phase).toBe('lobby');
      expect(sw.body.teams[0].totalScore).toBe(18);

      // 4. Start Track 1 (Part 1): screen must NOT see title/artist
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'start' }, { 'X-Live-Token': hostToken });
      const screenP1 = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=screen`);
      expect(screenP1.body.phase).toBe('music_part1');
      expect(screenP1.body.musicCurrentTrack.title).toBeUndefined();
      expect(screenP1.body.musicCurrentTrack.imageUrl).toBeUndefined();
      expect(screenP1.body.musicCurrentTrack.spotifyUrl).toBeUndefined();

      fakeNow += 2_000;
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/music-answer`,
        { artist: 'Karola', title: 'Fångad av en stormvind' },
        { 'X-Live-Token': join1.body.teamToken }
      );
      fakeNow += 1_000;
      // Team Beta guesses wrong artist in Part 1
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/music-answer`,
        { artist: 'ABBA', title: '' },
        { 'X-Live-Token': join2.body.teamToken }
      );

      // 5. Start Part 2: Team Beta fixes artist & fills in title
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'start_music_part2' }, { 'X-Live-Token': hostToken });
      fakeNow += 4_000;
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/music-answer`,
        { artist: 'Carola', title: 'Fångad av en stormvind' },
        { 'X-Live-Token': join2.body.teamToken }
      );

      // 6. Lock round -> grading
      const lockRes = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'lock_music_round' },
        { 'X-Live-Token': hostToken }
      );
      expect(lockRes.body.phase).toBe('music_grading');
      const alphaRow = lockRes.body.musicGradingTeams.find((r: any) => r.teamName === 'Team Alpha');
      const betaRow = lockRes.body.musicGradingTeams.find((r: any) => r.teamName === 'Team Beta');
      expect(alphaRow.totalScore).toBe(20);
      expect(betaRow.artistSpeedLost).toBe(true);
      expect(betaRow.artistSpeedBonus).toBe(0);
      expect(betaRow.titleSpeedBonus).toBe(1);
      expect(betaRow.totalScore).toBe(9);

      // 7. Manual host override test: mark Team Beta title wrong, then reveal & show leaderboard
      await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'grade_music_field', teamId: join2.body.teamId, field: 'title', grade: 'wrong' },
        { 'X-Live-Token': hostToken }
      );
      const revealRes = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'reveal_music_round' },
        { 'X-Live-Token': hostToken }
      );
      expect(revealRes.body.musicCurrentTrack?.imageUrl).toBe('/music/artists/carola.jpg');
      expect(revealRes.body.musicCurrentTrack?.spotifyUrl).toBe('https://open.spotify.com/track/7yWCxpivUiPsfrxPGU1vhE');
      const lbRes = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'show_leaderboard' },
        { 'X-Live-Token': hostToken }
      );
      expect(lbRes.body.phase).toBe('leaderboard');
      expect(lbRes.body.musicRoundHistory?.length).toBe(1);
      expect(lbRes.body.musicRoundHistory?.[0]?.title).toBe('Fångad av en stormvind');
      expect(lbRes.body.musicRoundHistory?.[0]?.imageUrl).toBe('/music/artists/carola.jpg');
      expect(lbRes.body.musicRoundHistory?.[0]?.spotifyUrl).toBe('https://open.spotify.com/track/7yWCxpivUiPsfrxPGU1vhE');
      expect(lbRes.body.teams[0].totalScore).toBe(18 + 20);
      expect(lbRes.body.teams[1].totalScore).toBe(4);
    } finally {
      handler.dispose();
      await new Promise<void>((res) => server.close(() => res()));
      store.close();
    }
  });

  it('supports live grade_music_text during Part 1 and preserves overrides into Part 2 and Grading', async () => {
    const store = new QuizStore(':memory:');
    let fakeNow = 1_700_000_000_000;
    const handler = createApiHandler(store, {
      now: () => fakeNow,
      autoEndDelayMs: 10,
      writesPerHour: 1000,
    });
    const server = http.createServer(handler);
    await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));

    try {
      const tracks: MusicTrack[] = [
        { id: 'm1', title: 'Fångad av en stormvind', artist: 'Carola' },
      ];
      const createRes = await makeRequest(server, 'POST', '/api/live/rooms', {
        mode: 'music',
        name: 'Live Grading Test',
        musicTracks: tracks,
      });
      const { code, hostToken } = createRes.body;
      const j1 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'A' });
      const j2 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'B' });
      const j3 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'C' });

      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'start' }, { 'X-Live-Token': hostToken });

      // A & B submit "Stormvind" in Part 1 (initially wrong)
      fakeNow += 1000;
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/music-answer`, { artist: '', title: 'Stormvind' }, { 'X-Live-Token': j1.body.teamToken });
      fakeNow += 1000;
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/music-answer`, { artist: '', title: 'Stormvind' }, { 'X-Live-Token': j2.body.teamToken });

      // Host approves "Stormvind" live during Part 1!
      const liveApprove = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'grade_music_text', field: 'title', text: 'Stormvind', approved: true },
        { 'X-Live-Token': hostToken }
      );
      expect(liveApprove.status).toBe(200);
      expect(liveApprove.body.musicGradingTeams.find((r: any) => r.teamName === 'A').titleGrade).toBe('part1');
      expect(liveApprove.body.musicGradingTeams.find((r: any) => r.teamName === 'B').titleGrade).toBe('part1');

      // Advance to Part 2; Team C submits "Stormvind" -> automatically approved as part2!
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'start_music_part2' }, { 'X-Live-Token': hostToken });
      fakeNow += 1000;
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/music-answer`, { artist: '', title: 'Stormvind' }, { 'X-Live-Token': j3.body.teamToken });

      const lockRes = await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'lock_music_round' }, { 'X-Live-Token': hostToken });
      expect(lockRes.body.musicGradingTeams.find((r: any) => r.teamName === 'A').totalScore).toBe(8 + 2);
      expect(lockRes.body.musicGradingTeams.find((r: any) => r.teamName === 'B').totalScore).toBe(8 + 1);
      expect(lockRes.body.musicGradingTeams.find((r: any) => r.teamName === 'C').titleGrade).toBe('part2');
      expect(lockRes.body.musicGradingTeams.find((r: any) => r.teamName === 'C').totalScore).toBe(4 + 0);
    } finally {
      handler.dispose();
      await new Promise<void>((res) => server.close(() => res()));
      store.close();
    }
  });

  it('preserves Part 1 artistLockedAt when Part 2 only updates Title, grades stopword/punctuation answers, and supports skip_music_track', async () => {
    const store = new QuizStore(':memory:');
    let fakeNow = 1_700_000_000_000;
    const handler = createApiHandler(store, {
      now: () => fakeNow,
      autoEndDelayMs: 10,
      writesPerHour: 1000,
    });
    const server = http.createServer(handler);
    await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));

    try {
      const tracks: MusicTrack[] = [
        { id: 'm1', title: 'Fångad av en stormvind', artist: 'Carola' },
        { id: 'm2', title: 'Tusen bitar', artist: 'Björn Afzelius' },
      ];
      const createRes = await makeRequest(server, 'POST', '/api/live/rooms', {
        mode: 'music',
        name: 'Regression Music Room',
        musicTracks: tracks,
      });
      const { code, hostToken } = createRes.body;
      const j1 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'Alpha' });
      const j2 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'Beta' });

      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'start' }, { 'X-Live-Token': hostToken });

      // Alpha locks Carola at +1s, Beta locks Carola at +2s
      fakeNow += 1000;
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/music-answer`, { artist: 'Carola', title: '' }, { 'X-Live-Token': j1.body.teamToken });
      fakeNow += 1000;
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/music-answer`, { artist: 'Carola', title: '' }, { 'X-Live-Token': j2.body.teamToken });

      // Part 2: Alpha submits Title while keeping prefilled Artist "Carola"
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'start_music_part2' }, { 'X-Live-Token': hostToken });
      fakeNow += 3000;
      const p2Res = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/team/music-answer`,
        { artist: 'Carola', title: 'Fångad av en stormvind' },
        { 'X-Live-Token': j1.body.teamToken }
      );
      expect(p2Res.body.musicSelfAnswer.part2Artist).toBe('');
      expect(p2Res.body.musicSelfAnswer.part2ArtistAt).toBeNull();

      const screenSnap = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=screen`);
      const alphaStatus = screenSnap.body.musicTeamStatuses.find((s: any) => s.teamName === 'Alpha');
      const betaStatus = screenSnap.body.musicTeamStatuses.find((s: any) => s.teamName === 'Beta');
      expect(alphaStatus.artistLockedAt).toBeLessThan(betaStatus.artistLockedAt);

      // Stopword & punctuation-only answers can be graded via grade_music_text
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/music-answer`, { artist: 'The The', title: '!!!' }, { 'X-Live-Token': j2.body.teamToken });
      const g1 = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'grade_music_text', field: 'artist', text: 'The The', approved: true },
        { 'X-Live-Token': hostToken }
      );
      const g2 = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'grade_music_text', field: 'title', text: '!!!', approved: true },
        { 'X-Live-Token': hostToken }
      );
      expect(g1.status).toBe(200);
      expect(g2.status).toBe(200);

      // Skip Track 1 -> advances cleanly to Track 2 (totalRounds drops from 2 to 1)
      const skip1 = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'skip_music_track' },
        { 'X-Live-Token': hostToken }
      );
      expect(skip1.status).toBe(200);
      expect(skip1.body.phase).toBe('music_part1');
      expect(skip1.body.musicTotalTracks).toBe(1);
      expect(skip1.body.musicCurrentTrack.title).toBe('Tusen bitar');

      // Skip final remaining track -> transitions cleanly to finished
      const skip2 = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'skip_music_track' },
        { 'X-Live-Token': hostToken }
      );
      expect(skip2.status).toBe(200);
      expect(skip2.body.phase).toBe('finished');
    } finally {
      handler.dispose();
      await new Promise<void>((res) => server.close(() => res()));
      store.close();
    }
  });

  it('supports backward set_music_phase, host-only activity metadata, and per-field leaderboard outcomes', async () => {
    const store = new QuizStore(':memory:');
    let fakeNow = 1_700_000_000_000;
    const handler = createApiHandler(store, {
      now: () => fakeNow,
      autoEndDelayMs: 10,
      writesPerHour: 1000,
    });
    const server = http.createServer(handler);
    await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));

    try {
      const tracks: MusicTrack[] = [
        { id: 'm1', title: 'Under ytan', artist: 'Uno Svenningsson' },
      ];
      const createRes = await makeRequest(server, 'POST', '/api/live/rooms', {
        mode: 'music',
        name: 'Flow UX Test',
        musicTracks: tracks,
      });
      const { code, hostToken } = createRes.body;
      const j1 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'Sunny' });
      const j2 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'Clever' });

      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'start' }, { 'X-Live-Token': hostToken });

      // Sunny locks Artist + Title first; Clever locks Title second
      fakeNow += 1000;
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/music-answer`, { artist: 'Uno Svenningsson', title: 'Under ytan' }, { 'X-Live-Token': j1.body.teamToken });
      fakeNow += 1000;
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/music-answer`, { artist: '', title: 'Under ytan' }, { 'X-Live-Token': j2.body.teamToken });

      // Sunny edits ONLY Title -> Title timestamp resets, Artist keeps #1
      fakeNow += 1000;
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/music-answer`, { artist: 'Uno Svenningsson', title: 'Under ytanasdfads' }, { 'X-Live-Token': j1.body.teamToken });

      // Host sees detailed hostMusicMeta, Screen NEVER sees hostMusicMeta or answer text
      const hostSnap = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=host`, undefined, { 'X-Live-Token': hostToken });
      const latestEv = hostSnap.body.activityFeed[0];
      expect(latestEv.hostMusicMeta).toEqual({
        phase: 'intro',
        trackNumber: 1,
        titleAction: 'updated',
        titleText: 'Under ytanasdfads',
        resetTitleTime: true,
      });

      const screenSnap = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=screen`);
      expect(screenSnap.body.screenActivityFeed.every((ev: any) => ev.hostMusicMeta === undefined)).toBe(true);
      expect(JSON.stringify(screenSnap.body.screenActivityFeed)).not.toContain('Under ytanasdfads');

      // Advance to grading -> reveal -> finished (single-track leaderboard)
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'lock_music_round' }, { 'X-Live-Token': hostToken });
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'reveal_music_round' }, { 'X-Live-Token': hostToken });
      const finSnap = await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'show_leaderboard' }, { 'X-Live-Token': hostToken });
      expect(finSnap.body.phase).toBe('finished');

      const sunnyFin = finSnap.body.teams.find((t: any) => t.name === 'Sunny');
      const cleverFin = finSnap.body.teams.find((t: any) => t.name === 'Clever');
      expect(sunnyFin.musicRoundOutcomes).toEqual([{ artist: 'part1', title: 'part1' }]);
      expect(sunnyFin.musicHitsCount).toBe(2);
      expect(cleverFin.musicRoundOutcomes).toEqual([{ artist: 'wrong', title: 'part1' }]);
      expect(cleverFin.musicHitsCount).toBe(1);

      // Step backwards from finished -> reveal -> music_grading -> music_part2 -> music_part1
      const backToReveal = await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'set_music_phase', phase: 'reveal' }, { 'X-Live-Token': hostToken });
      expect(backToReveal.body.phase).toBe('reveal');

      const backToPart1 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'set_music_phase', phase: 'music_part1' }, { 'X-Live-Token': hostToken });
      expect(backToPart1.body.phase).toBe('music_part1');
      // Totals exclude unrevealed current round when stepped back into guessing, and answers are preserved
      expect(backToPart1.body.teams.find((t: any) => t.name === 'Sunny').totalScore).toBe(0);
      expect(backToPart1.body.musicGradingTeams.find((r: any) => r.teamName === 'Sunny').part1Artist).toBe('Uno Svenningsson');

      // Stepping forward again restores full score without drift
      const forwardReveal = await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'set_music_phase', phase: 'reveal' }, { 'X-Live-Token': hostToken });
      expect(forwardReveal.body.teams.find((t: any) => t.name === 'Sunny').totalScore).toBe(8 + 2 + 8 + 1);
      expect(forwardReveal.body.teams.find((t: any) => t.name === 'Clever').totalScore).toBe(8 + 2);
    } finally {
      handler.dispose();
      await new Promise<void>((res) => server.close(() => res()));
      store.close();
    }
  });

  it('exposes musicHostTracks only to host, supports skipping upcoming tracks, and supports finish_music_quiz early', async () => {
    const store = new QuizStore(':memory:');
    const handler = createApiHandler(store, {
      autoEndDelayMs: 10,
      writesPerHour: 1000,
    });
    const server = http.createServer(handler);
    await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));

    try {
      const tracks: MusicTrack[] = [
        { id: 'm1', title: 'Track 1', artist: 'Artist 1' },
        { id: 'm2', title: 'Track 2', artist: 'Artist 2' },
        { id: 'm3', title: 'Track 3', artist: 'Artist 3' },
      ];
      const createRes = await makeRequest(server, 'POST', '/api/live/rooms', {
        mode: 'music',
        name: 'Queue & Finish Test',
        musicTracks: tracks,
      });
      const { code, hostToken } = createRes.body;
      const j1 = await makeRequest(server, 'POST', `/api/live/rooms/${code}/join`, { name: 'Alpha' });

      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'start' }, { 'X-Live-Token': hostToken });

      // musicHostTracks is host-only
      const hostSnap = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=host`, undefined, { 'X-Live-Token': hostToken });
      const screenSnap = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=screen`);
      const teamSnap = await makeRequest(server, 'GET', `/api/live/rooms/${code}/state?role=team`, undefined, { 'X-Live-Token': j1.body.teamToken });
      expect(hostSnap.body.musicHostTracks).toHaveLength(3);
      expect(screenSnap.body.musicHostTracks).toBeUndefined();
      expect(teamSnap.body.musicHostTracks).toBeUndefined();

      // Skip upcoming Track 2 (index 1) while on Track 1 (index 0)
      const skipUpcoming = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'skip_music_track', trackIndex: 1 },
        { 'X-Live-Token': hostToken }
      );
      expect(skipUpcoming.status).toBe(200);
      expect(skipUpcoming.body.phase).toBe('music_part1');
      expect(skipUpcoming.body.musicTotalTracks).toBe(2);
      expect(skipUpcoming.body.musicHostTracks.map((t: any) => t.id)).toEqual(['m1', 'm3']);

      // Complete Track 1 -> leaderboard, then finish_music_quiz early before Track 3
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/team/music-answer`, { artist: 'Artist 1', title: 'Track 1' }, { 'X-Live-Token': j1.body.teamToken });
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'lock_music_round' }, { 'X-Live-Token': hostToken });
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'reveal_music_round' }, { 'X-Live-Token': hostToken });
      await makeRequest(server, 'POST', `/api/live/rooms/${code}/host/action`, { action: 'show_leaderboard' }, { 'X-Live-Token': hostToken });

      // Cannot skip completed track 0
      const skipCompleted = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'skip_music_track', trackIndex: -1 },
        { 'X-Live-Token': hostToken }
      );
      expect(skipCompleted.status).toBe(400);

      const finishEarly = await makeRequest(
        server,
        'POST',
        `/api/live/rooms/${code}/host/action`,
        { action: 'finish_music_quiz' },
        { 'X-Live-Token': hostToken }
      );
      expect(finishEarly.status).toBe(200);
      expect(finishEarly.body.phase).toBe('finished');
      expect(finishEarly.body.musicTotalTracks).toBe(1);
      expect(finishEarly.body.teams[0].totalScore).toBe(20);
    } finally {
      handler.dispose();
      await new Promise<void>((res) => server.close(() => res()));
      store.close();
    }
  });
});

describe('Music Quiz 20s countdown timers', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('auto-advances Intro -> Chorus and Chorus -> Grading, supports add_time and cancel, and clears on manual transitions', () => {
    vi.useFakeTimers();
    let fakeNow = 1_700_000_000_000;
    const store = new QuizStore(':memory:');
    const manager = new LiveRoomManager(store, {
      now: () => fakeNow,
      musicCountdownGraceMs: 800,
    });

    try {
      const created = manager.createRoom({
        mode: 'music',
        name: 'Countdown Room',
        musicTracks: [{ id: 'm1', title: 'Fångad av en stormvind', artist: 'Carola' }],
      });
      const { code, hostToken } = created;
      const team = manager.joinTeam(code, 'Team One');

      // Start Track 1 (Intro)
      manager.hostAction(code, hostToken, { action: 'start' });

      // Start 20s countdown in Intro
      const cd1 = manager.hostAction(code, hostToken, { action: 'start_music_countdown', seconds: 20 });
      expect(cd1.phase).toBe('music_part1');
      expect(cd1.roundEndsAt).toBe(fakeNow + 20_000);
      expect(cd1.musicCountdownDurationSeconds).toBe(20);
      expect(cd1.remainingMs).toBe(20_000);

      // Cancel countdown -> clears roundEndsAt and does not transition
      const cancelled = manager.hostAction(code, hostToken, { action: 'cancel_music_countdown' });
      expect(cancelled.roundEndsAt).toBeNull();
      expect(cancelled.musicCountdownDurationSeconds).toBeNull();
      fakeNow += 25_000;
      vi.advanceTimersByTime(25_000);
      expect(manager.getSnapshot(code, 'host', hostToken).phase).toBe('music_part1');

      // Restart 20s countdown in Intro and extend by +10s
      manager.hostAction(code, hostToken, { action: 'start_music_countdown', seconds: 20 });
      const extended = manager.hostAction(code, hostToken, { action: 'add_time', seconds: 10 });
      expect(extended.roundEndsAt).toBe(fakeNow + 30_000);
      expect(extended.musicCountdownDurationSeconds).toBe(30);

      // Team submits answer right before countdown expires -> saved as Part 1
      fakeNow += 29_500;
      vi.advanceTimersByTime(29_500);
      const ans1 = manager.submitMusicAnswer(code, team.teamToken, { artist: 'Carola', title: 'Wrong title' });
      expect(ans1.musicSelfAnswer?.part1Artist).toBe('Carola');
      expect(ans1.musicSelfAnswer?.part1Title).toBe('Wrong title');

      // Still in Intro right at expiry (grace window active)
      fakeNow += 500;
      vi.advanceTimersByTime(500);
      expect(manager.getSnapshot(code, 'host', hostToken).phase).toBe('music_part1');

      // After grace period -> auto-transitions to Chorus (music_part2)
      fakeNow += 800;
      vi.advanceTimersByTime(800);
      const part2Snap = manager.getSnapshot(code, 'host', hostToken);
      expect(part2Snap.phase).toBe('music_part2');
      expect(part2Snap.roundEndsAt).toBeNull();
      expect(part2Snap.musicCountdownDurationSeconds).toBeNull();

      // Start 20s countdown in Chorus, team fixes title right before expiry
      manager.hostAction(code, hostToken, { action: 'start_music_countdown', seconds: 20 });
      fakeNow += 19_600;
      vi.advanceTimersByTime(19_600);
      manager.submitMusicAnswer(code, team.teamToken, {
        artist: 'Carola',
        title: 'Fångad av en stormvind',
      });

      // After expiry + grace -> auto-evaluates & transitions to music_grading
      fakeNow += 1_200;
      vi.advanceTimersByTime(1_200);
      const gradingSnap = manager.getSnapshot(code, 'host', hostToken);
      expect(gradingSnap.phase).toBe('music_grading');
      expect(gradingSnap.roundEndsAt).toBeNull();
      const row = gradingSnap.musicGradingTeams?.[0];
      expect(row?.artistGrade).toBe('part1');
      expect(row?.titleGrade).toBe('part2');
      expect(row?.titleSpeedLost).toBe(true);
      expect(row?.baseScore).toBe(12);
      expect(row?.totalScore).toBe(14);

      // Step back to Intro, start countdown, then manually lock -> pending timer must not fire
      manager.hostAction(code, hostToken, { action: 'set_music_phase', phase: 'music_part1' });
      manager.hostAction(code, hostToken, { action: 'start_music_countdown', seconds: 20 });
      const manualPart2 = manager.hostAction(code, hostToken, { action: 'start_music_part2' });
      expect(manualPart2.roundEndsAt).toBeNull();
      manager.hostAction(code, hostToken, { action: 'start_music_countdown', seconds: 10 });
      const manualLock = manager.hostAction(code, hostToken, { action: 'lock_music_round' });
      expect(manualLock.phase).toBe('music_grading');
      expect(manualLock.roundEndsAt).toBeNull();
      fakeNow += 30_000;
      vi.advanceTimersByTime(30_000);
      expect(manager.getSnapshot(code, 'host', hostToken).phase).toBe('music_grading');
    } finally {
      manager.dispose();
      store.close();
    }
  });

  it('restores active and expired music countdowns from QuizStore', () => {
    vi.useFakeTimers();
    let fakeNow = 1_700_000_000_000;
    const store = new QuizStore(':memory:');
    const manager1 = new LiveRoomManager(store, {
      now: () => fakeNow,
      musicCountdownGraceMs: 800,
    });

    const created = manager1.createRoom({
      mode: 'music',
      name: 'Restore Test',
      musicTracks: [{ id: 'm1', title: 'Tusen bitar', artist: 'Björn Afzelius' }],
    });
    manager1.hostAction(created.code, created.hostToken, { action: 'start' });
    manager1.hostAction(created.code, created.hostToken, { action: 'start_music_countdown', seconds: 20 });
    manager1.dispose();

    // Case 1: Restart while countdown is still active (+10s)
    fakeNow += 10_000;
    const manager2 = new LiveRoomManager(store, {
      now: () => fakeNow,
      musicCountdownGraceMs: 800,
    });
    expect(manager2.getSnapshot(created.code, 'host', created.hostToken).phase).toBe('music_part1');
    fakeNow += 10_800;
    vi.advanceTimersByTime(10_800);
    expect(manager2.getSnapshot(created.code, 'host', created.hostToken).phase).toBe('music_part2');

    // Start Chorus countdown and simulate restart after it already expired
    manager2.hostAction(created.code, created.hostToken, { action: 'start_music_countdown', seconds: 20 });
    manager2.dispose();

    fakeNow += 25_000;
    const manager3 = new LiveRoomManager(store, {
      now: () => fakeNow,
      musicCountdownGraceMs: 800,
    });
    expect(manager3.getSnapshot(created.code, 'host', created.hostToken).phase).toBe('music_grading');
    manager3.dispose();
    store.close();
  });
});
