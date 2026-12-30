import { describe, expect, it } from 'vitest';
import {
  computeConfidenceInterval,
  isConfidenceHit,
  scoreConfidenceGuess,
} from '../../../shared/newYearQuiz.ts';
import { NewYearQuizManager } from '../../../server/newYearQuiz.ts';

describe('Nyårsquiz – Intervallgissning (Confidence Interval)', () => {
  it('beräknar rätt intervall, avrundning och poäng för alla marginalsteg', () => {
    expect(computeConfidenceInterval(100, 0)).toEqual({ low: 100, high: 100, marginPct: 0, points: 15 });
    expect(computeConfidenceInterval(100, 5)).toEqual({ low: 95, high: 105, marginPct: 5, points: 10 });
    expect(computeConfidenceInterval(100, 10)).toEqual({ low: 90, high: 110, marginPct: 10, points: 8 });
    expect(computeConfidenceInterval(100, 20)).toEqual({ low: 80, high: 120, marginPct: 20, points: 6 });
    expect(computeConfidenceInterval(100, 35)).toEqual({ low: 65, high: 135, marginPct: 35, points: 4 });
    expect(computeConfidenceInterval(100, 50)).toEqual({ low: 50, high: 150, marginPct: 50, points: 2 });
    expect(computeConfidenceInterval(100, 75)).toEqual({ low: 25, high: 175, marginPct: 75, points: 1 });
  });

  it('rundar utåt för små tal så även 5 med 5% ger ett synligt spann', () => {
    expect(computeConfidenceInterval(5, 5)).toEqual({ low: 4, high: 6, marginPct: 5, points: 10 });
    expect(computeConfidenceInterval(17, 10)).toEqual({ low: 15, high: 19, marginPct: 10, points: 8 });
  });

  it('räknar gränsvärden som träff (<=)', () => {
    const interval = computeConfidenceInterval(100, 10); // 90..110
    expect(isConfidenceHit(90, interval)).toBe(true);
    expect(isConfidenceHit(110, interval)).toBe(true);
    expect(isConfidenceHit(89, interval)).toBe(false);
    expect(isConfidenceHit(111, interval)).toBe(false);
  });

  it('ger +1p exaktbonus om man prickar exakt rätt svar oavsett valt intervall', () => {
    expect(scoreConfidenceGuess(100, 0, 100)).toMatchObject({ hit: true, exactHit: true, points: 16 });
    expect(scoreConfidenceGuess(100, 10, 100)).toMatchObject({ hit: true, exactHit: true, points: 9 });
    expect(scoreConfidenceGuess(100, 75, 100)).toMatchObject({ hit: true, exactHit: true, points: 2 });
    expect(scoreConfidenceGuess(98, 10, 100)).toMatchObject({ hit: true, exactHit: false, points: 8 });
  });

  it('döljer facit före reveal, tillåter sena svar för lag som inte svarat, och delar ut poäng exakt en gång', () => {
    let clock = 1_000_000;
    const manager = new NewYearQuizManager({
      statePath: null,
      adminPin: '2027',
      now: () => clock,
    });

    try {
      const game = manager.createGame({ title: 'Testspel', adminPin: '1111' });
      const code = game.code;
      const auth = { hostToken: game.hostToken };

      const t1 = manager.joinTeam(code, 'Lag A');
      const t2 = manager.joinTeam(code, 'Lag B');

      // Lägg till fråga med facit 100
      const added = manager.adminAction(code, auth, {
        type: 'add_confidence_question',
        prompt: 'Testfråga',
        unit: 'st',
        answer: 100,
      });
      const qId = added.confidenceQuestions![0]!.id;

      // Starta med 30 s timer
      manager.adminAction(code, auth, {
        type: 'start_confidence_round',
        questionId: qId,
        timeLimitSec: 30,
      });

      // Skärmen får INTE se facit före reveal
      const screenBefore = manager.getSnapshot(code, 'screen');
      expect(screenBefore.activeConfidenceRound?.answer).toBeUndefined();
      expect(screenBefore.activeConfidenceRound?.results).toBeUndefined();

      // Lag A svarar 100 med 0% (15p) och kan uppdatera innan tiden går ut
      manager.submitConfidenceAnswer(code, t1.teamToken, t1.team.id, 95, 10);
      manager.submitConfidenceAnswer(code, t1.teamToken, t1.team.id, 100, 0);

      // Tiden går ut (31 s)
      clock += 31_000;

      // Lag A har redan svarat -> kan inte ändra efter tiden gått ut
      expect(() =>
        manager.submitConfidenceAnswer(code, t1.teamToken, t1.team.id, 100, 5)
      ).toThrow(/Tiden har gått ut/);

      // Lag B har INTE svarat än -> får fortfarande chansen att skicka in innan låsning!
      manager.submitConfidenceAnswer(code, t2.teamToken, t2.team.id, 92, 10); // 82..102 -> träff (8p)

      // Quizmaster låser -> nu kan ingen ändra
      manager.adminAction(code, auth, { type: 'lock_confidence_round' });
      expect(() =>
        manager.submitConfidenceAnswer(code, t2.teamToken, t2.team.id, 100, 0)
      ).toThrow(/låst/);

      // Steg 1: Visa gissningar (paus före facit) -> inga spoilers & inga poäng utdelade ännu
      manager.adminAction(code, auth, { type: 'reveal_confidence_guesses' });
      const screenGuesses = manager.getSnapshot(code, 'screen');
      expect(screenGuesses.activeConfidenceRound?.status).toBe('guesses_revealed');
      expect(screenGuesses.activeConfidenceRound?.answer).toBeUndefined();
      expect(screenGuesses.activeConfidenceRound?.results).toHaveLength(2);
      expect(screenGuesses.activeConfidenceRound?.results?.[0]?.hit).toBeUndefined();
      expect(screenGuesses.teams.find((t) => t.id === t1.team.id)?.score).toBe(0);

      // Steg 2: Avslöja facit -> poäng delas ut (Lag A exakt 100 med 0% = 15 + 1 exaktbonus = 16p)
      const revealed = manager.adminAction(code, auth, { type: 'reveal_confidence_round' });
      expect(revealed.activeConfidenceRound?.status).toBe('revealed');
      expect(revealed.activeConfidenceRound?.answer).toBe(100);
      expect(revealed.teams.find((t) => t.id === t1.team.id)?.score).toBe(16);
      expect(revealed.teams.find((t) => t.id === t2.team.id)?.score).toBe(8);

      // Att spela upp reveal igen får INTE dubbelräkna poängen
      const replayed = manager.adminAction(code, auth, { type: 'reveal_confidence_round' });
      expect(replayed.teams.find((t) => t.id === t1.team.id)?.score).toBe(16);
      expect(replayed.teams.find((t) => t.id === t2.team.id)?.score).toBe(8);
    } finally {
      manager.dispose();
    }
  });
});
