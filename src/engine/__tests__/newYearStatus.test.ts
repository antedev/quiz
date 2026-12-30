import { describe, expect, it } from 'vitest';
import {
  computeCompetitionRanks,
  computeNewYearStatusSummary,
} from '../../../shared/newYearQuiz.ts';
import { NewYearQuizManager } from '../../../server/newYearQuiz.ts';

describe('Nyårsquiz – Statusskärm, rundhistorik & statistik', () => {
  it('beräknar tävlingsplacering korrekt vid lika poäng (1, 1, 3)', () => {
    const ranks = computeCompetitionRanks([
      { id: 'a', score: 20, joinedAt: 1 },
      { id: 'b', score: 20, joinedAt: 2 },
      { id: 'c', score: 10, joinedAt: 3 },
    ]);
    expect(ranks).toEqual({ a: 1, b: 1, c: 3 });
  });

  it('sparar rundhistorik över alla 3 frågetyper, stöder show_standings och bygger rolig statistik', () => {
    const manager = new NewYearQuizManager({ statePath: null, adminPin: '2027' });

    try {
      const game = manager.createGame({ title: 'Nyårsquiz', adminPin: '4321' });
      const code = game.code;
      const auth = { hostToken: game.hostToken };

      const t1 = manager.joinTeam(code, 'Champagnekorkarna');
      const t2 = manager.joinTeam(code, 'Raketerna');
      const t3 = manager.joinTeam(code, 'Konfettin');

      // Runda 1: Intervallgissning (facit 100)
      const added = manager.adminAction(code, auth, {
        type: 'add_confidence_question',
        prompt: 'Hur många poäng i testfrågan?',
        unit: 'poäng',
        answer: 100,
      });
      const qId = added.confidenceQuestions![0]!.id;

      manager.adminAction(code, auth, { type: 'start_confidence_round', questionId: qId });
      // Lag 1 gissar exakt 100 (±10% = 8 + 1 exaktbonus = 9p), Lag 2 bommar, Lag 3 gissar 95 (±20% = 6p)
      manager.submitConfidenceAnswer(code, t1.teamToken, t1.team.id, 100, 10);
      manager.submitConfidenceAnswer(code, t2.teamToken, t2.team.id, 50, 5);
      manager.submitConfidenceAnswer(code, t3.teamToken, t3.team.id, 95, 20);
      manager.adminAction(code, auth, { type: 'reveal_confidence_round' });
      // Spela upp reveal igen -> får INTE skapa dublett i roundHistory
      manager.adminAction(code, auth, { type: 'reveal_confidence_round' });

      // Gå till statusskärmen
      const afterR1 = manager.adminAction(code, auth, { type: 'show_standings' });
      expect(afterR1.activeConfidenceRound).toBeNull();
      expect(afterR1.phase).toBe('active');
      expect(afterR1.roundHistory).toHaveLength(1);
      expect(afterR1.roundHistory[0]).toMatchObject({
        roundNumber: 1,
        kind: 'confidence',
        questionId: qId,
      });

      const summary1 = computeNewYearStatusSummary(afterR1.teams, afterR1.roundHistory);
      expect(summary1.roundsPlayed).toBe(1);
      expect(summary1.standings[0]?.team.id).toBe(t1.team.id);
      expect(summary1.standings[0]?.lastRoundPoints).toBe(9);
      expect(summary1.stats.some((s) => s.id === 'exact-shooter' && s.headline === 'Champagnekorkarna')).toBe(true);

      // Runda 2: Porträtt-klarnaren -> Lag 2 (som låg sist!) tar 10p på Steg 1 och klättrar till #1!
      manager.adminAction(code, auth, {
        type: 'start_portrait_round',
        questionId: 'portrait-sam-neill',
      });
      manager.submitPortraitAnswer(code, t2.teamToken, t2.team.id, 'Sam Neill');
      manager.adminAction(code, auth, { type: 'advance_portrait_step' });
      manager.submitPortraitAnswer(code, t3.teamToken, t3.team.id, 'Sam Neill'); // +6p -> totalt 12p (#1!)
      manager.adminAction(code, auth, { type: 'reveal_portrait_round' });

      const afterR2 = manager.adminAction(code, auth, { type: 'show_standings' });
      expect(afterR2.activePortraitRound).toBeNull();
      expect(afterR2.roundHistory).toHaveLength(2);

      const summary2 = computeNewYearStatusSummary(afterR2.teams, afterR2.roundHistory);
      // Poäng nu: Konfettin 12p (#1, förut #2 -> +1), Raketerna 10p (#2, förut #3 -> +1), Champagnekorkarna 9p (#3, förut #1 -> -2)
      expect(summary2.leadChangedLastRound).toBe(true);
      expect(summary2.standings.map((s) => s.team.name)).toEqual([
        'Konfettin',
        'Raketerna',
        'Champagnekorkarna',
      ]);
      expect(summary2.standings[0]?.rankDelta).toBe(1);
      expect(summary2.standings[0]?.currentStreak).toBe(2);
      expect(summary2.standings[1]?.rankDelta).toBe(1);
      expect(summary2.standings[2]?.rankDelta).toBe(-2);
      expect(summary2.stats.some((s) => s.id === 'climber')).toBe(true);
      expect(summary2.stats.some((s) => s.id === 'hot-streak' && s.headline === 'Konfettin')).toBe(true);
      expect(summary2.progression.roundNumbers).toEqual([0, 1, 2]);
      expect(summary2.progression.series.find((s) => s.teamId === t3.team.id)?.points).toEqual([0, 6, 12]);

      // Runda 3: Para ihop -> Lag 2 gör full pott (+8p)
      manager.adminAction(code, auth, { type: 'start_match_round', setId: 'match-set-1' });
      manager.adminAction(code, auth, { type: 'begin_match_answering' });
      manager.submitMatchAnswer(code, t2.teamToken, t2.team.id, {
        'robert-duvall': 'robert-duvall',
        'dolly-parton': 'dolly-parton',
        'tim-curry': 'tim-curry',
        'bonnie-tyler': 'bonnie-tyler',
      });
      manager.adminAction(code, auth, { type: 'reveal_match_round' });

      const afterR3 = manager.adminAction(code, auth, { type: 'show_standings' });
      expect(afterR3.activeMatchRound).toBeNull();
      expect(afterR3.roundHistory).toHaveLength(3);
      expect(afterR3.roundHistory[2]?.outcomes.find((o) => o.teamId === t2.team.id)).toMatchObject({
        fullSweep: true,
        points: 8,
      });

      // Reset rensar även rundhistoriken
      const resetSnap = manager.adminAction(code, auth, { type: 'reset', keepTeams: true });
      expect(resetSnap.roundHistory).toEqual([]);
      expect(resetSnap.teams.every((t) => t.score === 0)).toBe(true);
    } finally {
      manager.dispose();
    }
  });
});
