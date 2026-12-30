import { describe, expect, it } from 'vitest';
import { NewYearQuizManager } from '../../../server/newYearQuiz.ts';

describe('Nyårsquiz – Flera samtidiga spelomgångar (Multi-game)', () => {
  it('håller lag, poäng, aktiva frågor och admin-behörighet helt isolerade mellan spel', () => {
    const manager = new NewYearQuizManager({ statePath: null, adminPin: '9999' });

    try {
      const gameA = manager.createGame({ title: 'Spel hos Ante', adminPin: '1111' });
      const gameB = manager.createGame({ title: 'Spel hos Lisa', adminPin: '2222' });

      expect(gameA.code).not.toBe(gameB.code);
      expect(gameA.code).toHaveLength(4);
      expect(gameB.code).toHaveLength(4);

      // Samma lagnamn får finnas i olika spel samtidigt
      const teamA = manager.joinTeam(gameA.code, 'Champagnekorkarna');
      const teamB = manager.joinTeam(gameB.code, 'Champagnekorkarna');

      // Spel A:s PIN får INTE styra Spel B
      expect(() =>
        manager.adminAction(gameB.code, { pin: '1111' }, { type: 'set_phase', phase: 'active' })
      ).toThrow(/Fel admin-PIN/);

      // Spel A:s hostToken får INTE styra Spel B
      expect(() =>
        manager.adminAction(gameB.code, { hostToken: gameA.hostToken }, { type: 'set_phase', phase: 'active' })
      ).toThrow(/Fel admin-PIN/);

      // Starta olika frågetyper samtidigt i Spel A och Spel B
      manager.adminAction(gameA.code, { hostToken: gameA.hostToken }, {
        type: 'start_confidence_round',
        questionId: gameA.snapshot.confidenceQuestions![0]!.id,
      });
      manager.adminAction(gameB.code, { pin: '2222' }, {
        type: 'start_portrait_round',
        questionId: 'portrait-sam-neill',
      });

      // Lag A kan inte skicka svar in i Spel B
      expect(() =>
        manager.submitPortraitAnswer(gameB.code, teamA.teamToken, teamA.team.id, 'Sam Neill')
      ).toThrow(/Laget hittades inte/);

      // Lag B svarar rätt i Spel B -> påverkar inte Spel A
      manager.submitPortraitAnswer(gameB.code, teamB.teamToken, teamB.team.id, 'Sam Neill');
      manager.adminAction(gameB.code, { pin: '2222' }, { type: 'reveal_portrait_round' });

      const snapA = manager.getSnapshot(gameA.code, 'screen');
      const snapB = manager.getSnapshot(gameB.code, 'screen');

      expect(snapA.activeConfidenceRound).not.toBeNull();
      expect(snapA.activePortraitRound).toBeNull();
      expect(snapA.teams).toHaveLength(1);
      expect(snapA.teams[0]!.score).toBe(0);

      expect(snapB.activeConfidenceRound).toBeNull();
      expect(snapB.activePortraitRound?.status).toBe('revealed');
      expect(snapB.teams).toHaveLength(1);
      expect(snapB.teams[0]!.score).toBe(10);
    } finally {
      manager.dispose();
    }
  });
});
