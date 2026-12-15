import { describe, expect, it } from 'vitest';
import type { Person } from '../../types/person.ts';
import {
  createInitialGameSessionState,
  evaluateRoundCompletion,
  gameSessionReducer,
} from '../gameSessionReducer.ts';

function makePerson(id: string, tier: Person['tier'] = 'standard', living = false): Person {
  return {
    id,
    name: { sv: `Person ${id}`, en: `Person ${id}` },
    description: { sv: 'beskrivning', en: 'description' },
    birthDate: { iso: '1800-01-01', year: 1800, precision: 'year', calendar: 'gregorian' },
    deathDate: living ? null : { iso: '1870-01-01', year: 1870, precision: 'year', calendar: 'gregorian' },
    birthPlace: { id: 'Q1754', name: { sv: 'Stockholm', en: 'Stockholm' }, coord: [59.33, 18.06] },
    deathPlace: living ? null : { id: 'Q1754', name: { sv: 'Stockholm', en: 'Stockholm' }, coord: [59.33, 18.06] },
    sitelinks: 50,
    tier,
    swedish: true,
    occupations: [],
    citizenship: [],
    causeOfDeath: [],
    mannerOfDeath: [],
    notableWorks: [],
    image: null,
    wiki: {},
  };
}

describe('gameSessionReducer & round completion', () => {
  const people = [
    makePerson('Q0', 'easy'),
    makePerson('Q1', 'standard'),
    makePerson('Q2', 'hard'),
    makePerson('Q3', 'very_hard'),
    makePerson('Q4', 'standard'),
    makePerson('Q5', 'standard'),
    makePerson('Q6', 'standard', true),
  ];

  it('defaults to easy + standard tiers and awards 800 base points for easy rounds', () => {
    let state = createInitialGameSessionState({
      allPeople: people,
      initialSession: null,
      initialPersonId: 'Q0', // easy = 800 base
    });
    expect(state.filters.tiers).toEqual(['easy', 'standard']);
    const completion = evaluateRoundCompletion(state, 'solved', 'sv');
    expect(completion.roundRecord.score).toBe(800);
    state = gameSessionReducer(state, { type: 'FINALIZE_ROUND', outcome: 'solved' });
    expect(state.earnedRoundScore).toBe(800);
  });

  it('handles freeplay clue purchases, wrong guesses (deduplicated), and solved scoring', () => {
    let state = createInitialGameSessionState({
      allPeople: people,
      initialSession: null,
      initialPersonId: 'Q2', // hard = 1200 base
    });
    expect(state.mode).toBe('freeplay');
    expect(state.currentPerson.id).toBe('Q2');

    // Buy occupation (-150) and add one wrong guess (-100), duplicate wrong guess ignored
    state = gameSessionReducer(state, { type: 'TOGGLE_CLUE', clue: 'occupation', isFree: false });
    state = gameSessionReducer(state, { type: 'ADD_WRONG_GUESS', person: people[0]! });
    state = gameSessionReducer(state, { type: 'ADD_WRONG_GUESS', person: people[0]! });
    expect(state.wrongGuesses).toHaveLength(1);

    const completion = evaluateRoundCompletion(state, 'solved', 'sv');
    expect(completion.roundRecord.score).toBe(1200 - 150 - 100);
    expect(completion.roundRecord.isSolved).toBe(true);
    expect(completion.matchRecord).toBeNull();

    state = gameSessionReducer(state, { type: 'FINALIZE_ROUND', outcome: 'solved' });
    expect(state.isSolved).toBe(true);
    expect(state.earnedRoundScore).toBe(950);
  });

  it('grants free profile clue to living figures and records 0 points on surrender', () => {
    let state = createInitialGameSessionState({
      allPeople: people,
      initialSession: null,
      initialPersonId: 'Q6',
    });
    expect(state.expandedClues).toEqual(['profile']);

    // Toggling free clue only collapses/expands without purchasing
    state = gameSessionReducer(state, { type: 'TOGGLE_CLUE', clue: 'profile', isFree: true });
    expect(state.purchasedClues).toEqual([]);
    expect(state.expandedClues).toEqual([]);

    const completion = evaluateRoundCompletion(state, 'surrendered', 'en');
    expect(completion.roundRecord.score).toBe(0);
    expect(completion.roundRecord.isSolved).toBe(false);

    state = gameSessionReducer(state, { type: 'FINALIZE_ROUND', outcome: 'surrendered' });
    expect(state.isSurrendered).toBe(true);
    expect(state.earnedRoundScore).toBe(0);
  });

  it('emits matchRecord on final round of a 5-round match, but NOT for custom quizzes', () => {
    const five = people.slice(0, 5);
    let matchState = createInitialGameSessionState({ allPeople: people, initialSession: null });
    matchState = gameSessionReducer(matchState, {
      type: 'START_MATCH',
      filters: matchState.filters,
      rounds: five,
    });
    expect(matchState.mode).toBe('match');

    for (let i = 0; i < 4; i++) {
      const midCompletion = evaluateRoundCompletion(matchState, 'solved', 'sv');
      expect(midCompletion.matchRecord).toBeNull();
      matchState = gameSessionReducer(matchState, { type: 'FINALIZE_ROUND', outcome: 'solved' });
      matchState = gameSessionReducer(matchState, { type: 'NEXT_MATCH_ROUND' });
    }
    const finalMatchCompletion = evaluateRoundCompletion(matchState, 'solved', 'sv');
    expect(finalMatchCompletion.matchRecord).not.toBeNull();
    expect(finalMatchCompletion.matchRecord?.rounds).toHaveLength(5);

    // Custom quiz with 2 people: should NEVER emit a 5-round matchRecord
    let customState = createInitialGameSessionState({ allPeople: people, initialSession: null });
    customState = gameSessionReducer(customState, {
      type: 'START_CUSTOM_QUIZ',
      quiz: { id: 'Abc12345', name: 'My Custom Quiz' },
      rounds: people.slice(0, 2),
    });
    expect(customState.mode).toBe('custom');

    const r1 = evaluateRoundCompletion(customState, 'solved', 'sv');
    expect(r1.roundRecord.isSolved).toBe(true);
    expect(r1.matchRecord).toBeNull();
    customState = gameSessionReducer(customState, { type: 'FINALIZE_ROUND', outcome: 'solved' });
    customState = gameSessionReducer(customState, { type: 'NEXT_MATCH_ROUND' });

    const r2 = evaluateRoundCompletion(customState, 'solved', 'sv');
    expect(r2.roundRecord.isSolved).toBe(true);
    expect(r2.matchRecord).toBeNull();
  });

  it('restores a persisted 5-round match when initialPersonId is cleared to null', () => {
    const restored = createInitialGameSessionState({
      allPeople: people,
      initialPersonId: null,
      initialSession: {
        version: 3,
        savedAt: Date.now(),
        selectedTiers: ['easy', 'standard'],
        selectedCenturies: [],
        lifeStatuses: ['historical'],
        selectedCountries: [],
        countryMatchMode: 'any',
        requireBothCoords: true,
        showGhostPins: true,
        currentPersonId: 'Q1',
        purchasedClues: ['profile'],
        expandedClues: ['profile'],
        isSolved: false,
        isSurrendered: false,
        earnedRoundScore: null,
        deductionsAtEnd: null,
        wrongGuessIds: [],
        isMatchActive: true,
        matchRoundIds: ['Q0', 'Q1', 'Q2', 'Q4', 'Q5'],
        currentRoundIndex: 1,
        matchResults: [
          {
            personId: 'Q0',
            score: 800,
            isSolved: true,
            cluesUsed: [],
            wrongGuessesCount: 0,
          },
        ],
        isMatchSummaryOpen: false,
      },
    });
    expect(restored.mode).toBe('match');
    expect(restored.currentPerson.id).toBe('Q1');
    expect(restored.currentRoundIndex).toBe(1);
    expect(restored.matchResults).toHaveLength(1);
  });
});
