import React, { useState, useEffect, useRef, useMemo } from 'react';
import L from 'leaflet';
import { loc, QUIZ_CATEGORIES, type Person, type Tier } from '../types/person.ts';
import {
  Compass,
  Sparkles,
  Shuffle,
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Award,
  BookOpen,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Minimize2,
  X,
  Trophy,
  UserCheck,
  RotateCcw,
  SlidersHorizontal,
  Eye,
} from 'lucide-react';

import { searchPeopleForgiving } from '../engine/fuzzySearch.ts';
import { escapeHtml, getSafePlaceName } from '../engine/clues.ts';
import { compareGuess, haversineKm } from '../engine/guessFeedback.ts';
import {
  getPersonWikipediaSummary,
  loadLocalWikipediaSummaries,
  type WikiSummaryData,
} from '../engine/wikipedia.ts';
import { ClueCard } from './geoguesser/ClueCard.tsx';
import {
  GameSetupModal,
  type GameFilters,
  type SetupModalMode,
} from './geoguesser/GameSetupModal.tsx';
import { GuessHistory, GuessInput } from './geoguesser/GuessPanel.tsx';
import { ResultCard } from './geoguesser/ResultCard.tsx';
import { loadGeoSession, saveGeoSession } from '../engine/sessionPersistence.ts';
import type { SavedRoundRecord, SavedMatchRecord } from '../engine/profileStore.ts';
import type { CustomQuiz, SubmitScoreResponse } from '../engine/customQuiz.ts';
import { SubmitScorePanel } from './customQuiz/SubmitScorePanel.tsx';
import {
  COUNTRY_FLAGS,
  matchesCenturies,
  matchesCountries,
  matchesLifeStatuses,
  matchesTiers,
  normalizeTierList,
  type CountryMatchMode,
  type LifeStatusOption,
} from '../engine/filters.ts';

interface GeoGuesserViewProps {
  allPeople: Person[];
  lang: 'sv' | 'en';
  initialPersonId?: string | null;
  solvedPersonIds?: Set<string>;
  onRoundComplete?: (round: Omit<SavedRoundRecord, 'id' | 'date'>) => void;
  onMatchComplete?: (match: Omit<SavedMatchRecord, 'id' | 'date'>) => void;
  onInspectPerson?: (person: Person) => void;
  onBackToExplorer?: () => void;
  onOpenCustomQuiz?: () => void;
  /**
   * Eget quiz att starta (från en delad länk /q/<id> eller "Spela nu" i quizbyggaren).
   * `startNonce` ändras varje gång quizet ska (om)startas.
   */
  customQuiz?: { quiz: CustomQuiz; startNonce: number } | null;
  /** Anropas när ett eget quiz avslutas/avbryts (t.ex. för att återställa URL:en). */
  onExitCustomQuiz?: () => void;
}

export type ClueType =
  | 'profile'
  | 'occupation'
  | 'works'
  | 'wikiSummary'
  | 'portrait';

export const CLUE_COSTS: Record<ClueType, number> = {
  profile: 75,
  occupation: 150,
  works: 200,
  wikiSummary: 300,
  portrait: 350,
};

export const getBasePoints = (tier: Tier): number => {
  if (tier === 'very_hard') return 1500;
  if (tier === 'hard') return 1200;
  return 1000;
};

/**
 * Ledtrådar som ges gratis från start. Nu levande personer saknar dödsår och dödsort på kartan,
 * vilket gör dem betydligt svårare (median ~31 förenliga kandidater mot ~1 för avlidna).
 * Som kompensation får de Profil-ledtråden (kategori, kön, land) gratis.
 */
export const getFreeClues = (person: Person): ClueType[] => (person.deathDate ? [] : ['profile']);

export type LifeStatusFilter = 'historical' | 'living' | 'all';

const WRONG_GUESS_PENALTY = 100;
const MIN_ROUND_SCORE = 100;

interface MatchRoundResult {
  person: Person;
  score: number;
  isSolved: boolean;
  cluesUsed: ClueType[];
  wrongGuessesCount: number;
}

function getGeodesicPath(p1: [number, number], p2: [number, number], numPoints = 30): [number, number][] {
  const [lat1, lon1] = p1;
  const [lat2, lon2] = p2;

  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;

  const phi1 = lat1 * toRad;
  const lambda1 = lon1 * toRad;
  const phi2 = lat2 * toRad;
  const lambda2 = lon2 * toRad;

  const dLambda = lambda2 - lambda1;
  const dPhi = phi2 - phi1;

  const sinHalfDPhi = Math.sin(dPhi / 2);
  const sinHalfDLambda = Math.sin(dLambda / 2);
  const a = sinHalfDPhi * sinHalfDPhi + Math.cos(phi1) * Math.cos(phi2) * sinHalfDLambda * sinHalfDLambda;
  const d = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));

  if (d < 0.0001) {
    return [p1, p2];
  }

  const sinD = Math.sin(d);
  const points: [number, number][] = [];

  for (let i = 0; i <= numPoints; i++) {
    const f = i / numPoints;
    const A = Math.sin((1 - f) * d) / sinD;
    const B = Math.sin(f * d) / sinD;

    const x = A * Math.cos(phi1) * Math.cos(lambda1) + B * Math.cos(phi2) * Math.cos(lambda2);
    const y = A * Math.cos(phi1) * Math.sin(lambda1) + B * Math.cos(phi2) * Math.sin(lambda2);
    const z = A * Math.sin(phi1) + B * Math.sin(phi2);

    const phi = Math.atan2(z, Math.sqrt(x * x + y * y));
    const lambda = Math.atan2(y, x);

    points.push([phi * toDeg, lambda * toDeg]);
  }

  return points;
}

export const GeoGuesserView: React.FC<GeoGuesserViewProps> = ({
  allPeople,
  lang,
  initialPersonId,
  solvedPersonIds,
  onRoundComplete,
  onMatchComplete,
  onInspectPerson,
  onOpenCustomQuiz,
  customQuiz,
  onExitCustomQuiz,
}) => {
  const isSv = lang === 'sv';
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const ghostLayerGroupRef = useRef<L.LayerGroup | null>(null);

  const [initialSession] = useState(() => {
    const s = loadGeoSession();
    if (!s) return null;
    if (initialPersonId && s.currentPersonId !== initialPersonId) return null;
    const exists = allPeople.some((p) => p.id === s.currentPersonId);
    return exists ? s : null;
  });

  // Filter-tillstånd: Standard är ['standard'] och ['historical']
  const [selectedTiers, setSelectedTiers] = useState<Tier[]>(() =>
    normalizeTierList(initialSession?.selectedTiers, initialSession?.selectedTier)
  );
  const [selectedCenturies, setSelectedCenturies] = useState<string[]>(() => {
    if (initialSession?.selectedCenturies) return initialSession.selectedCenturies;
    if (initialSession?.selectedCentury && initialSession.selectedCentury !== 'all') return [initialSession.selectedCentury];
    return [];
  });
  const [lifeStatuses, setLifeStatuses] = useState<LifeStatusOption[]>(() => {
    if (initialSession?.lifeStatuses?.length) return initialSession.lifeStatuses as LifeStatusOption[];
    if (initialSession?.lifeStatus === 'all') return ['historical', 'living'];
    if (initialSession?.lifeStatus === 'living') return ['living'];
    return ['historical'];
  });
  const [selectedCountries, setSelectedCountries] = useState<string[]>(() => {
    if (initialSession?.selectedCountries) return initialSession.selectedCountries;
    if (initialSession?.onlySwedish) return ['Q34'];
    return [];
  });
  const [countryMatchMode, setCountryMatchMode] = useState<CountryMatchMode>(
    () => (initialSession?.countryMatchMode as CountryMatchMode) ?? 'any'
  );
  const [requireBothCoords, setRequireBothCoords] = useState<boolean>(() => initialSession?.requireBothCoords ?? true);

  const filterPeopleWith = (
    tiers: Tier[],
    centuries: string[],
    statuses: LifeStatusOption[],
    countries: string[],
    cMode: CountryMatchMode,
    bothCoords: boolean
  ) =>
    allPeople.filter((p) => {
      if (!matchesTiers(p, tiers)) return false;
      if (!matchesCenturies(p, centuries)) return false;
      if (!matchesLifeStatuses(p, statuses)) return false;
      if (!matchesCountries(p, countries, cMode)) return false;
      if (!p.birthPlace?.coord && !p.deathPlace?.coord) return false;
      if (bothCoords && (!p.birthPlace?.coord || (!p.deathPlace?.coord && p.deathDate))) return false;
      return true;
    });

  const eligiblePeople = useMemo(
    () =>
      filterPeopleWith(
        selectedTiers,
        selectedCenturies,
        lifeStatuses,
        selectedCountries,
        countryMatchMode,
        requireBothCoords
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allPeople, selectedTiers, selectedCenturies, lifeStatuses, selectedCountries, countryMatchMode, requireBothCoords]
  );

  // Current person
  const [currentPerson, setCurrentPerson] = useState<Person>(() => {
    if (initialPersonId) {
      const found = allPeople.find((p) => p.id === initialPersonId);
      if (found) return found;
    }
    if (initialSession) {
      const found = allPeople.find((p) => p.id === initialSession.currentPersonId);
      if (found) return found;
    }
    const preferred =
      allPeople.find((p) => p.id === 'Q762' || p.id === 'Q55767') ||
      eligiblePeople[Math.floor(Math.random() * eligiblePeople.length)] ||
      allPeople[0]!;
    return preferred;
  });

  // Game state
  const [purchasedClues, setPurchasedClues] = useState<Set<ClueType>>(() => {
    if (initialSession?.purchasedClues) {
      return new Set(initialSession.purchasedClues as ClueType[]);
    }
    return new Set();
  });
  const [expandedClues, setExpandedClues] = useState<Set<ClueType>>(() => {
    if (initialSession?.expandedClues) {
      return new Set(initialSession.expandedClues as ClueType[]);
    }
    return new Set(getFreeClues(currentPerson));
  });
  const [isSolved, setIsSolved] = useState(() => initialSession?.isSolved ?? false);
  const [isSurrendered, setIsSurrendered] = useState(() => initialSession?.isSurrendered ?? false);
  const [earnedRoundScore, setEarnedRoundScore] = useState<number | null>(() => initialSession?.earnedRoundScore ?? null);
  const [deductionsAtEnd, setDeductionsAtEnd] = useState<{ cluesCost: number; wrongCost: number } | null>(
    () => initialSession?.deductionsAtEnd ?? null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [wrongGuesses, setWrongGuesses] = useState<Person[]>(() => {
    if (initialSession?.wrongGuessIds) {
      const byId = new Map(allPeople.map((p) => [p.id, p]));
      return initialSession.wrongGuessIds.map((id) => byId.get(id)).filter((p): p is Person => !!p);
    }
    return [];
  });
  const [showGhostPins, setShowGhostPins] = useState<boolean>(() => initialSession?.showGhostPins ?? true);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [wikiData, setWikiData] = useState<WikiSummaryData | null>(null);
  const [wikiLoading, setWikiLoading] = useState<boolean>(false);

  // 2-stegsbekräftelser utan webbläsarens confirm()
  const [confirmingSurrender, setConfirmingSurrender] = useState(false);
  const [confirmingCancelMatch, setConfirmingCancelMatch] = useState(false);

  // Enhetlig GameSetupModal ('freeplay' | 'match' | null)
  const [setupModalMode, setSetupModalMode] = useState<SetupModalMode | null>(null);

  // Match state (5 ronders spelomgång)
  const [isMatchActive, setIsMatchActive] = useState<boolean>(() => initialSession?.isMatchActive ?? false);
  const [matchRounds, setMatchRounds] = useState<Person[]>(() => {
    if (initialSession?.matchRoundIds && initialSession.isMatchActive) {
      const byId = new Map(allPeople.map((p) => [p.id, p]));
      return initialSession.matchRoundIds.map((id) => byId.get(id)).filter((p): p is Person => !!p);
    }
    return [];
  });
  const [currentRoundIndex, setCurrentRoundIndex] = useState<number>(() => initialSession?.currentRoundIndex ?? 0);
  const [matchResults, setMatchResults] = useState<MatchRoundResult[]>(() => {
    if (initialSession?.matchResults && initialSession.isMatchActive) {
      const byId = new Map(allPeople.map((p) => [p.id, p]));
      return initialSession.matchResults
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
        .filter((r): r is MatchRoundResult => !!r);
    }
    return [];
  });
  const [isMatchSummaryOpen, setIsMatchSummaryOpen] = useState<boolean>(() => initialSession?.isMatchSummaryOpen ?? false);

  // Eget quiz
  const [activeCustomQuiz, setActiveCustomQuiz] = useState<{ id: string; name: string } | null>(() =>
    initialSession?.isMatchActive && initialSession.customQuizId
      ? { id: initialSession.customQuizId, name: initialSession.customQuizName ?? '' }
      : null
  );
  const [customQuizSubmission, setCustomQuizSubmission] = useState<SubmitScoreResponse | null>(() =>
    initialSession?.isMatchActive && initialSession.customQuizId ? initialSession.customQuizSubmission ?? null : null
  );
  const matchLength = matchRounds.length || 5;
  const lastRoundIndex = matchLength - 1;

  // Spara spelsession i localStorage
  useEffect(() => {
    saveGeoSession({
      selectedTier: selectedTiers.length === 3 ? 'all' : (selectedTiers[0] ?? 'standard'),
      selectedTiers,
      selectedCentury: selectedCenturies.length === 0 ? 'all' : selectedCenturies.join(','),
      selectedCenturies,
      lifeStatus: lifeStatuses.length === 2 ? 'all' : (lifeStatuses[0] ?? 'historical'),
      lifeStatuses,
      onlySwedish: selectedCountries.length === 1 && selectedCountries[0] === 'Q34',
      selectedCountries,
      countryMatchMode,
      requireBothCoords,
      showGhostPins,
      currentPersonId: currentPerson.id,
      purchasedClues: Array.from(purchasedClues),
      expandedClues: Array.from(expandedClues),
      isSolved,
      isSurrendered,
      earnedRoundScore,
      deductionsAtEnd,
      wrongGuessIds: wrongGuesses.map((p) => p.id),
      isMatchActive,
      matchRoundIds: matchRounds.map((p) => p.id),
      currentRoundIndex,
      matchResults: matchResults.map((r) => ({
        personId: r.person.id,
        score: r.score,
        isSolved: r.isSolved,
        cluesUsed: r.cluesUsed,
        wrongGuessesCount: r.wrongGuessesCount,
      })),
      isMatchSummaryOpen,
      matchCentury: selectedCenturies.length === 0 ? 'all' : selectedCenturies.join(','),
      matchCenturies: selectedCenturies,
      matchTier: selectedTiers.length === 3 ? 'all' : (selectedTiers[0] ?? 'standard'),
      matchTiers: selectedTiers,
      matchLifeStatus: lifeStatuses.length === 2 ? 'all' : (lifeStatuses[0] ?? 'historical'),
      matchLifeStatuses: lifeStatuses,
      matchOnlySwedish: selectedCountries.length === 1 && selectedCountries[0] === 'Q34',
      matchCountries: selectedCountries,
      matchCountryMatchMode: countryMatchMode,
      customQuizId: activeCustomQuiz?.id ?? null,
      customQuizName: activeCustomQuiz?.name ?? null,
      customQuizSubmission,
    });
  }, [
    selectedTiers,
    selectedCenturies,
    lifeStatuses,
    selectedCountries,
    countryMatchMode,
    requireBothCoords,
    showGhostPins,
    currentPerson.id,
    purchasedClues,
    expandedClues,
    isSolved,
    isSurrendered,
    earnedRoundScore,
    deductionsAtEnd,
    wrongGuesses,
    isMatchActive,
    matchRounds,
    currentRoundIndex,
    matchResults,
    isMatchSummaryOpen,
    activeCustomQuiz,
    customQuizSubmission,
  ]);

  useEffect(() => {
    loadLocalWikipediaSummaries();
  }, []);

  useEffect(() => {
    setWikiData(null);
  }, [lang]);

  // UI state
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);
  const [isMobileSheetExpanded, setIsMobileSheetExpanded] = useState(false);

  const touchStartYRef = useRef<number | null>(null);
  const touchStartScrollTopRef = useRef<number>(0);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);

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
    } else if (deltaY > 25 && isMobileSheetExpanded && !isSolved && !isSurrendered) {
      if (touchStartScrollTopRef.current <= 0) {
        setIsMobileSheetExpanded(false);
        touchStartYRef.current = null;
      }
    }
  };

  const handleTouchEnd = () => {
    touchStartYRef.current = null;
  };

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [48.8566, 2.3522],
      zoom: 4,
      zoomControl: false,
      minZoom: 2,
      maxZoom: 18,
      zoomSnap: 0.1,
      zoomDelta: 0.25,
      wheelPxPerZoomLevel: 180,
    });

    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    const topoLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri, DeLorme, USGS, NPS',
        maxZoom: 18,
      }
    );

    const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    });

    topoLayer.addTo(map);

    L.control
      .layers(
        {
          '🗺️ Atlas (Esri)': topoLayer,
          '🌐 Standard (OSM)': osmLayer,
        },
        undefined,
        { position: 'bottomright' }
      )
      .addTo(map);

    const ghostLayerGroup = L.layerGroup().addTo(map);
    const layerGroup = L.layerGroup().addTo(map);
    ghostLayerGroupRef.current = ghostLayerGroup;
    layerGroupRef.current = layerGroup;
    mapRef.current = map;

    const timer = setTimeout(() => {
      if (mapRef.current) {
        map.invalidateSize();
      }
    }, 150);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  const lastFittedKeyRef = useRef<string>('');

  useEffect(() => {
    const timer = setTimeout(() => {
      mapRef.current?.invalidateSize();
    }, 60);
    return () => clearTimeout(timer);
  }, [isMobile, wrongGuesses.length, isSolved, isSurrendered]);

  // Update markers and polyline when currentPerson changes
  useEffect(() => {
    const map = mapRef.current;
    const layers = layerGroupRef.current;
    if (!map || !layers) return;

    layers.clearLayers();

    const birthCoord = currentPerson.birthPlace?.coord;
    const deathCoord = currentPerson.deathPlace?.coord;
    const isRevealed = isSolved || isSurrendered;

    const birthPlaceName = escapeHtml(
      getSafePlaceName(
        currentPerson.birthPlace,
        currentPerson,
        lang,
        isRevealed,
        isSv ? 'Födelseort' : 'Birthplace'
      )
    );
    const deathPlaceName = escapeHtml(
      getSafePlaceName(
        currentPerson.deathPlace,
        currentPerson,
        lang,
        isRevealed,
        isSv ? 'Dödsort' : 'Deathplace'
      )
    );

    const birthYear = currentPerson.birthDate.year;
    const deathYear = currentPerson.deathDate?.year;

    const fitKey = `${currentPerson.id}:${isMobile ? 'm' : 'd'}`;
    const shouldMoveCamera = lastFittedKeyRef.current !== fitKey;
    if (shouldMoveCamera) {
      lastFittedKeyRef.current = fitKey;
    }

    if (birthCoord && deathCoord) {
      const dist = haversineKm(birthCoord, deathCoord);

      if (dist < 8) {
        const mergedHtml = `
          <div class="geo-marker-container geo-marker-same geo-pos-above">
            <div class="geo-marker-pill">
              <span class="pin-icon">🏛️</span>
              <span class="pin-place">${birthPlaceName}</span>
              <span class="pin-year">${birthYear} – ${deathYear ?? (isSv ? 'nu levande' : 'alive')}</span>
            </div>
            <div class="geo-marker-tip"></div>
            <div class="geo-marker-dot"></div>
          </div>
        `;
        const icon = L.divIcon({
          html: mergedHtml,
          className: 'custom-geo-marker',
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        L.marker(birthCoord, { icon }).addTo(layers);
        if (shouldMoveCamera) {
          map.setView(birthCoord, isMobile ? 4.5 : 5.0, { animate: true });
        }
      } else {
        const birthHtml = `
          <div class="geo-marker-container geo-marker-birth geo-pos-above">
            <div class="geo-marker-pill">
              <span class="pin-icon">🐣</span>
              <span class="pin-place">${birthPlaceName}</span>
              <span class="pin-year">${birthYear}</span>
            </div>
            <div class="geo-marker-tip"></div>
            <div class="geo-marker-dot"></div>
          </div>
        `;
        const birthIcon = L.divIcon({
          html: birthHtml,
          className: 'custom-geo-marker',
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        L.marker(birthCoord, { icon: birthIcon }).addTo(layers);

        const deathHtml = `
          <div class="geo-marker-container geo-marker-death geo-pos-above">
            <div class="geo-marker-pill">
              <span class="pin-icon">🪦</span>
              <span class="pin-place">${deathPlaceName}</span>
              <span class="pin-year">${deathYear ?? (isSv ? 'nu' : 'now')}</span>
            </div>
            <div class="geo-marker-tip"></div>
            <div class="geo-marker-dot"></div>
          </div>
        `;
        const deathIcon = L.divIcon({
          html: deathHtml,
          className: 'custom-geo-marker',
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        L.marker(deathCoord, { icon: deathIcon }).addTo(layers);

        const curvePoints = getGeodesicPath(birthCoord, deathCoord);
        L.polyline(curvePoints, {
          color: '#c59b27',
          weight: 3.5,
          dashArray: '8, 8',
          opacity: 0.85,
        }).addTo(layers);

        if (shouldMoveCamera) {
          const bounds = L.latLngBounds([birthCoord, deathCoord]).pad(isMobile ? 0.65 : 0.8);
          map.fitBounds(bounds, {
            paddingTopLeft: isMobile ? [32, 32] : [70, 70],
            paddingBottomRight: isMobile ? [32, 32] : [390, 70],
            maxZoom: isMobile ? 4.8 : 5.2,
            animate: true,
          });
        }
      }
    } else if (birthCoord) {
      const birthHtml = `
        <div class="geo-marker-container geo-marker-birth geo-pos-above">
          <div class="geo-marker-pill">
            <span class="pin-icon">🐣</span>
            <span class="pin-place">${birthPlaceName}</span>
            <span class="pin-year">${birthYear}</span>
          </div>
          <div class="geo-marker-tip"></div>
          <div class="geo-marker-dot"></div>
        </div>
      `;
      const birthIcon = L.divIcon({
        html: birthHtml,
        className: 'custom-geo-marker',
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker(birthCoord, { icon: birthIcon }).addTo(layers);
      if (shouldMoveCamera) {
        map.setView(birthCoord, isMobile ? 4.3 : 4.8, { animate: true });
      }
    } else if (deathCoord) {
      const deathHtml = `
        <div class="geo-marker-container geo-marker-death geo-pos-above">
          <div class="geo-marker-pill">
            <span class="pin-icon">🪦</span>
            <span class="pin-place">${deathPlaceName}</span>
            <span class="pin-year">${deathYear ?? (isSv ? 'nu' : 'now')}</span>
          </div>
          <div class="geo-marker-tip"></div>
          <div class="geo-marker-dot"></div>
        </div>
      `;
      const deathIcon = L.divIcon({
        html: deathHtml,
        className: 'custom-geo-marker',
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker(deathCoord, { icon: deathIcon }).addTo(layers);
      if (shouldMoveCamera) {
        map.setView(deathCoord, isMobile ? 4.3 : 4.8, { animate: true });
      }
    } else if (shouldMoveCamera) {
      map.setView([35, 15], 3, { animate: true });
    }
  }, [currentPerson, lang, isSv, isMobile, isSolved, isSurrendered]);

  // Rita Spökmarkörer (Ghost Pins)
  useEffect(() => {
    const ghostLayers = ghostLayerGroupRef.current;
    if (!ghostLayers) return;

    ghostLayers.clearLayers();
    if (!showGhostPins || wrongGuesses.length === 0) return;

    const placedGhostCoords: [number, number][] = [];

    const getGhostSlot = (coord: [number, number]): number => {
      const nearby = placedGhostCoords.filter((c) => haversineKm(coord, c) < 18).length;
      placedGhostCoords.push(coord);
      return nearby;
    };

    const buildGhostMarkerHtml = (
      name: string,
      placeStr: string,
      yearStr: string,
      slot: number
    ): string => {
      const isTier2 = slot === 1;
      const isTier3 = slot >= 2;
      const tierClass = isTier3 ? 'geo-pos-tier3' : isTier2 ? 'geo-pos-tier2' : '';
      const stemHtml = isTier2 || isTier3 ? '<div class="geo-marker-stem"></div>' : '';

      return `
        <div class="geo-marker-container geo-marker-ghost geo-pos-below ${tierClass}">
          <div class="geo-marker-dot"></div>
          ${stemHtml}
          <div class="geo-marker-tip"></div>
          <div class="geo-marker-pill">
            <span class="pin-icon">👻</span>
            <span class="pin-place">${name}${placeStr ? ` ${placeStr}` : ''}</span>
            <span class="pin-year">${yearStr}</span>
          </div>
        </div>
      `;
    };

    for (const gp of wrongGuesses) {
      const gName = escapeHtml(loc(gp.name, lang, isSv ? 'Gissning' : 'Guess'));
      const gBirthCoord = gp.birthPlace?.coord;
      const gDeathCoord = gp.deathPlace?.coord;
      const gBirthPlace = escapeHtml(loc(gp.birthPlace?.name, lang, ''));
      const gDeathPlace = escapeHtml(loc(gp.deathPlace?.name, lang, ''));
      const gBirthYear = gp.birthDate.year;
      const gDeathYear = gp.deathDate?.year;

      if (gBirthCoord && gDeathCoord) {
        const dist = haversineKm(gBirthCoord, gDeathCoord);
        if (dist < 10) {
          const slot = getGhostSlot(gBirthCoord);
          const placeStr = gBirthPlace ? `· ${gBirthPlace}` : '';
          const yearStr = `${gBirthYear}–${gDeathYear ?? (isSv ? 'nu' : 'now')}`;
          const html = buildGhostMarkerHtml(gName, placeStr, yearStr, slot);
          L.marker(gBirthCoord, {
            icon: L.divIcon({ html, className: 'custom-geo-marker', iconSize: [0, 0], iconAnchor: [0, 0] }),
          }).addTo(ghostLayers);
        } else {
          const birthSlot = getGhostSlot(gBirthCoord);
          const birthPlaceStr = gBirthPlace ? `(${gBirthPlace})` : '';
          const birthYearStr = `🐣 ${gBirthYear}`;
          const birthHtml = buildGhostMarkerHtml(gName, birthPlaceStr, birthYearStr, birthSlot);
          L.marker(gBirthCoord, {
            icon: L.divIcon({ html: birthHtml, className: 'custom-geo-marker', iconSize: [0, 0], iconAnchor: [0, 0] }),
          }).addTo(ghostLayers);

          const deathSlot = getGhostSlot(gDeathCoord);
          const deathPlaceStr = gDeathPlace ? `(${gDeathPlace})` : '';
          const deathYearStr = `🪦 ${gDeathYear ?? (isSv ? 'nu' : 'now')}`;
          const deathHtml = buildGhostMarkerHtml(gName, deathPlaceStr, deathYearStr, deathSlot);
          L.marker(gDeathCoord, {
            icon: L.divIcon({ html: deathHtml, className: 'custom-geo-marker', iconSize: [0, 0], iconAnchor: [0, 0] }),
          }).addTo(ghostLayers);

          const curve = getGeodesicPath(gBirthCoord, gDeathCoord);
          L.polyline(curve, {
            color: '#64748b',
            weight: 2,
            dashArray: '4, 6',
            opacity: 0.65,
          }).addTo(ghostLayers);
        }
      } else if (gBirthCoord) {
        const slot = getGhostSlot(gBirthCoord);
        const placeStr = gBirthPlace ? `· ${gBirthPlace}` : '';
        const yearStr = `${gBirthYear}–${gDeathYear ?? (isSv ? 'nu' : 'now')}`;
        const birthHtml = buildGhostMarkerHtml(gName, placeStr, yearStr, slot);
        L.marker(gBirthCoord, {
          icon: L.divIcon({ html: birthHtml, className: 'custom-geo-marker', iconSize: [0, 0], iconAnchor: [0, 0] }),
        }).addTo(ghostLayers);
      } else if (gDeathCoord) {
        const slot = getGhostSlot(gDeathCoord);
        const placeStr = gDeathPlace ? `· ${gDeathPlace}` : '';
        const yearStr = `${gBirthYear}–${gDeathYear ?? (isSv ? 'nu' : 'now')}`;
        const deathHtml = buildGhostMarkerHtml(gName, placeStr, yearStr, slot);
        L.marker(gDeathCoord, {
          icon: L.divIcon({ html: deathHtml, className: 'custom-geo-marker', iconSize: [0, 0], iconAnchor: [0, 0] }),
        }).addTo(ghostLayers);
      }
    }
  }, [wrongGuesses, showGhostPins, lang, isSv]);

  const focusPersonOnMap = (person: Person) => {
    const map = mapRef.current;
    if (!map) return;
    setShowGhostPins(true);
    if (isMobile) {
      setIsMobileSheetExpanded(false);
    }
    const b = person.birthPlace?.coord;
    const d = person.deathPlace?.coord;
    if (b && d && haversineKm(b, d) >= 10) {
      const bounds = L.latLngBounds([b, d]).pad(isMobile ? 0.65 : 0.8);
      map.fitBounds(bounds, {
        paddingTopLeft: isMobile ? [32, 32] : [70, 70],
        paddingBottomRight: isMobile ? [32, 32] : [390, 70],
        maxZoom: 5.2,
        animate: true,
      });
    } else if (b) {
      map.setView(b, 5.0, { animate: true });
    } else if (d) {
      map.setView(d, 5.0, { animate: true });
    }
  };

  const pickRandomPreferUnsolved = (pool: Person[]): Person => {
    const unsolved = solvedPersonIds ? pool.filter((p) => !solvedPersonIds.has(p.id)) : pool;
    const source = unsolved.length > 0 ? unsolved : pool;
    return source[Math.floor(Math.random() * source.length)] || allPeople[0]!;
  };

  const handleNextPerson = (specified?: Person, overridePool?: Person[]) => {
    let next: Person;
    if (specified) {
      next = specified;
    } else {
      const pool = overridePool ?? eligiblePeople;
      const candidates = pool.filter((p) => p.id !== currentPerson.id);
      next = pickRandomPreferUnsolved(candidates.length > 0 ? candidates : pool);
    }
    setCurrentPerson(next);
    setPurchasedClues(new Set());
    setExpandedClues(new Set(getFreeClues(next)));
    setIsSolved(false);
    setIsSurrendered(false);
    setConfirmingSurrender(false);
    setEarnedRoundScore(null);
    setDeductionsAtEnd(null);
    setSearchQuery('');
    setWrongGuesses([]);
    setShowSuggestions(false);
    setWikiData(null);
    setWikiLoading(false);
    setIsSidebarOpen(true);
    setIsMobileSheetExpanded(false);
  };

  // Om användaren väljer "Spela som gåta i GeoGuesser" från PersonModal
  useEffect(() => {
    if (!initialPersonId) return;
    const found = allPeople.find((p) => p.id === initialPersonId);
    if (found && found.id !== currentPerson.id) {
      if (isMatchActive) {
        cancelMatch();
      }
      handleNextPerson(found);
    }
  }, [initialPersonId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleApplyFreePlay = (nextFilters: GameFilters) => {
    setSelectedTiers(nextFilters.tiers);
    setSelectedCenturies(nextFilters.centuries);
    setLifeStatuses(nextFilters.lifeStatuses);
    setSelectedCountries(nextFilters.countries);
    setCountryMatchMode(nextFilters.countryMatchMode);
    setRequireBothCoords(nextFilters.requireBothCoords);
    setSetupModalMode(null);

    const candidates = filterPeopleWith(
      nextFilters.tiers,
      nextFilters.centuries,
      nextFilters.lifeStatuses,
      nextFilters.countries,
      nextFilters.countryMatchMode,
      nextFilters.requireBothCoords
    );
    const currentMatches = candidates.some((p) => p.id === currentPerson.id);
    if (candidates.length > 0 && !currentMatches) {
      handleNextPerson(pickRandomPreferUnsolved(candidates), candidates);
    }
  };

  const handleStartMatch = (nextFilters: GameFilters) => {
    const candidates = filterPeopleWith(
      nextFilters.tiers,
      nextFilters.centuries,
      nextFilters.lifeStatuses,
      nextFilters.countries,
      nextFilters.countryMatchMode,
      nextFilters.requireBothCoords
    );

    if (candidates.length < 5) return;

    const unsolved = solvedPersonIds ? candidates.filter((p) => !solvedPersonIds.has(p.id)) : candidates;
    const pool = unsolved.length >= 5 ? unsolved : candidates;
    const shuffled = [...pool].sort(() => 0.5 - Math.random());
    const five = shuffled.slice(0, 5);

    setSelectedTiers(nextFilters.tiers);
    setSelectedCenturies(nextFilters.centuries);
    setLifeStatuses(nextFilters.lifeStatuses);
    setSelectedCountries(nextFilters.countries);
    setCountryMatchMode(nextFilters.countryMatchMode);
    setRequireBothCoords(nextFilters.requireBothCoords);

    setMatchRounds(five);
    setCurrentRoundIndex(0);
    setMatchResults([]);
    setIsMatchActive(true);
    setIsMatchSummaryOpen(false);
    setConfirmingCancelMatch(false);
    setSetupModalMode(null);
    if (activeCustomQuiz) onExitCustomQuiz?.();
    setActiveCustomQuiz(null);
    setCustomQuizSubmission(null);

    handleNextPerson(five[0]);
  };

  /** Startar (eller startar om) ett eget quiz med personerna i skaparens ordning. */
  const startCustomQuiz = (quiz: { id: string; name: string }, persons: Person[]) => {
    if (persons.length === 0) return;
    setMatchRounds(persons);
    setCurrentRoundIndex(0);
    setMatchResults([]);
    setIsMatchActive(true);
    setIsMatchSummaryOpen(false);
    setConfirmingCancelMatch(false);
    setSetupModalMode(null);
    setActiveCustomQuiz({ id: quiz.id, name: quiz.name });
    setCustomQuizSubmission(null);
    handleNextPerson(persons[0]);
  };

  useEffect(() => {
    if (!customQuiz) return;
    const { quiz } = customQuiz;
    if (isMatchActive && activeCustomQuiz?.id === quiz.id && matchRounds.length === quiz.personIds.length) return;
    const byId = new Map(allPeople.map((p) => [p.id, p]));
    const persons = quiz.personIds.map((id) => byId.get(id)).filter((p): p is Person => !!p);
    startCustomQuiz(quiz, persons);
  }, [customQuiz?.startNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleNextMatchRound = () => {
    if (currentRoundIndex < lastRoundIndex) {
      const nextIdx = currentRoundIndex + 1;
      setCurrentRoundIndex(nextIdx);
      handleNextPerson(matchRounds[nextIdx]);
    } else {
      setIsMatchSummaryOpen(true);
    }
  };

  const cancelMatch = () => {
    setIsMatchActive(false);
    setMatchRounds([]);
    setMatchResults([]);
    setCurrentRoundIndex(0);
    setIsMatchSummaryOpen(false);
    setConfirmingCancelMatch(false);
    if (activeCustomQuiz) onExitCustomQuiz?.();
    setActiveCustomQuiz(null);
    setCustomQuizSubmission(null);
  };

  // Data helpers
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

  const occupations = currentPerson.occupations.map((o) => loc(o.name, lang)).filter(Boolean);
  const citizenship = currentPerson.citizenship.map((c) => loc(c.name, lang)).filter(Boolean);
  const works = currentPerson.notableWorks.map((w) => loc(w.name, lang)).filter(Boolean);

  const guessFeedbacks = useMemo(
    () => wrongGuesses.map((gp) => compareGuess(gp, currentPerson, lang)),
    [wrongGuesses, currentPerson, lang]
  );

  const availableClues = useMemo<ClueType[]>(() => {
    const list: ClueType[] = ['profile'];
    if (occupations.length > 0 || desc) list.push('occupation');
    if (works.length > 0) list.push('works');
    list.push('wikiSummary');
    if (currentPerson.image?.thumb) list.push('portrait');
    return list;
  }, [occupations.length, desc, works.length, currentPerson.image?.thumb]);

  const freeClues = useMemo(() => new Set(getFreeClues(currentPerson)), [currentPerson]);

  const revealedCluesCount = useMemo(
    () => availableClues.filter((c) => purchasedClues.has(c) || freeClues.has(c)).length,
    [availableClues, purchasedClues, freeClues]
  );

  const toggleClue = (type: ClueType) => {
    if (!isSolved && !isSurrendered && !purchasedClues.has(type) && !freeClues.has(type)) {
      setPurchasedClues((prev) => {
        const next = new Set(prev);
        next.add(type);
        return next;
      });
      setExpandedClues((prev) => {
        const next = new Set(prev);
        next.add(type);
        return next;
      });
      return;
    }

    setExpandedClues((prev) => {
      const next = new Set(prev);
      if (next.has(type)) {
        next.delete(type);
      } else {
        next.add(type);
      }
      return next;
    });
  };

  const currentPotentialScore = useMemo(() => {
    let base = getBasePoints(currentPerson.tier);
    for (const clue of purchasedClues) {
      base -= CLUE_COSTS[clue] ?? 100;
    }
    base -= wrongGuesses.length * WRONG_GUESS_PENALTY;
    return Math.max(MIN_ROUND_SCORE, base);
  }, [currentPerson, purchasedClues, wrongGuesses]);

  const score = earnedRoundScore ?? (isSolved ? currentPotentialScore : 0);

  const handleSelectGuess = (person: Person) => {
    setShowSuggestions(false);
    setSearchQuery('');

    if (person.id === currentPerson.id) {
      const cluesCost = Array.from(purchasedClues).reduce((sum, c) => sum + (CLUE_COSTS[c] ?? 0), 0);
      const wrongCost = wrongGuesses.length * WRONG_GUESS_PENALTY;
      const base = getBasePoints(currentPerson.tier);
      const finalScore = Math.max(MIN_ROUND_SCORE, base - cluesCost - wrongCost);

      setEarnedRoundScore(finalScore);
      setDeductionsAtEnd({ cluesCost, wrongCost });
      setIsSolved(true);
      setConfirmingSurrender(false);

      onRoundComplete?.({
        personId: currentPerson.id,
        personName: loc(currentPerson.name, lang, 'Okänd'),
        tier: currentPerson.tier,
        score: finalScore,
        isSolved: true,
        cluesUsedCount: purchasedClues.size,
        wrongGuessesCount: wrongGuesses.length,
      });

      if (isMatchActive) {
        const newResult: MatchRoundResult = {
          person: currentPerson,
          score: finalScore,
          isSolved: true,
          cluesUsed: Array.from(purchasedClues),
          wrongGuessesCount: wrongGuesses.length,
        };
        const updatedResults = [...matchResults, newResult];
        setMatchResults(updatedResults);

        if (currentRoundIndex === lastRoundIndex) {
          onMatchComplete?.({
            totalScore: updatedResults.reduce((acc, r) => acc + r.score, 0),
            solvedCount: updatedResults.filter((r) => r.isSolved).length,
            tierFilter: selectedTiers.join(','),
            centuryFilter: selectedCenturies.length === 0 ? 'all' : selectedCenturies.join(','),
            swedishOnly: selectedCountries.length === 1 && selectedCountries[0] === 'Q34',
            rounds: updatedResults.map((r) => ({
              personId: r.person.id,
              personName: loc(r.person.name, lang, 'Okänd'),
              score: r.score,
              isSolved: r.isSolved,
            })),
          });
        }
      }

      setIsSidebarOpen(true);
      setIsMobileSheetExpanded(true);
      setTimeout(() => sheetScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }), 30);
    } else {
      if (!wrongGuesses.some((wg) => wg.id === person.id)) {
        setWrongGuesses((prev) => [person, ...prev]);
      }
    }
  };

  const handleSurrender = () => {
    const cluesCost = Array.from(purchasedClues).reduce((sum, c) => sum + (CLUE_COSTS[c] ?? 0), 0);
    const wrongCost = wrongGuesses.length * WRONG_GUESS_PENALTY;
    setIsSurrendered(true);
    setConfirmingSurrender(false);
    setEarnedRoundScore(0);
    setDeductionsAtEnd({ cluesCost, wrongCost });

    onRoundComplete?.({
      personId: currentPerson.id,
      personName: loc(currentPerson.name, lang, 'Okänd'),
      tier: currentPerson.tier,
      score: 0,
      isSolved: false,
      cluesUsedCount: purchasedClues.size,
      wrongGuessesCount: wrongGuesses.length,
    });

    if (isMatchActive) {
      const newResult: MatchRoundResult = {
        person: currentPerson,
        score: 0,
        isSolved: false,
        cluesUsed: Array.from(purchasedClues),
        wrongGuessesCount: wrongGuesses.length,
      };
      const updatedResults = [...matchResults, newResult];
      setMatchResults(updatedResults);

      if (currentRoundIndex === lastRoundIndex) {
        onMatchComplete?.({
          totalScore: updatedResults.reduce((acc, r) => acc + r.score, 0),
          solvedCount: updatedResults.filter((r) => r.isSolved).length,
          tierFilter: selectedTiers.join(','),
          centuryFilter: selectedCenturies.length === 0 ? 'all' : selectedCenturies.join(','),
          swedishOnly: selectedCountries.length === 1 && selectedCountries[0] === 'Q34',
          rounds: updatedResults.map((r) => ({
            personId: r.person.id,
            personName: loc(r.person.name, lang, 'Okänd'),
            score: r.score,
            isSolved: r.isSolved,
          })),
        });
      }
    }

    setIsSidebarOpen(true);
    setIsMobileSheetExpanded(true);
    setTimeout(() => sheetScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }), 30);
  };

  const suggestions = useMemo(() => {
    if (!searchQuery.trim() || searchQuery.length < 2 || isSolved || isSurrendered) return [];
    return searchPeopleForgiving(searchQuery, allPeople, 6);
  }, [searchQuery, allPeople, isSolved, isSurrendered]);

  // Hämta Wikipedia-ingress när ledtråden öppnas eller när gåtan är avslutad
  useEffect(() => {
    if (!purchasedClues.has('wikiSummary') && !expandedClues.has('wikiSummary') && !isSolved && !isSurrendered) return;
    if (wikiData || wikiLoading) return;

    setWikiLoading(true);
    getPersonWikipediaSummary(currentPerson, lang)
      .then((data) => {
        if (data) setWikiData(data);
      })
      .finally(() => {
        setWikiLoading(false);
      });
  }, [purchasedClues, expandedClues, isSolved, isSurrendered, currentPerson, lang, wikiData, wikiLoading]);

  const sanitizedWikiSummary = wikiData?.sanitized || '';
  const wikiSummary = wikiData?.raw || null;
  const wikiTitle = wikiData?.title || currentPerson.wiki[lang] || currentPerson.wiki.sv || currentPerson.wiki.en;
  const wikiDomain = wikiData?.lang || (currentPerson.wiki[lang] ? lang : currentPerson.wiki.sv ? 'sv' : 'en');
  const wikiUrl = wikiTitle
    ? `https://${wikiDomain}.wikipedia.org/wiki/${encodeURIComponent(wikiTitle)}`
    : undefined;

  // Kompakt sammanfattning för den flytande inställningspillen
  const filterSummaryText = useMemo(() => {
    const tierPart = (() => {
      const hasS = selectedTiers.includes('standard');
      const hasH = selectedTiers.includes('hard');
      const hasVH = selectedTiers.includes('very_hard');
      if (hasS && !hasH && !hasVH) return '⭐ Standard';
      if (hasS && hasH && !hasVH) return isSv ? '🔥 Svår' : '🔥 Hard';
      if (hasS && hasH && hasVH) return isSv ? '⚡ Mycket svår' : '⚡ Very Hard';
      return selectedTiers
        .map((t) => (t === 'standard' ? '⭐' : t === 'hard' ? '🔥' : '⚡'))
        .join('');
    })();

    const parts = [tierPart];
    if (lifeStatuses.length === 1 && lifeStatuses[0] === 'living') {
      parts.push(isSv ? 'Nu levande' : 'Living');
    } else if (lifeStatuses.length === 2) {
      parts.push(isSv ? 'Alla tider' : 'All');
    }
    if (selectedCountries.length === 1) {
      const flag = COUNTRY_FLAGS[selectedCountries[0]!] ?? '🌍';
      parts.push(flag);
    } else if (selectedCountries.length > 1) {
      parts.push(`${selectedCountries.length} ${isSv ? 'länder' : 'countries'}`);
    }
    if (selectedCenturies.length > 0) {
      parts.push(`${selectedCenturies.length} ${isSv ? 'ep.' : 'era'}`);
    }
    return parts.join(' · ');
  }, [selectedTiers, lifeStatuses, selectedCountries, selectedCenturies, isSv]);

  const currentFilters: GameFilters = {
    tiers: selectedTiers,
    centuries: selectedCenturies,
    lifeStatuses,
    countries: selectedCountries,
    countryMatchMode,
    requireBothCoords,
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        display: isMobile ? 'flex' : 'block',
        flexDirection: 'column',
      }}
    >
      {/* MOBIL ZON 1: DOCKAD TOPPBALK MED LIVSRESA, SNABBKONTROLLER & SÖKFÄLT */}
      {isMobile && (
        <div
          style={{
            flexShrink: 0,
            background: '#ffffff',
            borderBottom: '1.5px solid var(--border-color)',
            padding: '8px 10px',
            zIndex: 1200,
            boxShadow: '0 2px 10px rgba(0, 0, 0, 0.06)',
            display: 'flex',
            flexDirection: 'column',
            gap: '7px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                minWidth: 0,
                flex: 1,
                overflowX: 'auto',
                scrollbarWidth: 'none',
              }}
            >
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  background: '#f0fdf4',
                  border: '1px solid #86efac',
                  padding: '4px 8px',
                  borderRadius: '999px',
                  flexShrink: 0,
                }}
              >
                <span style={{ fontSize: '0.88rem' }}>🐣</span>
                <strong style={{ color: '#166534', fontWeight: 900, fontSize: '0.86rem' }}>{birthYear}</strong>
                <span
                  style={{
                    color: '#0f172a',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    maxWidth: '90px',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {safeBirthPlaceLabel}
                </span>
              </div>

              <span style={{ color: '#94a3b8', fontWeight: 900, fontSize: '0.8rem', flexShrink: 0 }}>➔</span>

              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  background: isLiving ? '#fff1f2' : '#fef2f2',
                  border: isLiving ? '1px solid #fecdd3' : '1px solid #fecaca',
                  padding: '4px 8px',
                  borderRadius: '999px',
                  flexShrink: 0,
                }}
              >
                <span style={{ fontSize: '0.88rem' }}>{isLiving ? '❤️' : '🪦'}</span>
                <strong style={{ color: isLiving ? '#be123c' : '#991b1b', fontWeight: 900, fontSize: '0.86rem' }}>
                  {isLiving ? (isSv ? 'Nu' : 'Now') : deathYear}
                </strong>
                {!isLiving && (
                  <span
                    style={{
                      color: '#0f172a',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      maxWidth: '90px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {safeDeathPlaceLabel}
                  </span>
                )}
              </div>

              <span
                style={{
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1e40af',
                  padding: '4px 7px',
                  borderRadius: '999px',
                  fontWeight: 800,
                  fontSize: '0.76rem',
                  flexShrink: 0,
                }}
              >
                {lifespan} {isSv ? 'år' : 'yr'}
              </span>
            </div>

            {/* Snabbknappar: Inställningar/Match + Ny gåta */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
              {isMatchActive ? (
                confirmingCancelMatch ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <button
                      type="button"
                      onClick={cancelMatch}
                      style={{
                        minHeight: '32px',
                        padding: '4px 8px',
                        borderRadius: '8px',
                        border: 'none',
                        background: '#dc2626',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: '0.74rem',
                      }}
                    >
                      {isSv ? 'Avbryt?' : 'Quit?'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingCancelMatch(false)}
                      style={{
                        minHeight: '32px',
                        padding: '4px 7px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: '#fff',
                        color: 'var(--text-secondary)',
                        fontWeight: 700,
                        fontSize: '0.74rem',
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
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      minHeight: '34px',
                      padding: '5px 9px',
                      borderRadius: '10px',
                      background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                      color: '#fff',
                      border: 'none',
                      fontWeight: 800,
                      fontSize: '0.76rem',
                    }}
                    title={isSv ? 'Match pågår – tryck för att avbryta' : 'Match active – tap to cancel'}
                  >
                    <Trophy size={13} style={{ color: '#fbbf24' }} />
                    <span>{currentRoundIndex + 1}/{matchLength}</span>
                  </button>
                )
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setSetupModalMode('freeplay')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '4px',
                      minHeight: '34px',
                      padding: '5px 9px',
                      borderRadius: '10px',
                      background: '#f8fafc',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-color)',
                      fontWeight: 800,
                      fontSize: '0.78rem',
                    }}
                    title={isSv ? 'Spelläge & filter' : 'Game mode & filters'}
                  >
                    <SlidersHorizontal size={14} />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNextPerson()}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minHeight: '34px',
                      padding: '5px 9px',
                      borderRadius: '10px',
                      background: '#f8fafc',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-color)',
                      fontWeight: 800,
                      fontSize: '0.78rem',
                    }}
                    title={isSv ? 'Ny gåta' : 'New puzzle'}
                  >
                    <Shuffle size={14} style={{ color: 'var(--accent-gold-dark)' }} />
                  </button>
                </>
              )}
            </div>
          </div>

          {(!birthCoord || (!deathCoord && !isLiving)) && (
            <div
              style={{
                background: '#fef3c7',
                color: '#92400e',
                border: '1px solid #fde68a',
                padding: '3px 10px',
                borderRadius: '8px',
                fontSize: '0.74rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <AlertTriangle size={13} />
              <span>
                {!birthCoord && !deathCoord
                  ? isSv
                    ? 'Inga koordinater'
                    : 'No coordinates'
                  : !birthCoord
                  ? isSv
                    ? `"${safeBirthPlaceLabel}" saknar koordinater`
                    : `"${safeBirthPlaceLabel}" lacks coords`
                  : isSv
                  ? `"${safeDeathPlaceLabel}" saknar koordinater`
                  : `"${safeDeathPlaceLabel}" lacks coords`}
              </span>
            </div>
          )}

          {!isSolved && !isSurrendered ? (
            <GuessInput
              lang={lang}
              searchQuery={searchQuery}
              suggestions={suggestions}
              showSuggestions={showSuggestions}
              wrongGuesses={wrongGuesses}
              isMobile
              onQueryChange={(q) => {
                setSearchQuery(q);
                setShowSuggestions(true);
              }}
              onFocus={() => setShowSuggestions(true)}
              onCloseSuggestions={() => setShowSuggestions(false)}
              onSelectGuess={handleSelectGuess}
            />
          ) : (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '6px 10px',
                borderRadius: '10px',
                background: isSolved ? '#dcfce7' : '#fee2e2',
                border: `1.5px solid ${isSolved ? '#4ade80' : '#fca5a5'}`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                <span>{isSolved ? '🎉' : '👀'}</span>
                <strong
                  style={{
                    fontSize: '0.94rem',
                    color: '#0f172a',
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
                      fontSize: '0.76rem',
                      fontWeight: 800,
                      padding: '2px 7px',
                      borderRadius: '999px',
                      flexShrink: 0,
                    }}
                  >
                    +{score} p
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (isMatchActive) {
                    if (currentRoundIndex < lastRoundIndex) handleNextMatchRound();
                    else setIsMatchSummaryOpen(true);
                  } else {
                    handleNextPerson();
                  }
                }}
                style={{
                  background: 'var(--accent-blue)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  flexShrink: 0,
                  cursor: 'pointer',
                }}
              >
                <span>{isSv ? 'Nästa' : 'Next'}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* 1. KARTYTA (+ flytande spöknål-kontroll som aldrig överlappar topp- eller bottenbalken) */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          flex: isMobile ? 1 : undefined,
          height: isMobile ? 'auto' : '100%',
          minHeight: isMobile ? '150px' : undefined,
        }}
      >
        <div
          ref={mapContainerRef}
          style={{
            width: '100%',
            height: '100%',
            zIndex: 1,
          }}
        />

        {wrongGuesses.length > 0 && !isSolved && !isSurrendered && (
          <button
            type="button"
            onClick={() => setShowGhostPins((v) => !v)}
            className="map-ghost-toggle"
            style={{
              position: 'absolute',
              left: isMobile ? '10px' : '54px',
              bottom: isMobile ? '28px' : '22px',
              zIndex: 900,
              background: showGhostPins ? 'rgba(255, 255, 255, 0.94)' : 'rgba(248, 250, 252, 0.85)',
              backdropFilter: 'blur(8px)',
              border: '1px solid var(--border-color)',
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.14)',
              borderRadius: '999px',
              padding: '5px 11px',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '0.75rem',
              fontWeight: 700,
              color: showGhostPins ? '#1e293b' : '#64748b',
              cursor: 'pointer',
            }}
            title={isSv ? 'Visa/dölj felgissade personer på kartan' : 'Show/hide wrong guesses on map'}
          >
            <span>👻</span>
            <span>
              {showGhostPins
                ? isSv
                  ? 'Spöknålar: På'
                  : 'Ghost pins: On'
                : isSv
                ? 'Spöknålar: Av'
                : 'Ghost pins: Off'}
            </span>
          </button>
        )}
      </div>

      {/* 2. DESKTOP TOPP-OVERLAY: KOMPAKT INSTÄLLNINGSPILL + CENTRERAD LIVSRESA-HUD */}
      {!isMobile && (
        <div
          style={{
            position: 'absolute',
            top: '14px',
            left: '14px',
            right: isSidebarOpen ? '413px' : '14px',
            zIndex: 1000,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          {/* Vänster: Kompakt spelläges-pill i frispel (döljs i Match eftersom matchstatus visas i sidopanelen) */}
          {!isMatchActive ? (
            <div
              style={{
                pointerEvents: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                background: 'rgba(255, 255, 255, 0.95)',
                backdropFilter: 'blur(12px)',
                padding: '5px',
                borderRadius: '999px',
                border: '1px solid var(--border-color)',
                boxShadow: '0 4px 14px rgba(0,0,0,0.12)',
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                onClick={() => setSetupModalMode('freeplay')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 11px',
                  borderRadius: '999px',
                  border: 'none',
                  background: '#f8fafc',
                  color: 'var(--text-primary)',
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                }}
                title={isSv ? 'Ändra svårighetsgrad, epok eller land' : 'Change difficulty, era or country'}
              >
                <span>{filterSummaryText}</span>
                <ChevronDown size={13} style={{ color: 'var(--text-muted)' }} />
              </button>

              <button
                type="button"
                onClick={() => handleNextPerson()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '5px 11px',
                  borderRadius: '999px',
                  background: 'var(--accent-gold)',
                  color: '#fff',
                  border: 'none',
                  fontWeight: 800,
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                }}
                title={isSv ? 'Slumpa en ny person' : 'New random mystery person'}
              >
                <Shuffle size={13} />
                <span>{isSv ? 'Ny gåta' : 'New'}</span>
              </button>

              <button
                type="button"
                onClick={() => setSetupModalMode('match')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 11px',
                  borderRadius: '999px',
                  background: '#eff6ff',
                  color: '#1e3a8a',
                  border: '1px solid #bfdbfe',
                  fontWeight: 800,
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                }}
                title={isSv ? 'Starta en 5-ronders match' : 'Start a 5-round match'}
              >
                <Trophy size={13} style={{ color: '#d97706' }} />
                <span>{isSv ? 'Match' : 'Match'}</span>
              </button>
            </div>
          ) : (
            <div />
          )}

          {/* Mitten/Höger: Kompakt Fakta-HUD (Född -> Död + Ålder/Avstånd) */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '4px',
              margin: '0 auto',
            }}
          >
            <div
              style={{
                pointerEvents: 'auto',
                background: '#ffffff',
                padding: '6px 14px',
                borderRadius: '999px',
                border: '1.5px solid #cbd5e1',
                boxShadow: '0 4px 18px rgba(0, 0, 0, 0.18)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                fontSize: '0.84rem',
                whiteSpace: 'nowrap',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  background: '#f0fdf4',
                  border: '1px solid #86efac',
                  padding: '3px 9px',
                  borderRadius: '999px',
                }}
              >
                <span style={{ fontSize: '0.9rem' }}>🐣</span>
                <strong style={{ color: '#166534', fontWeight: 900 }}>{birthYear}</strong>
                <span style={{ color: '#0f172a', fontWeight: 700 }}>{safeBirthPlaceLabel}</span>
              </div>

              <span style={{ color: '#94a3b8', fontWeight: 900 }}>➔</span>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  background: isLiving ? '#fff1f2' : '#fef2f2',
                  border: isLiving ? '1px solid #fecdd3' : '1px solid #fecaca',
                  padding: '3px 9px',
                  borderRadius: '999px',
                }}
              >
                <span style={{ fontSize: '0.9rem' }}>{isLiving ? '❤️' : '🪦'}</span>
                <strong style={{ color: isLiving ? '#be123c' : '#991b1b', fontWeight: 900 }}>
                  {isLiving ? (isSv ? 'Levande' : 'Alive') : deathYear}
                </strong>
                {!isLiving && <span style={{ color: '#0f172a', fontWeight: 700 }}>{safeDeathPlaceLabel}</span>}
              </div>

              <div style={{ width: '1px', height: '14px', background: '#cbd5e1', flexShrink: 0 }} />

              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                <span
                  style={{
                    background: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    color: '#1e40af',
                    padding: '2px 8px',
                    borderRadius: '999px',
                    fontWeight: 800,
                    fontSize: '0.78rem',
                  }}
                >
                  {lifespan} {isSv ? 'år' : 'yr'}
                </span>
                {distanceKm !== null && (
                  <span style={{ fontSize: '0.76rem', color: '#475569', fontWeight: 700 }}>
                    {distanceKm === 0 ? (isSv ? 'Samma ort' : 'Same city') : `${distanceKm.toLocaleString('sv-SE')} km`}
                  </span>
                )}
              </div>
            </div>

            {(!birthCoord || (!deathCoord && !isLiving)) && (
              <div
                style={{
                  pointerEvents: 'auto',
                  background: 'rgba(254, 243, 199, 0.95)',
                  color: '#92400e',
                  border: '1px solid #fde68a',
                  padding: '3px 11px',
                  borderRadius: '999px',
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
                }}
              >
                <AlertTriangle size={12} />
                <span>
                  {!birthCoord && !deathCoord
                    ? isSv
                      ? 'Inga koordinater'
                      : 'No coordinates'
                    : !birthCoord
                    ? isSv
                      ? `"${safeBirthPlaceLabel}" saknar koordinater`
                      : `"${safeBirthPlaceLabel}" lacks coords`
                    : isSv
                    ? `"${safeDeathPlaceLabel}" saknar koordinater`
                    : `"${safeDeathPlaceLabel}" lacks coords`}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MOBIL ZON 3: DOCKAD BOTTENBALK */}
      {isMobile && (
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          style={{
            flexShrink: 0,
            background: '#ffffff',
            borderTop: '1.5px solid var(--border-color)',
            padding: '8px 12px calc(8px + env(safe-area-inset-bottom, 0px))',
            zIndex: 1100,
            boxShadow: '0 -3px 14px rgba(0, 0, 0, 0.08)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {!isSolved && !isSurrendered && guessFeedbacks.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#475569' }}>
                  {isSv ? `Senaste gissning (${guessFeedbacks.length}):` : `Latest guess (${guessFeedbacks.length}):`}
                </span>
                {guessFeedbacks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setIsMobileSheetExpanded(true)}
                    style={{
                      background: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      color: '#1d4ed8',
                      borderRadius: '999px',
                      padding: '2px 9px',
                      fontSize: '0.74rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {isSv ? `Alla (${guessFeedbacks.length}) ▲` : `All (${guessFeedbacks.length}) ▲`}
                  </button>
                )}
              </div>

              <GuessHistory
                lang={lang}
                guessFeedbacks={guessFeedbacks}
                maxVisible={1}
                onFocusPerson={focusPersonOnMap}
              />
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                padding: '9px 12px',
                borderRadius: '12px',
                background: '#fff9e6',
                border: '1.5px solid #fbbf24',
                color: '#92400e',
                fontWeight: 900,
                fontSize: '0.9rem',
                flexShrink: 0,
              }}
            >
              <Sparkles size={14} style={{ color: '#d97706' }} />
              <span>{isSolved || isSurrendered ? `${score} p` : `${currentPotentialScore} p`}</span>
            </div>

            <button
              type="button"
              onClick={() => setIsMobileSheetExpanded(true)}
              style={{
                flex: 1,
                minHeight: '44px',
                padding: '10px 14px',
                borderRadius: '12px',
                border: 'none',
                background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                color: '#ffffff',
                fontWeight: 800,
                fontSize: '0.9rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '7px',
                boxShadow: '0 4px 12px rgba(37, 99, 235, 0.25)',
                cursor: 'pointer',
              }}
            >
              <span>
                {isSolved || isSurrendered
                  ? isSv
                    ? 'Visa resultat & biografi'
                    : 'View result & biography'
                  : isSv
                  ? `Ledtrådar (${revealedCluesCount}/${availableClues.length})`
                  : `Clues (${revealedCluesCount}/${availableClues.length})`}
              </span>
              <ChevronUp size={18} />
            </button>
          </div>
        </div>
      )}

      {/* MOBIL BACKDROP */}
      {isMobile && isMobileSheetExpanded && (
        <div
          onClick={() => setIsMobileSheetExpanded(false)}
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.3)',
            zIndex: 1250,
          }}
        />
      )}

      {/* 4. FLYTANDE SIDOPANEL PÅ DESKTOP / EXPANDERBAR DRAWER PÅ MOBIL */}
      {isSidebarOpen ? (
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          style={{
            position: 'absolute',
            ...(isMobile
              ? {
                  bottom: 0,
                  left: 0,
                  right: 0,
                  height: '80%',
                  maxHeight: '80%',
                  transform: isMobileSheetExpanded ? 'translateY(0)' : 'translateY(105%)',
                  pointerEvents: isMobileSheetExpanded ? 'auto' : 'none',
                  transition: 'transform 0.28s cubic-bezier(0.16, 1, 0.3, 1)',
                  willChange: 'transform',
                  width: '100%',
                  maxWidth: '100vw',
                  borderRadius: '22px 22px 0 0',
                  boxShadow: '0 -10px 36px rgba(0, 0, 0, 0.28)',
                  zIndex: 1300,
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
          {/* Mobil drag handle */}
          {isMobile && (
            <div
              onClick={() => setIsMobileSheetExpanded(false)}
              style={{
                width: '100%',
                padding: '10px 0 4px',
                display: 'flex',
                justifyContent: 'center',
                cursor: 'pointer',
                background: '#faf6ed',
              }}
            >
              <div style={{ width: '48px', height: '5px', borderRadius: '3px', background: '#cbd5e1' }} />
            </div>
          )}

          {/* Header på panelen */}
          <div
            style={{
              padding: isMobile ? '10px 14px' : '11px 16px',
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
              {/* På desktop visar vi potentiell poäng i panelens header (på mobil finns den redan på dockade balken) */}
              {!isMobile && !isSolved && !isSurrendered && (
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
                    minHeight: '34px',
                    background: 'var(--accent-blue)',
                    border: 'none',
                    color: '#ffffff',
                    padding: '5px 11px',
                    borderRadius: '9px',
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

          {/* Match-framstegsbanner (enda stället på desktop!) */}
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
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                <Trophy size={14} style={{ color: '#fbbf24', flexShrink: 0 }} />
                <span style={{ fontWeight: 800, fontSize: '0.82rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {activeCustomQuiz ? `${activeCustomQuiz.name} · ` : ''}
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

          {/* Desktop: Fast sökfält + Spårjakt ovanför scrollen */}
          {!isMobile && !isSolved && !isSurrendered && (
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

              {guessFeedbacks.length > 0 && (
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
            {/* På mobil i expanderat läge: Visa alla gissningar + bekräftade egenskaper */}
            {isMobile && !isSolved && !isSurrendered && guessFeedbacks.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingBottom: '8px', borderBottom: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  {isSv ? `Dina gissningar (${guessFeedbacks.length})` : `Your guesses (${guessFeedbacks.length})`}
                </div>
                <GuessHistory lang={lang} guessFeedbacks={guessFeedbacks} onFocusPerson={focusPersonOnMap} />
              </div>
            )}

            {/* Efter avslutad rond: enhetligt resultatkort UTAN duplicerade ledtrådskort */}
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
                onNextFreePlay={() => handleNextPerson()}
                onNextMatchRound={handleNextMatchRound}
                onOpenMatchSummary={() => setIsMatchSummaryOpen(true)}
              />
            ) : (
              <>
                {/* Ledtrådar (kompakt neutral stege) */}
                <div>
                  <div
                    style={{
                      fontSize: '0.75rem',
                      fontWeight: 800,
                      color: 'var(--text-muted)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                      marginBottom: '7px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>
                      {isSv
                        ? `Ledtrådar (${revealedCluesCount}/${availableClues.length})`
                        : `Clues (${revealedCluesCount}/${availableClues.length})`}
                    </span>
                    <span style={{ fontSize: '0.72rem', fontWeight: 600, textTransform: 'none' }}>
                      {isSv ? 'Tryck för att öppna' : 'Tap to reveal'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                    {/* 1. Profil (-75 p) */}
                    <ClueCard
                      title={isSv ? 'Profil (kategori, kön, land)' : 'Profile (category, gender, country)'}
                      cost={CLUE_COSTS.profile}
                      isPurchased={purchasedClues.has('profile') || freeClues.has('profile')}
                      freeLabel={
                        freeClues.has('profile')
                          ? isSv
                            ? 'Gratis'
                            : 'Free'
                          : null
                      }
                      isExpanded={expandedClues.has('profile')}
                      isRoundEnded={false}
                      isSv={isSv}
                      borderColor="#0891b2"
                      iconBg="#ecfeff"
                      icon={<UserCheck size={15} style={{ color: '#0891b2' }} />}
                      onToggle={() => toggleClue('profile')}
                    >
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {(currentPerson.categories && currentPerson.categories.length > 0
                          ? currentPerson.categories
                          : (['other'] as const)
                        ).map((cat) => {
                          const info = QUIZ_CATEGORIES[cat] || QUIZ_CATEGORIES.other;
                          return (
                            <span
                              key={cat}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '4px 10px',
                                borderRadius: '999px',
                                background: '#ecfeff',
                                color: '#0e7490',
                                fontWeight: 700,
                                fontSize: '0.84rem',
                                border: '1px solid #a5f3fc',
                              }}
                            >
                              <span>{info.icon}</span>
                              <span>{info[lang] || info.sv}</span>
                            </span>
                          );
                        })}

                        {currentPerson.gender && (
                          <span
                            style={{
                              background: '#f5f3ff',
                              color: '#6d28d9',
                              border: '1px solid #ddd6fe',
                              padding: '4px 10px',
                              borderRadius: '999px',
                              fontSize: '0.84rem',
                              fontWeight: 700,
                            }}
                          >
                            {currentPerson.gender === 'female'
                              ? isSv
                                ? 'Kvinna ♀'
                                : 'Female ♀'
                              : currentPerson.gender === 'male'
                              ? isSv
                                ? 'Man ♂'
                                : 'Male ♂'
                              : isSv
                              ? 'Icke-binär / Annat'
                              : 'Non-binary / Other'}
                          </span>
                        )}

                        {citizenship.map((cit, i) => (
                          <span
                            key={i}
                            style={{
                              background: '#fef2f2',
                              color: '#991b1b',
                              border: '1px solid #fecaca',
                              padding: '4px 10px',
                              borderRadius: '999px',
                              fontSize: '0.84rem',
                              fontWeight: 700,
                            }}
                          >
                            🌍 {cit}
                          </span>
                        ))}
                      </div>
                    </ClueCard>

                    {/* 2. Yrke & Roll (-150 p) */}
                    {availableClues.includes('occupation') && (
                      <ClueCard
                        title={isSv ? 'Yrke & roll' : 'Occupation & role'}
                        cost={CLUE_COSTS.occupation}
                        isPurchased={purchasedClues.has('occupation')}
                        isExpanded={expandedClues.has('occupation')}
                        isRoundEnded={false}
                        isSv={isSv}
                        borderColor="#16a34a"
                        iconBg="#f0fdf4"
                        icon={<Briefcase size={15} style={{ color: '#16a34a' }} />}
                        onToggle={() => toggleClue('occupation')}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                          {occupations.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                              {occupations.map((occ, i) => (
                                <span
                                  key={i}
                                  style={{
                                    background: '#f0fdf4',
                                    color: '#166534',
                                    border: '1px solid #bbf7d0',
                                    padding: '4px 9px',
                                    borderRadius: '7px',
                                    fontSize: '0.84rem',
                                    fontWeight: 700,
                                  }}
                                >
                                  {occ}
                                </span>
                              ))}
                            </div>
                          )}
                          {desc && (
                            <div
                              style={{
                                background: '#f8fafc',
                                border: '1px solid #e2e8f0',
                                padding: '8px 10px',
                                borderRadius: '8px',
                                fontSize: '0.86rem',
                                color: '#334155',
                                fontStyle: 'italic',
                                lineHeight: 1.45,
                              }}
                            >
                              “{desc}”
                            </div>
                          )}
                        </div>
                      </ClueCard>
                    )}

                    {/* 3. Kända verk (-200 p) */}
                    {availableClues.includes('works') && (
                      <ClueCard
                        title={isSv ? 'Kända verk' : 'Notable works'}
                        cost={CLUE_COSTS.works}
                        isPurchased={purchasedClues.has('works')}
                        isExpanded={expandedClues.has('works')}
                        isRoundEnded={false}
                        isSv={isSv}
                        borderColor="#d97706"
                        iconBg="#fffbeb"
                        icon={<Award size={15} style={{ color: '#d97706' }} />}
                        onToggle={() => toggleClue('works')}
                      >
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                          {works.map((w, i) => (
                            <span
                              key={i}
                              style={{
                                background: '#fffbeb',
                                color: '#92400e',
                                border: '1px solid #fde68a',
                                padding: '4px 9px',
                                borderRadius: '7px',
                                fontSize: '0.84rem',
                                fontWeight: 700,
                              }}
                            >
                              {w}
                            </span>
                          ))}
                        </div>
                      </ClueCard>
                    )}

                    {/* 4. Biografi (Wikipedia) (-300 p) */}
                    <ClueCard
                      title={isSv ? 'Biografi (Wikipedia)' : 'Biography (Wikipedia)'}
                      cost={CLUE_COSTS.wikiSummary}
                      isPurchased={purchasedClues.has('wikiSummary')}
                      isExpanded={expandedClues.has('wikiSummary')}
                      isRoundEnded={false}
                      isSv={isSv}
                      borderColor="#2563eb"
                      iconBg="#eff6ff"
                      icon={<BookOpen size={15} style={{ color: '#2563eb' }} />}
                      onToggle={() => toggleClue('wikiSummary')}
                    >
                      <div style={{ fontSize: '0.88rem', color: '#1e293b', lineHeight: 1.55 }}>
                        {wikiLoading ? (
                          <div style={{ fontStyle: 'italic', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                            {isSv ? 'Hämtar sammanfattning från Wikipedia...' : 'Loading summary from Wikipedia...'}
                          </div>
                        ) : sanitizedWikiSummary ? (
                          <>
                            <p style={{ margin: 0, fontStyle: 'italic' }}>“{sanitizedWikiSummary}”</p>
                            {wikiUrl && (
                              <div style={{ marginTop: '6px', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                                {isSv ? 'Källa:' : 'Source:'}{' '}
                                <a
                                  href={wikiUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  style={{ color: 'var(--accent-blue)', textDecoration: 'underline', fontWeight: 600 }}
                                >
                                  Wikipedia (CC BY-SA 4.0)
                                </a>
                              </div>
                            )}
                          </>
                        ) : (
                          <div style={{ fontStyle: 'italic', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                            {isSv ? 'Kunde inte hämta sammanfattning från Wikipedia.' : 'Could not fetch summary from Wikipedia.'}
                          </div>
                        )}
                      </div>
                    </ClueCard>

                    {/* 5. Porträtt (-350 p) */}
                    {availableClues.includes('portrait') && currentPerson.image?.thumb && (
                      <ClueCard
                        title={isSv ? 'Porträtt' : 'Portrait'}
                        cost={CLUE_COSTS.portrait}
                        isPurchased={purchasedClues.has('portrait')}
                        isExpanded={expandedClues.has('portrait')}
                        isRoundEnded={false}
                        isSv={isSv}
                        borderColor="#c026d3"
                        iconBg="#fdf4ff"
                        icon={<Eye size={15} style={{ color: '#c026d3' }} />}
                        onToggle={() => toggleClue('portrait')}
                      >
                        <div style={{ textAlign: 'center' }}>
                          <img
                            src={currentPerson.image.thumb}
                            alt="Portrait"
                            style={{
                              width: '100px',
                              height: '100px',
                              borderRadius: '50%',
                              objectFit: 'cover',
                              border: '3px solid var(--accent-gold)',
                              boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                            }}
                          />
                        </div>
                      </ClueCard>
                    )}
                  </div>
                </div>

                {/* 2-stegsbekräftelse för "Ge upp" (samma på både desktop & mobil) */}
                <div style={{ marginTop: 'auto', paddingTop: '6px' }}>
                  {confirmingSurrender ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '8px 10px',
                        borderRadius: '9px',
                        background: '#fef2f2',
                        border: '1px solid #fecaca',
                      }}
                    >
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#991b1b' }}>
                        {isSv ? 'Visa svaret (0 p)?' : 'Reveal answer (0 p)?'}
                      </span>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={handleSurrender}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '7px',
                            border: 'none',
                            background: '#dc2626',
                            color: '#fff',
                            fontSize: '0.76rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {isSv ? 'Ja, visa' : 'Yes, show'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingSurrender(false)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '7px',
                            border: '1px solid var(--border-color)',
                            background: '#fff',
                            color: 'var(--text-secondary)',
                            fontSize: '0.76rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {isSv ? 'Avbryt' : 'Cancel'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingSurrender(true)}
                      style={{
                        width: '100%',
                        padding: isMobile ? '10px 12px' : '7px 12px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        background: 'none',
                        color: 'var(--text-muted)',
                        fontSize: isMobile ? '0.84rem' : '0.76rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      {isSv ? 'Ge upp och visa svaret' : 'Give up and show answer'}
                    </button>
                  )}
                </div>
              </>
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

      {/* 5. ENHETLIG SPELSETUP-MODAL (Frispel, Match 5 gåtor, länk till Eget quiz) */}
      <GameSetupModal
        isOpen={setupModalMode !== null}
        initialMode={setupModalMode ?? 'freeplay'}
        lang={lang}
        allPeople={allPeople}
        filters={currentFilters}
        isMobile={isMobile}
        onApplyFreePlay={handleApplyFreePlay}
        onStartMatch={handleStartMatch}
        onOpenCustomQuiz={() => onOpenCustomQuiz?.()}
        onClose={() => setSetupModalMode(null)}
      />

      {/* 6. MATCH SUMMARY MODAL */}
      {isMatchSummaryOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 2000,
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
          onClick={() => setIsMatchSummaryOpen(false)}
        >
          <div
            style={{
              background: '#fff',
              borderRadius: '24px',
              maxWidth: '520px',
              width: '100%',
              padding: '28px 24px',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const totalScore = matchResults.reduce((sum, r) => sum + r.score, 0);
              const maxScore = matchRounds.reduce((sum, p) => sum + getBasePoints(p.tier), 0) || 5000;
              const pct = totalScore / maxScore;
              let title = isSv ? 'Karthistoriker' : 'Map Explorer';
              let badgeColor = '#b45309';
              let badgeBg = '#fef3c7';

              if (pct >= 0.9) {
                title = isSv ? '👑 Världsklass! En levande historisk atlas!' : '👑 World-Class! Living Historical Atlas!';
                badgeColor = '#92400e';
                badgeBg = '#fef08a';
              } else if (pct >= 0.7) {
                title = isSv ? '🧭 Mästerlig Kartspejare!' : '🧭 Master Cartographer!';
                badgeColor = '#15803d';
                badgeBg = '#dcfce7';
              } else if (pct >= 0.5) {
                title = isSv ? '📜 Skicklig Forskare!' : '📜 Skilled Researcher!';
                badgeColor = '#1d4ed8';
                badgeBg = '#dbeafe';
              } else if (pct >= 0.3) {
                title = isSv ? '🗺️ Godkänd Upptäckare' : '🗺️ Approved Explorer';
                badgeColor = '#b45309';
                badgeBg = '#fef3c7';
              } else {
                title = isSv ? '🐣 Bra kämpat! Övning ger färdighet' : '🐣 Good effort! Practice makes perfect';
                badgeColor = '#475569';
                badgeBg = '#f1f5f9';
              }

              return (
                <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                  <div
                    style={{
                      width: '64px',
                      height: '64px',
                      borderRadius: '50%',
                      background: 'linear-gradient(135deg, #fef08a, #f59e0b)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#fff',
                      boxShadow: '0 8px 24px rgba(245, 158, 11, 0.4)',
                    }}
                  >
                    <Trophy size={34} />
                  </div>

                  <h2 style={{ margin: '4px 0 0', fontSize: '1.4rem', fontWeight: 900, color: 'var(--text-primary)' }}>
                    {activeCustomQuiz ? activeCustomQuiz.name : isSv ? 'Matchresultat' : 'Match Results'}
                  </h2>

                  <div style={{ fontSize: '2rem', fontWeight: 900, color: 'var(--accent-blue)', letterSpacing: '-0.02em' }}>
                    {totalScore} <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-muted)' }}>/ {maxScore} p</span>
                  </div>

                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '4px 12px',
                      borderRadius: '999px',
                      background: badgeBg,
                      color: badgeColor,
                      fontSize: '0.84rem',
                      fontWeight: 800,
                    }}
                  >
                    {title}
                  </div>
                </div>
              );
            })()}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                {isSv ? 'Rondernas personer:' : 'Round breakdown:'}
              </div>

              {matchResults.map((r, idx) => {
                const pName = loc(r.person.name, lang) || (isSv ? 'Okänd' : 'Unknown');
                const bYear = r.person.birthDate.year;
                const dYear = r.person.deathDate?.year;
                const bPlace = loc(r.person.birthPlace?.name, lang);
                const dPlace = loc(r.person.deathPlace?.name, lang);

                return (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderRadius: '12px',
                      background: r.isSolved ? '#f0fdf4' : '#fef2f2',
                      border: `1px solid ${r.isSolved ? '#bbf7d0' : '#fecaca'}`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      {r.person.image?.thumb ? (
                        <img
                          src={r.person.image.thumb}
                          alt={pName}
                          style={{ width: '36px', height: '36px', borderRadius: '50%', objectFit: 'cover' }}
                        />
                      ) : (
                        <div
                          style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: '50%',
                            background: '#e2e8f0',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.8rem',
                          }}
                        >
                          👤
                        </div>
                      )}
                      <div>
                        <div style={{ fontWeight: 800, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                          {idx + 1}. {pName}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          {bYear}–{dYear || (isSv ? 'nu' : 'now')} {bPlace && dPlace ? `· ${bPlace} → ${dPlace}` : ''}
                        </div>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontWeight: 800, fontSize: '0.9rem', color: r.isSolved ? '#15803d' : '#b91c1c' }}>
                        {r.isSolved ? `+${r.score} p` : '0 p'}
                      </div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                        {r.cluesUsed.length} {isSv ? 'ledtrådar' : 'clues'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {activeCustomQuiz && (
              <SubmitScorePanel
                quizId={activeCustomQuiz.id}
                lang={lang}
                rounds={matchResults.map((r) => ({
                  personId: r.person.id,
                  score: r.score,
                  isSolved: r.isSolved,
                }))}
                submitted={customQuizSubmission}
                onSubmitted={(res) => setCustomQuizSubmission(res)}
              />
            )}

            <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={cancelMatch}
                style={{
                  flex: 1,
                  padding: '10px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-color)',
                  background: '#fff',
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                {isSv ? 'Avsluta till frispel' : 'Back to Free Play'}
              </button>

              {activeCustomQuiz ? (
                <button
                  type="button"
                  onClick={() => startCustomQuiz(activeCustomQuiz, matchRounds)}
                  style={{
                    flex: 1.5,
                    padding: '10px',
                    borderRadius: '10px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: '0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                    boxShadow: '0 4px 14px rgba(37, 99, 235, 0.35)',
                  }}
                >
                  <RotateCcw size={15} />
                  {isSv ? 'Spela igen' : 'Play Again'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsMatchSummaryOpen(false);
                    setSetupModalMode('match');
                  }}
                  style={{
                    flex: 1.5,
                    padding: '10px',
                    borderRadius: '10px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: '0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                    boxShadow: '0 4px 14px rgba(37, 99, 235, 0.35)',
                  }}
                >
                  <RotateCcw size={15} />
                  {isSv ? 'Spela ny match' : 'Play Another Match'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
