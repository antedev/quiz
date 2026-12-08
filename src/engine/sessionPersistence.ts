/**
 * Persistent spelsession.
 *
 * Mobila webbläsare kastar ofta bakgrundsflikar (skärmen släcks, appbyte) och laddar om sidan när
 * man kommer tillbaka. Utvecklingsservern (Vite) gör dessutom en full omladdning när dess websocket
 * återansluter efter att telefonen sovit. Allt spelläge som bara ligger i React-minnet går då förlorat.
 *
 * Här sparas en kompakt ögonblicksbild (endast ID:n, inga hela Person-objekt) i localStorage vid
 * varje förändring, och den läses in synkront vid montering.
 */

import { normalizeTierList } from './filters.ts';
import { readStorageJson, removeStorageKey, writeStorageJson } from './safeStorage.ts';

export const SESSION_KEY = 'livslinjen_session_v1';
const APP_STATE_KEY = 'livslinjen_app_state_v1';
/** Sessioner äldre än så här återställs inte (undviker att väcka en uråldrig runda). */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface PersistedMatchResult {
  personId: string;
  score: number;
  isSolved: boolean;
  cluesUsed: string[];
  wrongGuessesCount: number;
}

export interface PersistedGeoSession {
  version: 3;
  savedAt: number;
  // Filter (normaliserat v2-format)
  selectedTiers: string[];
  selectedCenturies: string[];
  lifeStatuses: string[];
  selectedCountries: string[];
  countryMatchMode: string;
  requireBothCoords: boolean;
  showGhostPins: boolean;
  // Aktuell rond
  currentPersonId: string;
  purchasedClues: string[];
  expandedClues: string[];
  isSolved: boolean;
  isSurrendered: boolean;
  earnedRoundScore: number | null;
  deductionsAtEnd: { cluesCost: number; wrongCost: number } | null;
  wrongGuessIds: string[];
  // Match (5 ronder, eller 1–15 ronder för egna quiz)
  isMatchActive: boolean;
  matchRoundIds: string[];
  currentRoundIndex: number;
  matchResults: PersistedMatchResult[];
  isMatchSummaryOpen: boolean;
  // Eget quiz (delad länk /q/<id>) – om satt är den pågående matchen ett eget quiz
  customQuizId?: string | null;
  customQuizName?: string | null;
  /** Inskickat topplisteresultat för aktuell genomspelning (förhindrar dubbla inskick efter omladdning). */
  customQuizSubmission?: {
    entry: { id: string; playerName: string; totalScore: number; solvedCount: number; createdAt: string };
    rank: number;
    totalEntries: number;
  } | null;
}

interface LegacyPersistedGeoSessionV2 extends Omit<PersistedGeoSession, 'version'> {
  version: 2;
}

interface LegacyPersistedGeoSessionV1 {
  version: 1;
  savedAt: number;
  selectedTier?: string;
  selectedTiers?: string[];
  selectedCentury?: string;
  selectedCenturies?: string[];
  lifeStatus?: string;
  lifeStatuses?: string[];
  onlySwedish?: boolean;
  selectedCountries?: string[];
  countryMatchMode?: string;
  requireBothCoords?: boolean;
  showGhostPins?: boolean;
  currentPersonId: string;
  purchasedClues?: string[];
  expandedClues?: string[];
  isSolved?: boolean;
  isSurrendered?: boolean;
  earnedRoundScore?: number | null;
  deductionsAtEnd?: { cluesCost: number; wrongCost: number } | null;
  wrongGuessIds?: string[];
  isMatchActive?: boolean;
  matchRoundIds?: string[];
  currentRoundIndex?: number;
  matchResults?: PersistedMatchResult[];
  isMatchSummaryOpen?: boolean;
  customQuizId?: string | null;
  customQuizName?: string | null;
  customQuizSubmission?: PersistedGeoSession['customQuizSubmission'];
}

export interface PersistedAppState {
  lang: 'sv' | 'en';
  viewMode: 'geoguesser' | 'timeline' | 'cards';
}

function migrateLegacySelectedTiers(rawTiers?: string[], legacySingle?: string): string[] {
  const normalized = normalizeTierList(rawTiers, legacySingle);
  if (normalized.includes('standard') && !normalized.includes('easy')) {
    return normalizeTierList(['easy', ...normalized]);
  }
  return normalized;
}

function normalizeLoadedSession(
  raw: PersistedGeoSession | LegacyPersistedGeoSessionV2 | LegacyPersistedGeoSessionV1
): PersistedGeoSession | null {
  if (!raw || typeof raw !== 'object' || typeof raw.currentPersonId !== 'string') return null;
  if (raw.version !== 1 && raw.version !== 2 && raw.version !== 3) return null;
  if (typeof raw.savedAt !== 'number' || Date.now() - raw.savedAt > MAX_AGE_MS) return null;

  if (raw.version === 3) {
    return {
      ...raw,
      selectedTiers: normalizeTierList(raw.selectedTiers),
      selectedCenturies: Array.isArray(raw.selectedCenturies) ? raw.selectedCenturies : [],
      lifeStatuses: Array.isArray(raw.lifeStatuses) && raw.lifeStatuses.length > 0 ? raw.lifeStatuses : ['historical'],
      selectedCountries: Array.isArray(raw.selectedCountries) ? raw.selectedCountries : [],
      countryMatchMode: raw.countryMatchMode ?? 'any',
      requireBothCoords: raw.requireBothCoords ?? true,
      showGhostPins: raw.showGhostPins ?? true,
      purchasedClues: Array.isArray(raw.purchasedClues) ? raw.purchasedClues : [],
      expandedClues: Array.isArray(raw.expandedClues) ? raw.expandedClues : [],
      wrongGuessIds: Array.isArray(raw.wrongGuessIds) ? raw.wrongGuessIds : [],
      matchRoundIds: Array.isArray(raw.matchRoundIds) ? raw.matchRoundIds : [],
      matchResults: Array.isArray(raw.matchResults) ? raw.matchResults : [],
    };
  }

  if (raw.version === 2) {
    return {
      ...raw,
      version: 3,
      selectedTiers: migrateLegacySelectedTiers(raw.selectedTiers),
      selectedCenturies: Array.isArray(raw.selectedCenturies) ? raw.selectedCenturies : [],
      lifeStatuses: Array.isArray(raw.lifeStatuses) && raw.lifeStatuses.length > 0 ? raw.lifeStatuses : ['historical'],
      selectedCountries: Array.isArray(raw.selectedCountries) ? raw.selectedCountries : [],
      countryMatchMode: raw.countryMatchMode ?? 'any',
      requireBothCoords: raw.requireBothCoords ?? true,
      showGhostPins: raw.showGhostPins ?? true,
      purchasedClues: Array.isArray(raw.purchasedClues) ? raw.purchasedClues : [],
      expandedClues: Array.isArray(raw.expandedClues) ? raw.expandedClues : [],
      wrongGuessIds: Array.isArray(raw.wrongGuessIds) ? raw.wrongGuessIds : [],
      matchRoundIds: Array.isArray(raw.matchRoundIds) ? raw.matchRoundIds : [],
      matchResults: Array.isArray(raw.matchResults) ? raw.matchResults : [],
    };
  }

  // Migrera äldre v1-format (enkelfält -> arrayfält) en gång vid inläsning
  const legacy = raw as LegacyPersistedGeoSessionV1;
  const selectedTiers = migrateLegacySelectedTiers(legacy.selectedTiers, legacy.selectedTier);
  const selectedCenturies = Array.isArray(legacy.selectedCenturies)
    ? legacy.selectedCenturies
    : legacy.selectedCentury && legacy.selectedCentury !== 'all'
    ? legacy.selectedCentury.split(',').filter(Boolean)
    : [];
  const lifeStatuses =
    Array.isArray(legacy.lifeStatuses) && legacy.lifeStatuses.length > 0
      ? legacy.lifeStatuses
      : legacy.lifeStatus === 'all'
      ? ['historical', 'living']
      : legacy.lifeStatus === 'living'
      ? ['living']
      : ['historical'];
  const selectedCountries = Array.isArray(legacy.selectedCountries)
    ? legacy.selectedCountries
    : legacy.onlySwedish
    ? ['Q34']
    : [];

  return {
    version: 3,
    savedAt: legacy.savedAt,
    selectedTiers,
    selectedCenturies,
    lifeStatuses,
    selectedCountries,
    countryMatchMode: legacy.countryMatchMode ?? 'any',
    requireBothCoords: legacy.requireBothCoords ?? true,
    showGhostPins: legacy.showGhostPins ?? true,
    currentPersonId: legacy.currentPersonId,
    purchasedClues: Array.isArray(legacy.purchasedClues) ? legacy.purchasedClues : [],
    expandedClues: Array.isArray(legacy.expandedClues) ? legacy.expandedClues : [],
    isSolved: Boolean(legacy.isSolved),
    isSurrendered: Boolean(legacy.isSurrendered),
    earnedRoundScore: legacy.earnedRoundScore ?? null,
    deductionsAtEnd: legacy.deductionsAtEnd ?? null,
    wrongGuessIds: Array.isArray(legacy.wrongGuessIds) ? legacy.wrongGuessIds : [],
    isMatchActive: Boolean(legacy.isMatchActive),
    matchRoundIds: Array.isArray(legacy.matchRoundIds) ? legacy.matchRoundIds : [],
    currentRoundIndex: typeof legacy.currentRoundIndex === 'number' ? legacy.currentRoundIndex : 0,
    matchResults: Array.isArray(legacy.matchResults) ? legacy.matchResults : [],
    isMatchSummaryOpen: Boolean(legacy.isMatchSummaryOpen),
    customQuizId: legacy.customQuizId ?? null,
    customQuizName: legacy.customQuizName ?? null,
    customQuizSubmission: legacy.customQuizSubmission ?? null,
  };
}

export function loadGeoSession(): PersistedGeoSession | null {
  const s = readStorageJson<PersistedGeoSession | LegacyPersistedGeoSessionV2 | LegacyPersistedGeoSessionV1 | null>(
    SESSION_KEY,
    null
  );
  return s ? normalizeLoadedSession(s) : null;
}

export function saveGeoSession(session: Omit<PersistedGeoSession, 'version' | 'savedAt'>): void {
  writeStorageJson(SESSION_KEY, { ...session, version: 3, savedAt: Date.now() });
}

export function clearGeoSession(): void {
  removeStorageKey(SESSION_KEY);
}

export function loadAppState(): Partial<PersistedAppState> {
  const s = readStorageJson<Partial<PersistedAppState>>(APP_STATE_KEY, {});
  const out: Partial<PersistedAppState> = {};
  if (s.lang === 'sv' || s.lang === 'en') out.lang = s.lang;
  if (s.viewMode === 'geoguesser' || s.viewMode === 'timeline' || s.viewMode === 'cards') out.viewMode = s.viewMode;
  return out;
}

export function saveAppState(state: PersistedAppState): void {
  writeStorageJson(APP_STATE_KEY, state);
}
