import { describe, expect, it } from 'vitest';
import { isPortraitGuessCorrect } from '../../../shared/newYearQuiz.ts';
import { NewYearQuizManager } from '../../../server/newYearQuiz.ts';

describe('Nyårsquiz – Porträtt-klarnaren (3 steg)', () => {
  it('godkänner exakta namn, alias och mindre stavfel', () => {
    expect(isPortraitGuessCorrect('Dolly Parton', 'Dolly Parton', ['Dolly', 'Parton'])).toBe(true);
    expect(isPortraitGuessCorrect('dolly', 'Dolly Parton', ['Dolly', 'Parton'])).toBe(true);
    expect(isPortraitGuessCorrect('Micheal Caine', 'Michael Caine', ['Caine'])).toBe(true);
    expect(isPortraitGuessCorrect('Waren Buffet', 'Warren Buffett', ['Buffett', 'Buffet'])).toBe(true);
    expect(isPortraitGuessCorrect('Kung Harald', 'Harald V av Norge', ['Kung Harald', 'Harald V'])).toBe(true);
    expect(isPortraitGuessCorrect('Elvis Presley', 'Dolly Parton', ['Dolly'])).toBe(false);
    expect(isPortraitGuessCorrect('do', 'Dolly Parton', ['Dolly'])).toBe(false);
  });

  it('stegar igenom 3 steg (10p / 6p / 3p), döljer facit före reveal och delar ut poäng en gång', () => {
    const manager = new NewYearQuizManager({ statePath: null, adminPin: '2027' });

    try {
      const t1 = manager.joinTeam('Lag A');
      const t2 = manager.joinTeam('Lag B');
      const t3 = manager.joinTeam('Lag C');

      // Starta Dolly Parton på Steg 1 (10p)
      manager.adminAction('2027', {
        type: 'start_portrait_round',
        questionId: 'portrait-dolly-parton',
      });

      const screenStep1 = manager.getSnapshot('screen');
      expect(screenStep1.activePortraitRound?.step).toBe(1);
      expect(screenStep1.activePortraitRound?.visibleClues).toHaveLength(1);
      expect(screenStep1.activePortraitRound?.answerName).toBeUndefined();

      // Lag A låser in rätt på Steg 1 (10p) och får inte ändra efteråt
      manager.submitPortraitAnswer(t1.teamToken, t1.team.id, 'Dolly Parton');
      expect(() =>
        manager.submitPortraitAnswer(t1.teamToken, t1.team.id, 'Clint Eastwood')
      ).toThrow(/redan låst/);

      // Steg 2 (6p) -> Lag B låser in med litet stavfel ("Doly Parton")
      manager.adminAction('2027', { type: 'advance_portrait_step' });
      expect(manager.getSnapshot('screen').activePortraitRound?.visibleClues).toHaveLength(2);
      manager.submitPortraitAnswer(t2.teamToken, t2.team.id, 'Doly Parton');

      // Steg 3 (3p) -> Lag C gissar fel
      manager.adminAction('2027', { type: 'advance_portrait_step' });
      expect(manager.getSnapshot('screen').activePortraitRound?.visibleClues).toHaveLength(3);
      manager.submitPortraitAnswer(t3.teamToken, t3.team.id, 'Madonna');

      // Avslöja facit
      const revealed = manager.adminAction('2027', { type: 'reveal_portrait_round' });
      expect(revealed.activePortraitRound?.status).toBe('revealed');
      expect(revealed.activePortraitRound?.answerName).toBe('Dolly Parton');
      expect(revealed.teams.find((t) => t.id === t1.team.id)?.score).toBe(10);
      expect(revealed.teams.find((t) => t.id === t2.team.id)?.score).toBe(6);
      expect(revealed.teams.find((t) => t.id === t3.team.id)?.score).toBe(0);

      // Reveal igen får inte dubbelräkna
      const again = manager.adminAction('2027', { type: 'reveal_portrait_round' });
      expect(again.teams.find((t) => t.id === t1.team.id)?.score).toBe(10);
    } finally {
      manager.dispose();
    }
  });
});
