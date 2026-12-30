import { describe, expect, it } from 'vitest';
import { scoreMatchMapping } from '../../../shared/newYearQuiz.ts';
import { NewYearQuizManager } from '../../../server/newYearQuiz.ts';

describe('Nyårsquiz – Para ihop (Ansikte ↔ Verk)', () => {
  it('ger 2p per rätt par och +2p full-pott-bonus när alla par stämmer', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(scoreMatchMapping({ a: 'a', b: 'b', c: 'c', d: 'd' }, ids)).toEqual({
      correctPairIds: ['a', 'b', 'c', 'd'],
      correctCount: 4,
      fullSweep: true,
      points: 10,
    });
    expect(scoreMatchMapping({ a: 'a', b: 'c', c: 'b', d: 'd' }, ids)).toEqual({
      correctPairIds: ['a', 'd'],
      correctCount: 2,
      fullSweep: false,
      points: 4,
    });
    expect(scoreMatchMapping({ a: 'b', b: 'c', c: 'd', d: 'a' }, ids)).toEqual({
      correctPairIds: [],
      correctCount: 0,
      fullSweep: false,
      points: 0,
    });
  });

  it('döljer facit före reveal, nekar dubbla kopplingar och delar ut poäng exakt en gång', () => {
    const manager = new NewYearQuizManager({ statePath: null, adminPin: '2027' });

    try {
      const game = manager.createGame({ adminPin: '5678' });
      const code = game.code;
      const auth = { hostToken: game.hostToken };

      const t1 = manager.joinTeam(code, 'Lag A');
      const t2 = manager.joinTeam(code, 'Lag B');

      manager.adminAction(code, auth, {
        type: 'start_match_round',
        setId: 'match-set-1',
        timeLimitSec: 60,
      });

      // Börjar i intro-läge: antal personer/verk syns, men bilder & alternativ döljs tills quizmaster startar
      const screenIntro = manager.getSnapshot(code, 'screen');
      expect(screenIntro.activeMatchRound?.status).toBe('intro');
      expect(screenIntro.activeMatchRound?.pairCount).toBe(4);
      expect(screenIntro.activeMatchRound?.workCount).toBe(6);
      expect(screenIntro.activeMatchRound?.portraits).toHaveLength(0);
      expect(screenIntro.activeMatchRound?.works).toHaveLength(0);

      // Släpp igång rundan (bilder + timer)
      manager.adminAction(code, auth, { type: 'begin_match_answering' });

      const screenBefore = manager.getSnapshot(code, 'screen');
      expect(screenBefore.activeMatchRound?.status).toBe('answering');
      expect(screenBefore.activeMatchRound?.portraits).toHaveLength(4);
      // 4 riktiga verk + 2 fejkade villospår = 6 svarsalternativ!
      expect(screenBefore.activeMatchRound?.works).toHaveLength(6);
      expect(screenBefore.activeMatchRound?.solutionPairs).toBeUndefined();

      // Dubbelkoppling till samma verk ska avvisas
      expect(() =>
        manager.submitMatchAnswer(code, t1.teamToken, t1.team.id, {
          'robert-duvall': 'dolly-parton',
          'dolly-parton': 'dolly-parton',
        })
      ).toThrow(/bara kopplas till ett porträtt/);

      // Lag A sätter alla 4 rätt -> 4*2 + 2 = 10p
      manager.submitMatchAnswer(code, t1.teamToken, t1.team.id, {
        'robert-duvall': 'robert-duvall',
        'dolly-parton': 'dolly-parton',
        'tim-curry': 'tim-curry',
        'bonnie-tyler': 'bonnie-tyler',
      });

      // Lag B går på ett villospår ('fake-scarface') och sätter 2 av 4 rätt -> 4p
      manager.submitMatchAnswer(code, t2.teamToken, t2.team.id, {
        'robert-duvall': 'fake-scarface',
        'dolly-parton': 'dolly-parton',
        'tim-curry': 'fake-i-will-survive',
        'bonnie-tyler': 'bonnie-tyler',
      });

      const revealed = manager.adminAction(code, auth, { type: 'reveal_match_round' });
      expect(revealed.activeMatchRound?.status).toBe('revealed');
      expect(revealed.activeMatchRound?.solutionPairs).toHaveLength(4);
      expect(revealed.teams.find((t) => t.id === t1.team.id)?.score).toBe(10);
      expect(revealed.teams.find((t) => t.id === t2.team.id)?.score).toBe(4);

      // Spela upp reveal igen får inte dubbelräkna
      const replayed = manager.adminAction(code, auth, { type: 'reveal_match_round' });
      expect(replayed.teams.find((t) => t.id === t1.team.id)?.score).toBe(10);
    } finally {
      manager.dispose();
    }
  });
});
