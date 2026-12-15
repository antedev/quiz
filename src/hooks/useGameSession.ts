import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { type Lang, type Person } from '../types/person.ts';
import { computeRoundScore, getFreeClues, type ClueType } from '../../shared/scoring.ts';
import type { CustomQuiz, SubmitScoreResponse } from '../engine/customQuiz.ts';
import { filterPlayablePeople, type GameFilters } from '../engine/filters.ts';
import {
  buildPersistableSession,
  createInitialGameSessionState,
  evaluateRoundCompletion,
  gameSessionReducer,
  pickRandomPreferUnsolved,
} from '../engine/gameSessionReducer.ts';
import type { SavedMatchRecord, SavedRoundRecord } from '../engine/profileStore.ts';
import { loadGeoSession, saveGeoSession } from '../engine/sessionPersistence.ts';
import { getPersonWikipediaSummary, type WikiSummaryData } from '../engine/wikipedia.ts';

interface UseGameSessionParams {
  allPeople: Person[];
  lang: Lang;
  initialPersonId?: string | null;
  onInitialPersonConsumed?: () => void;
  solvedPersonIds?: Set<string>;
  customQuiz?: { quiz: CustomQuiz; startNonce: number } | null;
  onRoundComplete?: (round: Omit<SavedRoundRecord, 'id' | 'date'>) => void;
  onMatchComplete?: (match: Omit<SavedMatchRecord, 'id' | 'date'>) => void;
  onExitCustomQuiz?: () => void;
  onRoundEndedUi?: () => void;
  onRoundStartedUi?: () => void;
}

export function useGameSession({
  allPeople,
  lang,
  initialPersonId,
  onInitialPersonConsumed,
  solvedPersonIds,
  customQuiz,
  onRoundComplete,
  onMatchComplete,
  onExitCustomQuiz,
  onRoundEndedUi,
  onRoundStartedUi,
}: UseGameSessionParams) {
  const [initialSession] = useState(() => {
    const s = loadGeoSession();
    if (!s) return null;
    if (initialPersonId && s.currentPersonId !== initialPersonId) return null;
    return allPeople.some((p) => p.id === s.currentPersonId) ? s : null;
  });

  const [state, dispatch] = useReducer(
    gameSessionReducer,
    { allPeople, initialSession, initialPersonId },
    createInitialGameSessionState
  );

  const [wikiData, setWikiData] = useState<WikiSummaryData | null>(null);
  const [wikiLoading, setWikiLoading] = useState(false);

  const eligiblePeople = useMemo(
    () => filterPlayablePeople(allPeople, state.filters),
    [allPeople, state.filters]
  );

  const purchasedCluesSet = useMemo(() => new Set(state.purchasedClues), [state.purchasedClues]);
  const expandedCluesSet = useMemo(() => new Set(state.expandedClues), [state.expandedClues]);
  const freeCluesSet = useMemo(() => new Set(getFreeClues(state.currentPerson)), [state.currentPerson]);

  // Synka sessionen till localStorage vid förändring
  useEffect(() => {
    saveGeoSession(buildPersistableSession(state));
  }, [state]);

  // Rensa Wikipedia-cache när språk eller person byts
  useEffect(() => {
    setWikiData(null);
    setWikiLoading(false);
  }, [lang, state.currentPerson.id]);

  const shouldLoadWiki =
    purchasedCluesSet.has('wikiSummary') ||
    expandedCluesSet.has('wikiSummary') ||
    state.isSolved ||
    state.isSurrendered;

  // Hämta Wikipedia-sammanfattning först när ledtråden öppnas eller ronden avslutas
  useEffect(() => {
    if (!shouldLoadWiki) return;

    let cancelled = false;
    setWikiLoading(true);
    getPersonWikipediaSummary(state.currentPerson, lang)
      .then((data) => {
        if (!cancelled) setWikiData(data);
      })
      .finally(() => {
        if (!cancelled) setWikiLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shouldLoadWiki, state.currentPerson, lang]);

  const cancelMatch = useCallback(() => {
    if (state.activeCustomQuiz) onExitCustomQuiz?.();
    dispatch({ type: 'CANCEL_MATCH' });
  }, [state.activeCustomQuiz, onExitCustomQuiz]);

  const nextPerson = useCallback(
    (specified?: Person, overridePool?: Person[]) => {
      let next: Person;
      if (specified) {
        next = specified;
      } else {
        const pool = overridePool ?? eligiblePeople;
        const candidates = pool.filter((p) => p.id !== state.currentPerson.id);
        next = pickRandomPreferUnsolved(
          candidates.length > 0 ? candidates : pool,
          allPeople,
          solvedPersonIds
        );
      }
      dispatch({ type: 'NEXT_PERSON', person: next });
      onRoundStartedUi?.();
    },
    [eligiblePeople, state.currentPerson.id, allPeople, solvedPersonIds, onRoundStartedUi]
  );

  // Starta person vald via "Spela som gåta i GeoGuesser" (konsumeras en gång så tab-byten inte raderar matcher)
  useEffect(() => {
    if (!initialPersonId) return;
    const found = allPeople.find((p) => p.id === initialPersonId);
    if (found && found.id !== state.currentPerson.id) {
      if (state.mode !== 'freeplay') {
        cancelMatch();
      }
      nextPerson(found);
    }
    onInitialPersonConsumed?.();
  }, [initialPersonId]); // eslint-disable-line react-hooks/exhaustive-deps

  const prevCustomQuizRef = useRef(customQuiz);
  useEffect(() => {
    const prev = prevCustomQuizRef.current;
    prevCustomQuizRef.current = customQuiz;
    if (prev && !customQuiz && state.mode === 'custom') {
      dispatch({ type: 'CANCEL_MATCH' });
    }
  }, [customQuiz, state.mode]);

  const startCustomQuiz = useCallback(
    (quiz: { id: string; name: string }, persons: Person[]) => {
      if (persons.length === 0) return;
      dispatch({ type: 'START_CUSTOM_QUIZ', quiz, rounds: persons });
      onRoundStartedUi?.();
    },
    [onRoundStartedUi]
  );

  useEffect(() => {
    if (!customQuiz) return;
    const { quiz } = customQuiz;
    if (
      state.mode === 'custom' &&
      state.activeCustomQuiz?.id === quiz.id &&
      state.matchRounds.length === quiz.personIds.length
    ) {
      return;
    }
    const byId = new Map(allPeople.map((p) => [p.id, p]));
    const persons = quiz.personIds.map((id) => byId.get(id)).filter((p): p is Person => !!p);
    startCustomQuiz({ id: quiz.id, name: quiz.name }, persons);
  }, [customQuiz?.startNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyFreePlay = useCallback(
    (nextFilters: GameFilters) => {
      const candidates = filterPlayablePeople(allPeople, nextFilters);
      const currentMatches = candidates.some((p) => p.id === state.currentPerson.id);
      const picked =
        candidates.length > 0 && !currentMatches
          ? pickRandomPreferUnsolved(candidates, allPeople, solvedPersonIds)
          : undefined;
      dispatch({ type: 'APPLY_FREE_PLAY', filters: nextFilters, nextPerson: picked });
      if (picked) onRoundStartedUi?.();
    },
    [allPeople, state.currentPerson.id, solvedPersonIds, onRoundStartedUi]
  );

  const startMatch = useCallback(
    (nextFilters: GameFilters) => {
      const candidates = filterPlayablePeople(allPeople, nextFilters);
      if (candidates.length < 5) return;
      const unsolved = solvedPersonIds ? candidates.filter((p) => !solvedPersonIds.has(p.id)) : candidates;
      const pool = unsolved.length >= 5 ? unsolved : candidates;
      const five = [...pool].sort(() => 0.5 - Math.random()).slice(0, 5);
      if (state.activeCustomQuiz) onExitCustomQuiz?.();
      dispatch({ type: 'START_MATCH', filters: nextFilters, rounds: five });
      onRoundStartedUi?.();
    },
    [allPeople, solvedPersonIds, state.activeCustomQuiz, onExitCustomQuiz, onRoundStartedUi]
  );

  const toggleClue = useCallback(
    (clue: ClueType) => {
      dispatch({ type: 'TOGGLE_CLUE', clue, isFree: freeCluesSet.has(clue) });
    },
    [freeCluesSet]
  );

  const selectGuess = useCallback(
    (person: Person) => {
      if (state.isSolved || state.isSurrendered) return;
      if (person.id === state.currentPerson.id) {
        const { roundRecord, matchRecord } = evaluateRoundCompletion(state, 'solved', lang);
        dispatch({ type: 'FINALIZE_ROUND', outcome: 'solved' });
        onRoundComplete?.(roundRecord);
        if (matchRecord) onMatchComplete?.(matchRecord);
        onRoundEndedUi?.();
      } else {
        dispatch({ type: 'ADD_WRONG_GUESS', person });
      }
    },
    [state, lang, onRoundComplete, onMatchComplete, onRoundEndedUi]
  );

  const surrender = useCallback(() => {
    if (state.isSolved || state.isSurrendered) return;
    const { roundRecord, matchRecord } = evaluateRoundCompletion(state, 'surrendered', lang);
    dispatch({ type: 'FINALIZE_ROUND', outcome: 'surrendered' });
    onRoundComplete?.(roundRecord);
    if (matchRecord) onMatchComplete?.(matchRecord);
    onRoundEndedUi?.();
  }, [state, lang, onRoundComplete, onMatchComplete, onRoundEndedUi]);

  const nextMatchRound = useCallback(() => {
    const matchLength = state.matchRounds.length || 5;
    const isNextRound = state.currentRoundIndex < matchLength - 1;
    dispatch({ type: 'NEXT_MATCH_ROUND' });
    if (isNextRound) onRoundStartedUi?.();
  }, [state.matchRounds.length, state.currentRoundIndex, onRoundStartedUi]);

  const openMatchSummary = useCallback((open: boolean) => {
    dispatch({ type: 'OPEN_MATCH_SUMMARY', open });
  }, []);

  const setShowGhostPins = useCallback((updater: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof updater === 'function' ? updater(state.showGhostPins) : updater;
    dispatch({ type: 'SET_SHOW_GHOST_PINS', show: next });
  }, [state.showGhostPins]);

  const setCustomQuizSubmission = useCallback((submission: SubmitScoreResponse | null) => {
    dispatch({ type: 'SET_CUSTOM_QUIZ_SUBMISSION', submission });
  }, []);

  const currentPotentialScore = useMemo(
    () => computeRoundScore(state.currentPerson.tier, state.purchasedClues, state.wrongGuesses.length),
    [state.currentPerson.tier, state.purchasedClues, state.wrongGuesses.length]
  );

  const score = state.earnedRoundScore ?? (state.isSolved ? currentPotentialScore : 0);

  return {
    state,
    isMatchActive: state.mode !== 'freeplay',
    matchLength: state.matchRounds.length || 5,
    purchasedCluesSet,
    expandedCluesSet,
    freeCluesSet,
    currentPotentialScore,
    score,
    wikiData,
    wikiLoading,
    nextPerson,
    applyFreePlay,
    startMatch,
    startCustomQuiz,
    nextMatchRound,
    cancelMatch,
    openMatchSummary,
    toggleClue,
    selectGuess,
    surrender,
    setShowGhostPins,
    setCustomQuizSubmission,
  };
}
