import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { loc, type Person } from '../types/person.ts';
import {
  ArrowRight,
  Compass,
  Sparkles,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Minimize2,
  Search,
  Trophy,
} from 'lucide-react';
import {
  CLUE_COSTS,
  getBasePoints,
  getFreeClues,
  type ClueType,
} from '../../shared/scoring.ts';
import { createPersonSearchIndex, searchPeopleForgiving } from '../engine/fuzzySearch.ts';
import { getSafePlaceName } from '../engine/clues.ts';
import { compareGuess, haversineKm } from '../engine/guessFeedback.ts';
import { COUNTRY_FLAGS } from '../engine/filters.ts';
import type { SavedRoundRecord, SavedMatchRecord } from '../engine/profileStore.ts';
import type { CustomQuiz } from '../engine/customQuiz.ts';
import { useIsMobile } from '../hooks/useMediaQuery.ts';
import { useOverlayBackClose } from '../hooks/useOverlayBackClose.ts';
import { useGameSession } from '../hooks/useGameSession.ts';
import { JourneyMap, type JourneyMapHandle } from './geoguesser/JourneyMap.tsx';
import { JourneyHud } from './geoguesser/JourneyHud.tsx';
import { ClueLadder } from './geoguesser/ClueLadder.tsx';
import { MatchSummaryModal } from './geoguesser/MatchSummaryModal.tsx';
import {
  GameSetupModal,
  type SetupModalMode,
} from './geoguesser/GameSetupModal.tsx';
import {
  GuessHistory,
  GuessInput,
  LatestGuessChip,
  MobileGuessOverlay,
} from './geoguesser/GuessPanel.tsx';
import { ResultCard } from './geoguesser/ResultCard.tsx';

export type { ClueType };
export { CLUE_COSTS, getBasePoints, getFreeClues };

export type LifeStatusFilter = 'historical' | 'living' | 'all';

interface GeoGuesserViewProps {
  allPeople: Person[];
  lang: 'sv' | 'en';
  initialPersonId?: string | null;
  onInitialPersonConsumed?: () => void;
  solvedPersonIds?: Set<string>;
  onRoundComplete?: (round: Omit<SavedRoundRecord, 'id' | 'date'>) => void;
  onMatchComplete?: (match: Omit<SavedMatchRecord, 'id' | 'date'>) => void;
  onInspectPerson?: (person: Person) => void;
  onOpenCustomQuiz?: () => void;
  /**
   * Eget quiz att starta (från en delad länk /q/<id> eller "Spela nu" i quizbyggaren).
   * `startNonce` ändras varje gång quizet ska (om)startas.
   */
  customQuiz?: { quiz: CustomQuiz; startNonce: number } | null;
  /** Anropas när ett eget quiz avslutas/avbryts (t.ex. för att återställa URL:en). */
  onExitCustomQuiz?: () => void;
}

export const GeoGuesserView: React.FC<GeoGuesserViewProps> = ({
  allPeople,
  lang,
  initialPersonId,
  onInitialPersonConsumed,
  solvedPersonIds,
  onRoundComplete,
  onMatchComplete,
  onInspectPerson,
  onOpenCustomQuiz,
  customQuiz,
  onExitCustomQuiz,
}) => {
  const isSv = lang === 'sv';
  const isMobile = useIsMobile();
  const mapHandleRef = useRef<JourneyMapHandle | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const touchStartScrollTopRef = useRef<number>(0);

  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobileSheetExpanded, setIsMobileSheetExpanded] = useState(false);
  const [isGuessOverlayOpen, setIsGuessOverlayOpen] = useState(false);
  const [sheetDragY, setSheetDragY] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [confirmingSurrender, setConfirmingSurrender] = useState(false);
  const [confirmingCancelMatch, setConfirmingCancelMatch] = useState(false);
  const [setupModalMode, setSetupModalMode] = useState<SetupModalMode | null>(null);

  useOverlayBackClose(isMobileSheetExpanded, () => setIsMobileSheetExpanded(false), isMobile);

  const handleRoundStartedUi = useCallback(() => {
    setConfirmingSurrender(false);
    setSearchQuery('');
    setShowSuggestions(false);
    setIsGuessOverlayOpen(false);
    setIsSidebarOpen(true);
    setIsMobileSheetExpanded(false);
    setSheetDragY(0);
  }, []);

  const handleRoundEndedUi = useCallback(() => {
    setSearchQuery('');
    setShowSuggestions(false);
    setIsGuessOverlayOpen(false);
    setConfirmingSurrender(false);
    setIsSidebarOpen(true);
    setIsMobileSheetExpanded(true);
    setSheetDragY(0);
    setTimeout(() => sheetScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }), 30);
  }, []);

  const {
    state,
    isMatchActive,
    matchLength,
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
  } = useGameSession({
    allPeople,
    lang,
    initialPersonId,
    onInitialPersonConsumed,
    solvedPersonIds,
    customQuiz,
    onRoundComplete,
    onMatchComplete,
    onExitCustomQuiz,
    onRoundEndedUi: handleRoundEndedUi,
    onRoundStartedUi: handleRoundStartedUi,
  });

  const {
    filters,
    showGhostPins,
    currentPerson,
    isSolved,
    isSurrendered,
    deductionsAtEnd,
    wrongGuesses,
    matchRounds,
    currentRoundIndex,
    matchResults,
    isMatchSummaryOpen,
    activeCustomQuiz,
    customQuizSubmission,
  } = state;

  useEffect(() => {
    if (!isMatchActive) setConfirmingCancelMatch(false);
  }, [isMatchActive]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
    touchStartScrollTopRef.current = sheetScrollRef.current?.scrollTop ?? 0;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? 0;
    const deltaY = currentY - touchStartYRef.current;

    if (deltaY < -20 && !isMobileSheetExpanded) {
      setIsMobileSheetExpanded(true);
      touchStartYRef.current = null;
    } else if (deltaY > 0 && isMobileSheetExpanded && touchStartScrollTopRef.current <= 0) {
      setIsDraggingSheet(true);
      setSheetDragY(deltaY);
    }
  };

  const handleTouchEnd = () => {
    if (isDraggingSheet) {
      setIsDraggingSheet(false);
      if (sheetDragY > 90) {
        setIsMobileSheetExpanded(false);
      }
      setSheetDragY(0);
    }
    touchStartYRef.current = null;
  };

  const focusPersonOnMap = useCallback(
    (person: Person) => {
      setShowGhostPins(true);
      if (isMobile) setIsMobileSheetExpanded(false);
      mapHandleRef.current?.focusPerson(person);
    },
    [isMobile, setShowGhostPins]
  );

  // härledd runddata
  const name = loc(currentPerson.name, lang, isSv ? 'Okänd' : 'Unknown');
  const desc = loc(currentPerson.description, lang);
  const birthPlace = currentPerson.birthPlace;
  const deathPlace = currentPerson.deathPlace;
  const isRevealed = isSolved || isSurrendered;
  const safeBirthPlaceLabel = getSafePlaceName(birthPlace, currentPerson, lang, isRevealed, isSv ? 'Okänd ort' : 'Unknown');
  const safeDeathPlaceLabel = getSafePlaceName(deathPlace, currentPerson, lang, isRevealed, isSv ? 'Okänd ort' : 'Unknown');
  const birthCoord = birthPlace?.coord;
  const deathCoord = deathPlace?.coord;
  const birthYear = currentPerson.birthDate.year;
  const deathYear = currentPerson.deathDate?.year;
  const isLiving = !deathYear;
  const lifespan = deathYear ? deathYear - birthYear : new Date().getFullYear() - birthYear;
  const distanceKm = birthCoord && deathCoord ? haversineKm(birthCoord, deathCoord) : null;

  const occupationsCount = currentPerson.occupations.filter((o) => loc(o.name, lang)).length;

  const guessFeedbacks = useMemo(
    () => wrongGuesses.map((gp) => compareGuess(gp, currentPerson, lang)),
    [wrongGuesses, currentPerson, lang]
  );

  const availableClues = useMemo<ClueType[]>(() => {
    const list: ClueType[] = ['profile'];
    if (occupationsCount > 0 || desc) list.push('occupation');
    list.push('initials');
    list.push('wikiSummary');
    if (currentPerson.image?.thumb) list.push('portrait');
    return list;
  }, [occupationsCount, desc, currentPerson.image?.thumb]);

  const revealedCluesCount = useMemo(
    () => availableClues.filter((c) => purchasedCluesSet.has(c) || freeCluesSet.has(c)).length,
    [availableClues, purchasedCluesSet, freeCluesSet]
  );

  const searchIndex = useMemo(() => createPersonSearchIndex(allPeople), [allPeople]);

  const suggestions = useMemo(() => {
    if (!searchQuery.trim() || searchQuery.length < 2 || isSolved || isSurrendered) return [];
    return searchPeopleForgiving(searchQuery, searchIndex, 6);
  }, [searchQuery, searchIndex, isSolved, isSurrendered]);

  const sanitizedWikiSummary = wikiData?.sanitized || '';
  const wikiSummary = wikiData?.raw || null;
  const wikiTitle = wikiData?.title || currentPerson.wiki[lang] || currentPerson.wiki.sv || currentPerson.wiki.en;
  const wikiDomain = wikiData?.lang || (currentPerson.wiki[lang] ? lang : currentPerson.wiki.sv ? 'sv' : 'en');
  const wikiUrl = wikiTitle
    ? `https://${wikiDomain}.wikipedia.org/wiki/${encodeURIComponent(wikiTitle)}`
    : undefined;

  const filterSummaryText = useMemo(() => {
    const { tiers, lifeStatuses, countries, centuries } = filters;
    const tierPart = (() => {
      const hasE = tiers.includes('easy');
      const hasS = tiers.includes('standard');
      const hasH = tiers.includes('hard');
      const hasVH = tiers.includes('very_hard');
      if (hasE && !hasS && !hasH && !hasVH) return isSv ? '🌱 Lätt' : '🌱 Easy';
      if (hasE && hasS && !hasH && !hasVH) return '⭐ Standard';
      if (hasE && hasS && hasH && !hasVH) return isSv ? '🔥 Svår' : '🔥 Hard';
      if (hasE && hasS && hasH && hasVH) return isSv ? '⚡ Mycket svår' : '⚡ Very Hard';
      return tiers.map((t) => (t === 'easy' ? '🌱' : t === 'standard' ? '⭐' : t === 'hard' ? '🔥' : '⚡')).join('');
    })();

    const parts = [tierPart];
    if (lifeStatuses.length === 1 && lifeStatuses[0] === 'living') {
      parts.push(isSv ? 'Nu levande' : 'Living');
    } else if (lifeStatuses.length === 2) {
      parts.push(isSv ? 'Alla tider' : 'All');
    }
    if (countries.length === 1) {
      parts.push(COUNTRY_FLAGS[countries[0]!] ?? '🌍');
    } else if (countries.length > 1) {
      parts.push(`${countries.length} ${isSv ? 'länder' : 'countries'}`);
    }
    if (centuries.length > 0) {
      parts.push(`${centuries.length} ${isSv ? 'ep.' : 'era'}`);
    }
    return parts.join(' · ');
  }, [filters, isSv]);

  const handleSelectGuess = (person: Person) => {
    setShowSuggestions(false);
    setIsGuessOverlayOpen(false);
    setSearchQuery('');
    selectGuess(person);
  };

  const mobileBottomOffset = isSolved || isSurrendered ? 74 : guessFeedbacks.length > 0 ? 118 : 74;

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      {/* Karta */}
      <JourneyMap
        ref={mapHandleRef}
        currentPerson={currentPerson}
        lang={lang}
        isMobile={isMobile}
        bottomOffsetPx={mobileBottomOffset}
        isSolved={isSolved}
        isSurrendered={isSurrendered}
        wrongGuesses={wrongGuesses}
        showGhostPins={showGhostPins}
        onToggleGhostPins={() => setShowGhostPins((v) => !v)}
      />

      {/* Topp-HUD (flytande frostat glaskort på mobil / topp-overlay på desktop) */}
      <JourneyHud
        lang={lang}
        isMobile={isMobile}
        isSidebarOpen={isSidebarOpen}
        birthYear={birthYear}
        deathYear={deathYear}
        isLiving={isLiving}
        lifespan={lifespan}
        distanceKm={distanceKm}
        safeBirthPlaceLabel={safeBirthPlaceLabel}
        safeDeathPlaceLabel={safeDeathPlaceLabel}
        hasBirthCoord={!!birthCoord}
        hasDeathCoord={!!deathCoord}
        isMatchActive={isMatchActive}
        currentRoundIndex={currentRoundIndex}
        matchLength={matchLength}
        confirmingCancelMatch={confirmingCancelMatch}
        filterSummaryText={filterSummaryText}
        onOpenSetup={(m) => setSetupModalMode(m)}
        onNextPerson={() => nextPerson()}
        onCancelMatch={cancelMatch}
        onSetConfirmingCancelMatch={setConfirmingCancelMatch}
      />

      {/* Mobil flytande åtgärdslist i tumzonen */}
      {isMobile && (
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          style={{
            position: 'absolute',
            bottom: '8px',
            left: '10px',
            right: '10px',
            zIndex: 1050,
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          {!isSolved && !isSurrendered ? (
            <>
              {guessFeedbacks.length > 0 && (
                <LatestGuessChip
                  feedback={guessFeedbacks[0]!}
                  totalCount={guessFeedbacks.length}
                  lang={lang}
                  onClick={() => setIsMobileSheetExpanded(true)}
                />
              )}

              <div style={{ display: 'flex', alignItems: 'stretch', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setIsGuessOverlayOpen(true)}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    minHeight: '48px',
                    padding: '0 14px',
                    borderRadius: '14px',
                    border: '2px solid var(--border-focus)',
                    background: 'rgba(255, 255, 255, 0.97)',
                    backdropFilter: 'blur(12px)',
                    color: '#64748b',
                    fontWeight: 700,
                    fontSize: '0.92rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    boxShadow: '0 4px 16px rgba(15, 23, 42, 0.14)',
                    textAlign: 'left',
                  }}
                >
                  <Search size={18} style={{ color: 'var(--accent-blue)', flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {isSv ? 'Gissa vem...' : 'Guess who...'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsMobileSheetExpanded(true)}
                  style={{
                    flexShrink: 0,
                    minHeight: '48px',
                    padding: '5px 13px',
                    borderRadius: '14px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                    color: '#ffffff',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    lineHeight: 1.15,
                    boxShadow: '0 4px 14px rgba(37, 99, 235, 0.3)',
                  }}
                >
                  <span style={{ fontSize: '0.8rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                    <span>
                      {isSv ? 'Ledtrådar' : 'Clues'} ({revealedCluesCount}/{availableClues.length})
                    </span>
                    <ChevronUp size={14} />
                  </span>
                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#fde68a' }}>
                    ✨ {currentPotentialScore} p
                  </span>
                </button>
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', alignItems: 'stretch', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setIsMobileSheetExpanded(true)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: '48px',
                  padding: '6px 12px',
                  borderRadius: '14px',
                  border: `1.5px solid ${isSolved ? '#4ade80' : '#fca5a5'}`,
                  background: isSolved ? 'rgba(240, 253, 244, 0.96)' : 'rgba(254, 242, 242, 0.96)',
                  backdropFilter: 'blur(12px)',
                  color: '#0f172a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                  boxShadow: '0 4px 16px rgba(15, 23, 42, 0.14)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                  <span style={{ flexShrink: 0 }}>{isSolved ? '🎉' : '👀'}</span>
                  <strong
                    style={{
                      fontSize: '0.88rem',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {name}
                  </strong>
                  {isSolved && (
                    <span
                      style={{
                        background: '#166534',
                        color: '#fff',
                        fontSize: '0.7rem',
                        fontWeight: 800,
                        padding: '2px 6px',
                        borderRadius: '999px',
                        flexShrink: 0,
                      }}
                    >
                      +{score} p
                    </span>
                  )}
                </div>
                <ChevronUp size={16} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isMatchActive) {
                    if (currentRoundIndex < matchLength - 1) nextMatchRound();
                    else openMatchSummary(true);
                  } else {
                    nextPerson();
                  }
                }}
                style={{
                  flexShrink: 0,
                  minHeight: '48px',
                  padding: '0 15px',
                  borderRadius: '14px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                  color: '#fff',
                  fontSize: '0.86rem',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  boxShadow: '0 4px 14px rgba(37, 99, 235, 0.3)',
                }}
              >
                <span>
                  {isMatchActive && currentRoundIndex >= matchLength - 1
                    ? isSv
                      ? 'Resultat'
                      : 'Summary'
                    : isSv
                    ? 'Nästa'
                    : 'Next'}
                </span>
                <ArrowRight size={15} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Mobil fullskärms-backdrop */}
      {isMobile && isMobileSheetExpanded && (
        <div
          onClick={() => setIsMobileSheetExpanded(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.48)',
            backdropFilter: 'blur(3px)',
            zIndex: 2100,
            animation: 'backdropFadeIn 0.18s ease-out',
          }}
        />
      )}

      {/* Flytande sidopanel på desktop / fast bottenblad på mobil */}
      {isSidebarOpen ? (
        <div
          style={{
            position: isMobile ? 'fixed' : 'absolute',
            ...(isMobile
              ? {
                  bottom: 0,
                  left: 0,
                  right: 0,
                  height: '86dvh',
                  maxHeight: '86dvh',
                  transform: isMobileSheetExpanded
                    ? `translateY(${sheetDragY}px)`
                    : 'translateY(105%)',
                  pointerEvents: isMobileSheetExpanded ? 'auto' : 'none',
                  transition: isDraggingSheet ? 'none' : 'transform 0.28s cubic-bezier(0.16, 1, 0.3, 1)',
                  willChange: 'transform',
                  width: '100%',
                  maxWidth: '100vw',
                  borderRadius: '22px 22px 0 0',
                  boxShadow: '0 -10px 36px rgba(0, 0, 0, 0.28)',
                  zIndex: 2110,
                }
              : {
                  top: '14px',
                  right: '14px',
                  bottom: '14px',
                  width: '385px',
                  maxWidth: 'calc(100vw - 28px)',
                  borderRadius: '16px',
                  boxShadow: '0 12px 36px rgba(0, 0, 0, 0.18)',
                  zIndex: 1000,
                }),
            background: 'rgba(255, 255, 255, 0.99)',
            backdropFilter: 'blur(16px)',
            border: '1px solid rgba(255, 255, 255, 0.85)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {isMobile && (
            <div
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onClick={() => setIsMobileSheetExpanded(false)}
              style={{
                width: '100%',
                padding: '10px 0 4px',
                display: 'flex',
                justifyContent: 'center',
                cursor: 'pointer',
                background: '#faf6ed',
                touchAction: 'none',
              }}
            >
              <div style={{ width: '48px', height: '5px', borderRadius: '3px', background: '#cbd5e1' }} />
            </div>
          )}

          {/* Panel-header */}
          <div
            onTouchStart={isMobile ? handleTouchStart : undefined}
            onTouchMove={isMobile ? handleTouchMove : undefined}
            onTouchEnd={isMobile ? handleTouchEnd : undefined}
            style={{
              padding: isMobile ? '8px 14px 10px' : '11px 16px',
              borderBottom: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: '#faf6ed',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
              <Compass size={17} style={{ color: 'var(--accent-blue)', flexShrink: 0 }} />
              <span
                style={{
                  fontWeight: 800,
                  fontSize: isMobile ? '0.96rem' : '0.92rem',
                  color: 'var(--text-primary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {isSolved
                  ? isSv
                    ? 'Rätt svar!'
                    : 'Correct!'
                  : isSurrendered
                  ? isSv
                    ? 'Facit'
                    : 'Answer'
                  : isSv
                  ? 'Gissa & Ledtrådar'
                  : 'Guess & Clues'}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
              {!isSolved && !isSurrendered && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    background: '#fff9e6',
                    border: '1px solid #fbbf24',
                    color: '#92400e',
                    fontWeight: 800,
                    fontSize: '0.82rem',
                  }}
                  title={isSv ? 'Aktuell vinst vid rätt svar' : 'Potential score'}
                >
                  <Sparkles size={13} style={{ color: '#d97706' }} />
                  <span>{currentPotentialScore} p</span>
                </div>
              )}

              {isMobile ? (
                <button
                  type="button"
                  onClick={() => setIsMobileSheetExpanded(false)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    minHeight: '40px',
                    background: 'var(--accent-blue)',
                    border: 'none',
                    color: '#ffffff',
                    padding: '6px 12px',
                    borderRadius: '10px',
                    fontSize: '0.82rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <span>{isSv ? 'Karta' : 'Map'}</span>
                  <ChevronDown size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(false)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    padding: '4px',
                    borderRadius: '4px',
                    cursor: 'pointer',
                  }}
                  title={isSv ? 'Minimera panelen' : 'Minimize panel'}
                >
                  <Minimize2 size={16} />
                </button>
              )}
            </div>
          </div>

          {/* Match-framstegsbanner */}
          {isMatchActive && (
            <div
              style={{
                padding: '8px 14px',
                background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                <Trophy size={14} style={{ color: '#fbbf24', flexShrink: 0 }} />
                {activeCustomQuiz && (
                  <span style={{ fontWeight: 800, fontSize: '0.82rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                    {activeCustomQuiz.name}
                  </span>
                )}
                <span style={{ fontWeight: 800, fontSize: '0.82rem', whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {activeCustomQuiz ? '· ' : ''}
                  {isSv ? `Rond ${currentRoundIndex + 1}/${matchLength}` : `Round ${currentRoundIndex + 1}/${matchLength}`}
                </span>
              </div>

              <div style={{ display: 'flex', gap: matchLength > 8 ? '3px' : '4px', alignItems: 'center', flexShrink: 0 }}>
                {matchRounds.map((_, idx) => {
                  const res = matchResults[idx];
                  let bg = 'rgba(255,255,255,0.28)';
                  let border = 'transparent';
                  if (idx === currentRoundIndex) {
                    border = '#fbbf24';
                    bg = '#fff';
                  } else if (res) {
                    bg = res.isSolved ? '#4ade80' : '#f87171';
                  }
                  return (
                    <div
                      key={idx}
                      style={{
                        width: idx === currentRoundIndex ? '9px' : '7px',
                        height: idx === currentRoundIndex ? '9px' : '7px',
                        borderRadius: '50%',
                        background: bg,
                        border: `2px solid ${border}`,
                      }}
                    />
                  );
                })}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#fef08a' }}>
                  {matchResults.reduce((sum, r) => sum + r.score, 0)} p
                </span>
                {!isMobile &&
                  (confirmingCancelMatch ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <button
                        type="button"
                        onClick={cancelMatch}
                        style={{
                          padding: '2px 7px',
                          borderRadius: '6px',
                          border: 'none',
                          background: '#ef4444',
                          color: '#fff',
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {isSv ? 'Avbryt?' : 'Quit?'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingCancelMatch(false)}
                        style={{
                          padding: '2px 6px',
                          borderRadius: '6px',
                          border: '1px solid rgba(255,255,255,0.35)',
                          background: 'transparent',
                          color: '#fff',
                          fontSize: '0.72rem',
                          cursor: 'pointer',
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingCancelMatch(true)}
                      style={{
                        background: 'rgba(255,255,255,0.14)',
                        border: 'none',
                        color: '#fff',
                        borderRadius: '6px',
                        padding: '3px 7px',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                      title={isSv ? 'Avbryt match' : 'Cancel match'}
                    >
                      {isSv ? 'Avbryt' : 'Quit'}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* Fast sökfält (på både mobil och desktop) + Spårjakt ovanför scrollen på desktop */}
          {!isSolved && !isSurrendered && (
            <div
              style={{
                padding: '10px 14px',
                background: '#ffffff',
                borderBottom: '1px solid var(--border-color)',
                position: 'relative',
                zIndex: 500,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <GuessInput
                lang={lang}
                isMobile={isMobile}
                searchQuery={searchQuery}
                suggestions={suggestions}
                showSuggestions={showSuggestions}
                wrongGuesses={wrongGuesses}
                onQueryChange={(q) => {
                  setSearchQuery(q);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
                onCloseSuggestions={() => setShowSuggestions(false)}
                onSelectGuess={handleSelectGuess}
              />

              {!isMobile && guessFeedbacks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    {isSv ? `Dina gissningar (${guessFeedbacks.length})` : `Your guesses (${guessFeedbacks.length})`}
                  </div>
                  <GuessHistory
                    lang={lang}
                    guessFeedbacks={guessFeedbacks}
                    maxHeight="155px"
                    onFocusPerson={focusPersonOnMap}
                  />
                </div>
              )}
            </div>
          )}

          {/* Rullningsbar innehållsyta */}
          <div
            ref={sheetScrollRef}
            onTouchStart={isMobile ? handleTouchStart : undefined}
            onTouchMove={isMobile ? handleTouchMove : undefined}
            onTouchEnd={isMobile ? handleTouchEnd : undefined}
            style={{
              padding: isMobile ? '14px 16px calc(28px + env(safe-area-inset-bottom, 0px))' : '12px 14px',
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              WebkitOverflowScrolling: 'touch',
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            {isMobile && !isSolved && !isSurrendered && guessFeedbacks.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingBottom: '8px', borderBottom: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  {isSv ? `Dina gissningar (${guessFeedbacks.length})` : `Your guesses (${guessFeedbacks.length})`}
                </div>
                <GuessHistory lang={lang} guessFeedbacks={guessFeedbacks} onFocusPerson={focusPersonOnMap} />
              </div>
            )}

            {isSolved || isSurrendered ? (
              <ResultCard
                person={currentPerson}
                lang={lang}
                isSolved={isSolved}
                score={score}
                basePoints={getBasePoints(currentPerson.tier)}
                deductionsAtEnd={deductionsAtEnd}
                wikiSummary={wikiSummary ?? (sanitizedWikiSummary || null)}
                wikiLoading={wikiLoading}
                wikiUrl={wikiUrl}
                isMatchActive={isMatchActive}
                currentRoundIndex={currentRoundIndex}
                matchLength={matchLength}
                onInspectPerson={onInspectPerson}
                onNextFreePlay={() => nextPerson()}
                onNextMatchRound={nextMatchRound}
                onOpenMatchSummary={() => openMatchSummary(true)}
              />
            ) : (
              <ClueLadder
                person={currentPerson}
                lang={lang}
                isMobile={isMobile}
                availableClues={availableClues}
                purchasedClues={purchasedCluesSet}
                expandedClues={expandedCluesSet}
                freeClues={freeCluesSet}
                revealedCluesCount={revealedCluesCount}
                wikiLoading={wikiLoading}
                sanitizedWikiSummary={sanitizedWikiSummary}
                wikiUrl={wikiUrl}
                confirmingSurrender={confirmingSurrender}
                onToggleClue={toggleClue}
                onSetConfirmingSurrender={setConfirmingSurrender}
                onSurrender={surrender}
              />
            )}
          </div>
        </div>
      ) : (
        !isMobile && (
          <button
            type="button"
            onClick={() => setIsSidebarOpen(true)}
            style={{
              position: 'absolute',
              top: '14px',
              right: '14px',
              zIndex: 1000,
              background: 'rgba(255, 255, 255, 0.94)',
              backdropFilter: 'blur(10px)',
              border: '1px solid var(--border-color)',
              boxShadow: '0 4px 14px rgba(0,0,0,0.15)',
              borderRadius: '999px',
              padding: '8px 15px',
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              fontWeight: 800,
              fontSize: '0.84rem',
              color: 'var(--accent-blue)',
              cursor: 'pointer',
            }}
          >
            <Compass size={15} />
            <span>{isSv ? 'Gissa & Ledtrådar' : 'Guess & Clues'}</span>
            <ChevronRight size={15} />
          </button>
        )
      )}

      {/* Spelsetup-modal */}
      <GameSetupModal
        isOpen={setupModalMode !== null}
        initialMode={setupModalMode ?? 'freeplay'}
        lang={lang}
        allPeople={allPeople}
        filters={filters}
        isMobile={isMobile}
        onApplyFreePlay={(next) => {
          applyFreePlay(next);
          setSetupModalMode(null);
        }}
        onStartMatch={(next) => {
          startMatch(next);
          setSetupModalMode(null);
        }}
        onOpenCustomQuiz={() => onOpenCustomQuiz?.()}
        onClose={() => setSetupModalMode(null)}
      />

      {/* Matchresultat-modal */}
      <MatchSummaryModal
        isOpen={isMatchSummaryOpen}
        lang={lang}
        matchResults={matchResults}
        matchRounds={matchRounds}
        activeCustomQuiz={activeCustomQuiz}
        customQuizSubmission={customQuizSubmission}
        onClose={() => openMatchSummary(false)}
        onSubmitted={(res) => setCustomQuizSubmission(res)}
        onCancelMatch={cancelMatch}
        onReplayCustomQuiz={() => {
          if (activeCustomQuiz) startCustomQuiz(activeCustomQuiz, matchRounds);
        }}
        onOpenNewMatchSetup={() => {
          openMatchSummary(false);
          setSetupModalMode('match');
        }}
      />

      {/* Fokuserad mobil sökvy för gissning */}
      {isMobile && !isSolved && !isSurrendered && (
        <MobileGuessOverlay
          isOpen={isGuessOverlayOpen}
          lang={lang}
          currentPotentialScore={currentPotentialScore}
          searchQuery={searchQuery}
          suggestions={suggestions}
          wrongGuesses={wrongGuesses}
          guessFeedbacks={guessFeedbacks}
          onQueryChange={(q) => setSearchQuery(q)}
          onSelectGuess={handleSelectGuess}
          onFocusPerson={focusPersonOnMap}
          onClose={() => setIsGuessOverlayOpen(false)}
        />
      )}
    </div>
  );
};
