import { loc, type Lang, type Person, type Tier } from '../types/person.ts';
import {
  computeRoundDeductions,
  computeRoundScore,
  getFreeClues,
  type ClueType,
} from '../../shared/scoring.ts';
import type { CustomQuiz, SubmitScoreResponse } from './customQuiz.ts';
import {
  filterPlayablePeople,
  normalizeTierList,
  type CountryMatchMode,
  type GameFilters,
  type LifeStatusOption,
} from './filters.ts';
import type { SavedMatchRecord, SavedRoundRecord } from './profileStore.ts';
import type { PersistedGeoSession } from './sessionPersistence.ts';

export type GameMode = 'freeplay' | 'match' | 'custom';

export interface MatchRoundResult {
  person: Person;
  score: number;
  isSolved: boolean;
  cluesUsed: ClueType[];
  wrongGuessesCount: number;
}

export interface GameSessionState {
  filters: GameFilters;
  showGhostPins: boolean;
  currentPerson: Person;
  purchasedClues: ClueType[];
  expandedClues: ClueType[];
  isSolved: boolean;
  isSurrendered: boolean;
  earnedRoundScore: number | null;
  deductionsAtEnd: { cluesCost: number; wrongCost: number } | null;
  wrongGuesses: Person[];
  mode: GameMode;
  matchRounds: Person[];
  currentRoundIndex: number;
  matchResults: MatchRoundResult[];
  isMatchSummaryOpen: boolean;
  activeCustomQuiz: { id: string; name: string } | null;
  customQuizSubmission: SubmitScoreResponse | null;
}

export type GameSessionAction =
  | { type: 'NEXT_PERSON'; person: Person }
  | { type: 'TOGGLE_CLUE'; clue: ClueType; isFree: boolean }
  | { type: 'ADD_WRONG_GUESS'; person: Person }
  | { type: 'FINALIZE_ROUND'; outcome: 'solved' | 'surrendered' }
  | { type: 'APPLY_FREE_PLAY'; filters: GameFilters; nextPerson?: Person }
  | { type: 'START_MATCH'; filters: GameFilters; rounds: Person[] }
  | { type: 'START_CUSTOM_QUIZ'; quiz: { id: string; name: string }; rounds: Person[] }
  | { type: 'NEXT_MATCH_ROUND' }
  | { type: 'OPEN_MATCH_SUMMARY'; open: boolean }
  | { type: 'CANCEL_MATCH' }
  | { type: 'SET_SHOW_GHOST_PINS'; show: boolean }
  | { type: 'SET_CUSTOM_QUIZ_SUBMISSION'; submission: SubmitScoreResponse | null };

export function pickRandomPreferUnsolved(
  pool: Person[],
  allPeople: Person[],
  solvedPersonIds?: Set<string>,
  rand: () => number = Math.random
): Person {
  const unsolved = solvedPersonIds ? pool.filter((p) => !solvedPersonIds.has(p.id)) : pool;
  const source = unsolved.length > 0 ? unsolved : pool;
  return source[Math.floor(rand() * source.length)] || allPeople[0]!;
}

export function createInitialGameSessionState(params: {
  allPeople: Person[];
  initialSession: PersistedGeoSession | null;
  initialPersonId?: string | null;
}): GameSessionState {
  const { allPeople, initialSession, initialPersonId } = params;
  const byId = new Map(allPeople.map((p) => [p.id, p]));

  const filters: GameFilters = {
    tiers: normalizeTierList(initialSession?.selectedTiers),
    centuries: initialSession?.selectedCenturies ?? [],
    lifeStatuses:
      initialSession?.lifeStatuses?.length
        ? (initialSession.lifeStatuses as LifeStatusOption[])
        : ['historical'],
    countries: initialSession?.selectedCountries ?? [],
    countryMatchMode: (initialSession?.countryMatchMode as CountryMatchMode) ?? 'any',
    requireBothCoords: initialSession?.requireBothCoords ?? true,
  };

  const eligible = filterPlayablePeople(allPeople, filters);

  let currentPerson: Person | undefined;
  if (initialPersonId) {
    currentPerson = byId.get(initialPersonId);
  }
  if (!currentPerson && initialSession) {
    currentPerson = byId.get(initialSession.currentPersonId);
  }
  if (!currentPerson) {
    currentPerson =
      byId.get('Q762') ||
      byId.get('Q55767') ||
      eligible[Math.floor(Math.random() * eligible.length)] ||
      allPeople[0]!;
  }

  const purchasedClues = (initialSession?.purchasedClues ?? []) as ClueType[];
  const expandedClues = initialSession?.expandedClues
    ? (initialSession.expandedClues as ClueType[])
    : getFreeClues(currentPerson);

  const wrongGuesses = (initialSession?.wrongGuessIds ?? [])
    .map((id) => byId.get(id))
    .filter((p): p is Person => !!p);

  const hasSavedMatch = Boolean(initialSession?.isMatchActive);
  const activeCustomQuiz =
    hasSavedMatch && initialSession?.customQuizId
      ? { id: initialSession.customQuizId, name: initialSession.customQuizName ?? '' }
      : null;

  const mode: GameMode = hasSavedMatch ? (activeCustomQuiz ? 'custom' : 'match') : 'freeplay';

  const matchRounds =
    hasSavedMatch && initialSession?.matchRoundIds
      ? initialSession.matchRoundIds.map((id) => byId.get(id)).filter((p): p is Person => !!p)
      : [];

  const matchResults: MatchRoundResult[] =
    hasSavedMatch && initialSession?.matchResults
      ? initialSession.matchResults
          .map((r) => {
            const person = byId.get(r.personId);
            if (!person) return null;
            return {
              person,
              score: r.score,
              isSolved: r.isSolved,
              cluesUsed: r.cluesUsed as ClueType[],
              wrongGuessesCount: r.wrongGuessesCount,
            };
          })
          .filter((r): r is MatchRoundResult => !!r)
      : [];

  return {
    filters,
    showGhostPins: initialSession?.showGhostPins ?? true,
    currentPerson,
    purchasedClues,
    expandedClues,
    isSolved: initialSession?.isSolved ?? false,
    isSurrendered: initialSession?.isSurrendered ?? false,
    earnedRoundScore: initialSession?.earnedRoundScore ?? null,
    deductionsAtEnd: initialSession?.deductionsAtEnd ?? null,
    wrongGuesses,
    mode,
    matchRounds,
    currentRoundIndex: initialSession?.currentRoundIndex ?? 0,
    matchResults,
    isMatchSummaryOpen: initialSession?.isMatchSummaryOpen ?? false,
    activeCustomQuiz,
    customQuizSubmission: activeCustomQuiz ? initialSession?.customQuizSubmission ?? null : null,
  };
}

function resetRoundFields(state: GameSessionState, person: Person): GameSessionState {
  return {
    ...state,
    currentPerson: person,
    purchasedClues: [],
    expandedClues: getFreeClues(person),
    isSolved: false,
    isSurrendered: false,
    earnedRoundScore: null,
    deductionsAtEnd: null,
    wrongGuesses: [],
  };
}

export function evaluateRoundCompletion(
  state: GameSessionState,
  outcome: 'solved' | 'surrendered',
  lang: Lang
): {
  roundRecord: Omit<SavedRoundRecord, 'id' | 'date'>;
  matchRecord: Omit<SavedMatchRecord, 'id' | 'date'> | null;
} {
  const isSolved = outcome === 'solved';
  const score = isSolved
    ? computeRoundScore(state.currentPerson.tier, state.purchasedClues, state.wrongGuesses.length)
    : 0;

  const roundRecord: Omit<SavedRoundRecord, 'id' | 'date'> = {
    personId: state.currentPerson.id,
    personName: loc(state.currentPerson.name, lang, 'Okänd'),
    tier: state.currentPerson.tier as Tier,
    score,
    isSolved,
    cluesUsedCount: state.purchasedClues.length,
    wrongGuessesCount: state.wrongGuesses.length,
  };

  let matchRecord: Omit<SavedMatchRecord, 'id' | 'date'> | null = null;
  const matchLength = state.matchRounds.length || 5;
  const lastRoundIndex = matchLength - 1;

  // Endast ordinarie 5-rondersmatcher sparas i matchHistory (egna quiz har sin egen topplista
  // och ska inte snedvrida "Bästa 5-rondsmatch").
  if (state.mode === 'match' && state.currentRoundIndex === lastRoundIndex) {
    const newResult: MatchRoundResult = {
      person: state.currentPerson,
      score,
      isSolved,
      cluesUsed: [...state.purchasedClues],
      wrongGuessesCount: state.wrongGuesses.length,
    };
    const updatedResults = [...state.matchResults, newResult];
    matchRecord = {
      totalScore: updatedResults.reduce((acc, r) => acc + r.score, 0),
      solvedCount: updatedResults.filter((r) => r.isSolved).length,
      tierFilter: state.filters.tiers.join(','),
      centuryFilter: state.filters.centuries.length === 0 ? 'all' : state.filters.centuries.join(','),
      swedishOnly: state.filters.countries.length === 1 && state.filters.countries[0] === 'Q34',
      rounds: updatedResults.map((r) => ({
        personId: r.person.id,
        personName: loc(r.person.name, lang, 'Okänd'),
        score: r.score,
        isSolved: r.isSolved,
      })),
    };
  }

  return { roundRecord, matchRecord };
}

export function gameSessionReducer(state: GameSessionState, action: GameSessionAction): GameSessionState {
  switch (action.type) {
    case 'NEXT_PERSON':
      return resetRoundFields(state, action.person);

    case 'TOGGLE_CLUE': {
      const { clue, isFree } = action;
      const alreadyPurchased = state.purchasedClues.includes(clue);
      if (!state.isSolved && !state.isSurrendered && !alreadyPurchased && !isFree) {
        return {
          ...state,
          purchasedClues: [...state.purchasedClues, clue],
          expandedClues: state.expandedClues.includes(clue)
            ? state.expandedClues
            : [...state.expandedClues, clue],
        };
      }
      const expanded = state.expandedClues.includes(clue)
        ? state.expandedClues.filter((c) => c !== clue)
        : [...state.expandedClues, clue];
      return { ...state, expandedClues: expanded };
    }

    case 'ADD_WRONG_GUESS': {
      if (state.wrongGuesses.some((wg) => wg.id === action.person.id)) return state;
      return { ...state, wrongGuesses: [action.person, ...state.wrongGuesses] };
    }

    case 'FINALIZE_ROUND': {
      if (state.isSolved || state.isSurrendered) return state;
      const isSolved = action.outcome === 'solved';
      const deductions = computeRoundDeductions(state.purchasedClues, state.wrongGuesses.length);
      const finalScore = isSolved
        ? computeRoundScore(state.currentPerson.tier, state.purchasedClues, state.wrongGuesses.length)
        : 0;

      let nextMatchResults = state.matchResults;
      if (state.mode !== 'freeplay') {
        const entry: MatchRoundResult = {
          person: state.currentPerson,
          score: finalScore,
          isSolved,
          cluesUsed: [...state.purchasedClues],
          wrongGuessesCount: state.wrongGuesses.length,
        };
        nextMatchResults = [...state.matchResults, entry];
      }

      return {
        ...state,
        isSolved,
        isSurrendered: !isSolved,
        earnedRoundScore: finalScore,
        deductionsAtEnd: deductions,
        matchResults: nextMatchResults,
      };
    }

    case 'APPLY_FREE_PLAY': {
      const nextBase: GameSessionState = { ...state, filters: action.filters };
      return action.nextPerson ? resetRoundFields(nextBase, action.nextPerson) : nextBase;
    }

    case 'START_MATCH': {
      const first = action.rounds[0];
      if (!first) return state;
      return resetRoundFields(
        {
          ...state,
          filters: action.filters,
          mode: 'match',
          matchRounds: action.rounds,
          currentRoundIndex: 0,
          matchResults: [],
          isMatchSummaryOpen: false,
          activeCustomQuiz: null,
          customQuizSubmission: null,
        },
        first
      );
    }

    case 'START_CUSTOM_QUIZ': {
      const first = action.rounds[0];
      if (!first) return state;
      return resetRoundFields(
        {
          ...state,
          mode: 'custom',
          matchRounds: action.rounds,
          currentRoundIndex: 0,
          matchResults: [],
          isMatchSummaryOpen: false,
          activeCustomQuiz: action.quiz,
          customQuizSubmission: null,
        },
        first
      );
    }

    case 'NEXT_MATCH_ROUND': {
      const matchLength = state.matchRounds.length || 5;
      const nextIdx = state.currentRoundIndex + 1;
      if (nextIdx < matchLength && state.matchRounds[nextIdx]) {
        return resetRoundFields({ ...state, currentRoundIndex: nextIdx }, state.matchRounds[nextIdx]!);
      }
      return { ...state, isMatchSummaryOpen: true };
    }

    case 'OPEN_MATCH_SUMMARY':
      return { ...state, isMatchSummaryOpen: action.open };

    case 'CANCEL_MATCH':
      return {
        ...state,
        mode: 'freeplay',
        matchRounds: [],
        matchResults: [],
        currentRoundIndex: 0,
        isMatchSummaryOpen: false,
        activeCustomQuiz: null,
        customQuizSubmission: null,
      };

    case 'SET_SHOW_GHOST_PINS':
      return { ...state, showGhostPins: action.show };

    case 'SET_CUSTOM_QUIZ_SUBMISSION':
      return { ...state, customQuizSubmission: action.submission };
  }
}

export function buildPersistableSession(state: GameSessionState): Omit<PersistedGeoSession, 'version' | 'savedAt'> {
  return {
    selectedTiers: state.filters.tiers,
    selectedCenturies: state.filters.centuries,
    lifeStatuses: state.filters.lifeStatuses,
    selectedCountries: state.filters.countries,
    countryMatchMode: state.filters.countryMatchMode,
    requireBothCoords: state.filters.requireBothCoords,
    showGhostPins: state.showGhostPins,
    currentPersonId: state.currentPerson.id,
    purchasedClues: state.purchasedClues,
    expandedClues: state.expandedClues,
    isSolved: state.isSolved,
    isSurrendered: state.isSurrendered,
    earnedRoundScore: state.earnedRoundScore,
    deductionsAtEnd: state.deductionsAtEnd,
    wrongGuessIds: state.wrongGuesses.map((p) => p.id),
    isMatchActive: state.mode !== 'freeplay',
    matchRoundIds: state.matchRounds.map((p) => p.id),
    currentRoundIndex: state.currentRoundIndex,
    matchResults: state.matchResults.map((r) => ({
      personId: r.person.id,
      score: r.score,
      isSolved: r.isSolved,
      cluesUsed: r.cluesUsed,
      wrongGuessesCount: r.wrongGuessesCount,
    })),
    isMatchSummaryOpen: state.isMatchSummaryOpen,
    customQuizId: state.activeCustomQuiz?.id ?? null,
    customQuizName: state.activeCustomQuiz?.name ?? null,
    customQuizSubmission: state.customQuizSubmission,
  };
}

export function toPersistedAppCustomQuiz(quiz: CustomQuiz): { id: string; name: string } {
  return { id: quiz.id, name: quiz.name };
}
