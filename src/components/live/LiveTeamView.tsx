import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Dices,
  Globe,
  KeyRound,
  Pause,
  Search,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { loc, type Lang, type Person } from '../../types/person.ts';
import {
  getFreeClues,
  type ClueType,
} from '../../../shared/scoring.ts';
import {
  computeLiveBaseRoundScore,
  computeLiveRoundDeductions,
  FIRST_SOLVE_BONUS,
  getLiveBasePoints,
  LIVE_CLUE_COSTS,
  LIVE_WRONG_GUESS_PENALTY,
  normalizeRoomCode,
  MAX_TEAM_NAME_LENGTH,
  TEAM_COLORS,
  type LiveRoomPublicInfo,
} from '../../../shared/liveRoom.ts';
import { generateRandomPlayerName } from '../../../shared/randomName.ts';
import { getSafePlaceName } from '../../engine/clues.ts';
import { createPersonSearchIndex, searchPeopleForgiving } from '../../engine/fuzzySearch.ts';
import { compareGuess, haversineKm } from '../../engine/guessFeedback.ts';
import { getPersonWikipediaSummary, type WikiSummaryData } from '../../engine/wikipedia.ts';
import {
  claimLiveTeam,
  clearTeamSession,
  fetchLiveRoomInfo,
  formatLiveActionError,
  joinLiveRoom,
  loadTeamSession,
  saveTeamSession,
  sendTeamClue,
  sendTeamGuess,
  sendTeamSurrender,
  type StoredTeamSession,
} from '../../engine/liveClient.ts';
import { useIsMobile } from '../../hooks/useMediaQuery.ts';
import { useMusicDocumentTitle } from '../../hooks/useDocumentTitle.ts';
import { useOverlayBackClose } from '../../hooks/useOverlayBackClose.ts';
import { useLiveCountdown, useLiveRoom } from '../../hooks/useLiveRoom.ts';
import { JourneyMap, type JourneyMapHandle } from '../geoguesser/JourneyMap.tsx';
import { ClueLadder } from '../geoguesser/ClueLadder.tsx';
import {
  GuessHistory,
  GuessInput,
  LatestGuessChip,
  MobileGuessOverlay,
} from '../geoguesser/GuessPanel.tsx';
import { ResultCard } from '../geoguesser/ResultCard.tsx';
import { TestQuestionBanner } from './TestQuestionBanner.tsx';
import { CountdownEdgePulse } from './CountdownEdgePulse.tsx';
import { MusicTeamPanel } from './MusicTeamPanel.tsx';
import { IntroTeamPanel } from './IntroTeamPanel.tsx';
import { ConfidenceTeamPanel } from './ConfidenceTeamPanel.tsx';
import { PortraitTeamPanel } from './PortraitTeamPanel.tsx';
import { MatchTeamPanel } from './MatchTeamPanel.tsx';
import { TrueFalseTeamPanel } from './TrueFalseTeamPanel.tsx';

interface LiveTeamViewProps {
  code: string;
  allPeople: Person[];
  peopleById: Map<string, Person>;
  lang: Lang;
  onToggleLang: () => void;
  onNavigate: (path: string) => void;
}

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export const LiveTeamView: React.FC<LiveTeamViewProps> = ({
  code,
  allPeople,
  peopleById,
  lang,
  onToggleLang,
  onNavigate,
}) => {
  const isSv = lang === 'sv';
  const isMobile = useIsMobile();
  const mapHandleRef = useRef<JourneyMapHandle | null>(null);

  const [session, setSession] = useState<StoredTeamSession | null>(() => loadTeamSession(code));
  const [publicInfo, setPublicInfo] = useState<LiveRoomPublicInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(!session);
  const [infoError, setInfoError] = useState<string | null>(null);

  // Join / Claim state
  const [joinTab, setJoinTab] = useState<'new' | 'claim'>('new');
  const [teamName, setTeamName] = useState('');
  const [placeholderTeamName, setPlaceholderTeamName] = useState(() => generateRandomPlayerName());
  const [selectedColor, setSelectedColor] = useState<string>(TEAM_COLORS[0]!);
  const [claimTeamId, setClaimTeamId] = useState('');
  const [claimPin, setClaimPin] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Live SSE session
  const { snapshot, setSnapshot, status, error, clockOffsetMs } = useLiveRoom(
    code,
    'team',
    session?.teamToken
  );
  const {
    remainingSeconds,
    isPaused,
    isReadyCountdown,
    readyCountdownSeconds,
  } = useLiveCountdown(snapshot, clockOffsetMs);
  useMusicDocumentTitle(snapshot?.mode === 'music' || publicInfo?.mode === 'music');

  // Om tokenet avvisas (t.ex. sparkat lag eller övertaget av annan enhet) -> rensa och visa Join/Claim
  useEffect(() => {
    if (error === 'unauthorized') {
      clearTeamSession(code);
      setSession(null);
      setInfoLoading(true);
      fetchLiveRoomInfo(code)
        .then((info) => {
          setPublicInfo(info);
          setInfoError(null);
        })
        .catch(() => setInfoError(isSv ? 'Rummet hittades inte.' : 'Room not found.'))
        .finally(() => setInfoLoading(false));
    }
  }, [error, code, isSv]);

  useEffect(() => {
    if (session) return;
    setInfoLoading(true);
    fetchLiveRoomInfo(code)
      .then((info) => {
        setPublicInfo(info);
        setInfoError(null);
        const used = new Set(info.teams.map((t) => t.color));
        const free = TEAM_COLORS.find((c) => !used.has(c));
        if (free) setSelectedColor(free);
        if (info.teams.length > 0 && !claimTeamId) {
          setClaimTeamId(info.teams[0]!.id);
        }
      })
      .catch(() => setInfoError(isSv ? 'Rummet hittades inte.' : 'Room not found.'))
      .finally(() => setInfoLoading(false));
  }, [code, session, isSv, claimTeamId]);

  // Gameplay UI state (per runda)
  const [expandedClues, setExpandedClues] = useState<Set<ClueType>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isGuessOverlayOpen, setIsGuessOverlayOpen] = useState(false);
  const [isClueSheetOpen, setIsClueSheetOpen] = useState(false);
  const [showGhostPins, setShowGhostPins] = useState(true);
  const [confirmingSurrender, setConfirmingSurrender] = useState(false);
  const [wikiData, setWikiData] = useState<WikiSummaryData | null>(null);
  const [wikiLoading, setWikiLoading] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [isResultSheetExpanded, setIsResultSheetExpanded] = useState(true);
  const [pendingClue, setPendingClue] = useState<ClueType | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const guardBypassRef = useRef(false);

  useEffect(() => {
    if (!actionToast) return;
    const t = setTimeout(() => setActionToast(null), 3500);
    return () => clearTimeout(t);
  }, [actionToast]);

  useOverlayBackClose(isClueSheetOpen, () => setIsClueSheetOpen(false), isMobile);

  const isGuardedGame = Boolean(
    session && snapshot && snapshot.phase !== 'lobby' && snapshot.phase !== 'finished'
  );

  useEffect(() => {
    if (!isGuardedGame || typeof window === 'undefined') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isGuardedGame]);

  useEffect(() => {
    if (!isGuardedGame || typeof window === 'undefined') return;
    const normCode = normalizeRoomCode(code);
    const currentState =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    if (currentState.liveGuard !== normCode) {
      window.history.pushState({ ...currentState, liveGuard: normCode }, '', window.location.href);
    }

    const onPopState = (ev: PopStateEvent) => {
      if (guardBypassRef.current) return;
      const st =
        ev.state && typeof ev.state === 'object' ? (ev.state as Record<string, unknown>) : {};
      if (st.__overlaySentinel || st.liveGuard === normCode) return;
      setShowLeaveConfirm(true);
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isGuardedGame, code]);

  const searchIndex = useMemo(() => createPersonSearchIndex(allPeople), [allPeople]);

  const currentPerson = snapshot?.currentPersonId ? peopleById.get(snapshot.currentPersonId) ?? null : null;

  // Nollställ lokal runda-UI vid ny fråga
  useEffect(() => {
    if (!currentPerson) return;
    setExpandedClues(new Set(getFreeClues(currentPerson)));
    setSearchQuery('');
    setShowSuggestions(false);
    setIsGuessOverlayOpen(false);
    setIsClueSheetOpen(false);
    setConfirmingSurrender(false);
    setWikiData(null);
    setWikiLoading(false);
    setIsResultSheetExpanded(true);
    setActionToast(null);
    setPendingClue(null);
    setActionBusy(false);
  }, [snapshot?.roundIndex, currentPerson?.id]);

  // Ladda Wikipedia-sammanfattning vid behov
  const selfTeam = snapshot?.selfTeam;
  const purchasedCluesSet = useMemo(
    () => new Set<ClueType>(selfTeam?.currentRound.purchasedClues ?? []),
    [selfTeam?.currentRound.purchasedClues]
  );
  const freeCluesSet = useMemo(
    () => new Set<ClueType>(currentPerson ? getFreeClues(currentPerson) : []),
    [currentPerson]
  );

  const shouldLoadWiki = Boolean(
    currentPerson &&
      (purchasedCluesSet.has('wikiSummary') ||
        snapshot?.phase === 'reveal' ||
        (selfTeam && selfTeam.currentRound.status !== 'thinking'))
  );

  useEffect(() => {
    if (!currentPerson || !shouldLoadWiki) return;
    let cancelled = false;
    setWikiLoading(true);
    getPersonWikipediaSummary(currentPerson, lang)
      .then((res) => {
        if (!cancelled) setWikiData(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setWikiLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentPerson, shouldLoadWiki, lang]);

  const wrongGuesses = useMemo(() => {
    if (!selfTeam) return [];
    return selfTeam.currentRound.wrongGuessIds
      .map((id) => peopleById.get(id))
      .filter((p): p is Person => Boolean(p));
  }, [selfTeam, peopleById]);

  const suggestions = useMemo(() => {
    if (searchQuery.trim().length < 2) return [];
    return searchPeopleForgiving(searchQuery, searchIndex, 10);
  }, [searchQuery, searchIndex]);

  const guessFeedbacks = useMemo(() => {
    if (!currentPerson) return [];
    return [...wrongGuesses]
      .reverse()
      .map((g) => compareGuess(g, currentPerson, lang));
  }, [wrongGuesses, currentPerson, lang]);

  const handleJoinNew = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinBusy(true);
    setJoinError(null);
    try {
      const res = await joinLiveRoom(code, teamName.trim() || placeholderTeamName, selectedColor);
      const nextSession: StoredTeamSession = {
        teamId: res.teamId,
        teamToken: res.teamToken,
        pin: res.pin,
        teamName: res.snapshot.selfTeam?.name ?? (teamName.trim() || placeholderTeamName),
        savedAt: Date.now(),
      };
      saveTeamSession(code, nextSession, res.snapshot.name);
      setSession(nextSession);
      setSnapshot(res.snapshot);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : isSv ? 'Kunde inte gå med.' : 'Could not join.');
    } finally {
      setJoinBusy(false);
    }
  };

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimTeamId) return;
    setJoinBusy(true);
    setJoinError(null);
    try {
      const res = await claimLiveTeam(code, claimTeamId, claimPin.trim());
      const nextSession: StoredTeamSession = {
        teamId: res.teamId,
        teamToken: res.teamToken,
        pin: res.pin,
        teamName: res.snapshot.selfTeam?.name ?? '',
        savedAt: Date.now(),
      };
      saveTeamSession(code, nextSession, res.snapshot.name);
      setSession(nextSession);
      setSnapshot(res.snapshot);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : isSv ? 'Fel PIN eller lag.' : 'Wrong PIN or team.');
    } finally {
      setJoinBusy(false);
    }
  };

  const handleToggleClue = async (clue: ClueType) => {
    if (!session || !currentPerson) return;
    const isFree = freeCluesSet.has(clue);
    const alreadyOwned = purchasedCluesSet.has(clue) || isFree;

    if (alreadyOwned) {
      setExpandedClues((prev) => {
        const next = new Set(prev);
        if (next.has(clue)) next.delete(clue);
        else next.add(clue);
        return next;
      });
      return;
    }

    if (pendingClue || actionBusy) return;
    setPendingClue(clue);
    setActionToast(null);
    try {
      const nextSnap = await sendTeamClue(code, session.teamToken, clue);
      setSnapshot(nextSnap);
      setExpandedClues((prev) => new Set(prev).add(clue));
    } catch (err) {
      setActionToast(formatLiveActionError(err, isSv));
    } finally {
      setPendingClue(null);
    }
  };

  const handleSelectGuess = async (person: Person) => {
    if (!session || actionBusy) return;
    setActionBusy(true);
    setActionToast(null);
    try {
      const nextSnap = await sendTeamGuess(code, session.teamToken, person.id);
      setSnapshot(nextSnap);
      setSearchQuery('');
      setShowSuggestions(false);
      setIsGuessOverlayOpen(false);
    } catch (err) {
      setActionToast(formatLiveActionError(err, isSv));
    } finally {
      setActionBusy(false);
    }
  };

  const handleSurrender = async () => {
    if (!session || actionBusy) return;
    setActionBusy(true);
    setActionToast(null);
    try {
      const nextSnap = await sendTeamSurrender(code, session.teamToken);
      setSnapshot(nextSnap);
      setConfirmingSurrender(false);
    } catch (err) {
      setActionToast(formatLiveActionError(err, isSv));
    } finally {
      setActionBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // JOIN / CLAIM SCREEN
  // ---------------------------------------------------------------------------
  if (!session) {
    if (infoLoading) {
      return (
        <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)' }}>
          <div style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>{isSv ? 'Laddar rum...' : 'Loading room...'}</div>
        </div>
      );
    }

    if (infoError || !publicInfo) {
      return (
        <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)', padding: '20px' }}>
          <div style={{ maxWidth: '400px', background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '18px', padding: '24px', textAlign: 'center', boxShadow: 'var(--shadow-md)' }}>
            <h1 style={{ margin: '0 0 8px', fontSize: '1.4rem', fontWeight: 800 }}>
              {isSv ? 'Rummet hittades inte' : 'Room not found'}
            </h1>
            <p style={{ margin: '0 0 16px', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              {infoError ?? (isSv ? `Koden ${code} finns inte.` : `Code ${code} does not exist.`)}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/live')}
              style={{ padding: '10px 18px', borderRadius: '10px', border: 'none', background: 'var(--accent-blue)', color: '#fff', fontWeight: 800 }}
            >
              {isSv ? 'Tillbaka till /live' : 'Back to /live'}
            </button>
          </div>
        </div>
      );
    }

    const usedColors = new Set(publicInfo.teams.map((t) => t.color));

    return (
      <div style={{ minHeight: '100dvh', background: 'var(--bg-primary)', padding: '18px 16px 40px', overflowY: 'auto' }}>
        <div style={{ maxWidth: '460px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontFamily: 'monospace', fontWeight: 900, fontSize: '0.95rem', letterSpacing: '0.14em', padding: '4px 10px', borderRadius: '8px', background: '#0f172a', color: '#fbbf24' }}>
              {publicInfo.code}
            </span>
            <button
              type="button"
              onClick={onToggleLang}
              style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: '#fff', fontWeight: 700, fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
            >
              <Globe size={13} />
              {lang.toUpperCase()}
            </button>
          </div>

          <div style={{ background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '20px', padding: '20px', boxShadow: 'var(--shadow-md)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <h1 className="serif-font" style={{ margin: 0, fontSize: '1.35rem', fontWeight: 900 }}>{publicInfo.name}</h1>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '3px' }}>
                {publicInfo.mode === 'music'
                  ? `🎵 ${publicInfo.totalRounds} ${isSv ? 'låtar · Intro + Refräng' : 'tracks · Intro + Chorus'}`
                  : publicInfo.mode === 'mixed'
                    ? `📚 ${publicInfo.totalRounds} ${isSv ? 'frågor' : 'questions'}`
                    : `${publicInfo.totalRounds} ${isSv ? 'frågor' : 'rounds'} · ${publicInfo.roundDurationSeconds}s / ${isSv ? 'fråga' : 'round'}`}
                {(publicInfo.totalTestQuestions ?? 0) > 0
                  ? ` + ${publicInfo.totalTestQuestions} test`
                  : ''}
              </div>
            </div>

            {publicInfo.phase !== 'lobby' && publicInfo.phase !== 'finished' && (
              <div style={{ padding: '9px 12px', borderRadius: '10px', background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', fontSize: '0.82rem', fontWeight: 700 }}>
                {isSv
                  ? 'Spelet har redan börjat — du kan fortfarande hoppa in som nytt lag eller ta över ett befintligt!'
                  : 'Game in progress — you can still join late or claim an existing team!'}
              </div>
            )}

            {publicInfo.teams.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', background: 'var(--bg-subtle)', padding: '4px', borderRadius: '10px' }}>
                <button
                  type="button"
                  onClick={() => { setJoinTab('new'); setJoinError(null); }}
                  style={{
                    padding: '8px',
                    borderRadius: '8px',
                    border: 'none',
                    background: joinTab === 'new' ? '#fff' : 'transparent',
                    fontWeight: 800,
                    fontSize: '0.84rem',
                  }}
                >
                  {isSv ? 'Nytt lag' : 'New Team'}
                </button>
                <button
                  type="button"
                  onClick={() => { setJoinTab('claim'); setJoinError(null); }}
                  style={{
                    padding: '8px',
                    borderRadius: '8px',
                    border: 'none',
                    background: joinTab === 'claim' ? '#fff' : 'transparent',
                    fontWeight: 800,
                    fontSize: '0.84rem',
                  }}
                >
                  {isSv ? 'Ta över lag' : 'Claim Team'}
                </button>
              </div>
            )}

            {joinTab === 'new' ? (
              <form onSubmit={handleJoinNew} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {isSv ? 'Lagnamn' : 'Team Name'}
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type="text"
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      placeholder={placeholderTeamName}
                      maxLength={MAX_TEAM_NAME_LENGTH}
                      style={{
                        width: '100%',
                        minHeight: '44px',
                        padding: '10px 42px 10px 12px',
                        borderRadius: '10px',
                        border: '1.5px solid var(--border-color)',
                        fontSize: '1rem',
                        fontWeight: 700,
                        outline: 'none',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => { setTeamName(''); setPlaceholderTeamName(generateRandomPlayerName()); }}
                      style={{ position: 'absolute', right: '4px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--accent-gold-dark)', padding: '8px' }}
                    >
                      <Dices size={18} />
                    </button>
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {isSv ? 'Lagfärg' : 'Team Color'}
                  </label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {TEAM_COLORS.map((c) => {
                      const active = selectedColor === c;
                      const taken = usedColors.has(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setSelectedColor(c)}
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '999px',
                            background: c,
                            border: active ? '3px solid #0f172a' : '2px solid #fff',
                            boxShadow: active ? '0 0 0 2px #fbbf24' : '0 1px 4px rgba(0,0,0,0.2)',
                            opacity: taken && !active ? 0.35 : 1,
                          }}
                          aria-label={c}
                        />
                      );
                    })}
                  </div>
                </div>

                {joinError && (
                  <div style={{ padding: '8px 12px', borderRadius: '9px', background: '#fef2f2', color: '#991b1b', fontSize: '0.82rem', fontWeight: 700 }}>
                    {joinError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={joinBusy}
                  style={{
                    minHeight: '48px',
                    borderRadius: '12px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: '1rem',
                  }}
                >
                  {joinBusy ? (isSv ? 'Ansluter...' : 'Joining...') : isSv ? 'Gå med i spelet' : 'Join Game'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleClaim} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {isSv ? 'Välj lag' : 'Select Team'}
                  </label>
                  <select
                    value={claimTeamId}
                    onChange={(e) => setClaimTeamId(e.target.value)}
                    style={{ width: '100%', minHeight: '44px', padding: '10px', borderRadius: '10px', border: '1.5px solid var(--border-color)', fontSize: '0.95rem', fontWeight: 700 }}
                  >
                    {publicInfo.teams.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {isSv ? '4-siffrig lag-PIN (fråga quizmastern om ni glömt)' : '4-digit Team PIN (ask host if forgotten)'}
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={4}
                    value={claimPin}
                    onChange={(e) => setClaimPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="0000"
                    style={{
                      width: '100%',
                      minHeight: '44px',
                      padding: '10px',
                      borderRadius: '10px',
                      border: '1.5px solid var(--border-color)',
                      fontSize: '1.3rem',
                      fontFamily: 'monospace',
                      fontWeight: 900,
                      letterSpacing: '0.25em',
                      textAlign: 'center',
                    }}
                  />
                </div>

                {joinError && (
                  <div style={{ padding: '8px 12px', borderRadius: '9px', background: '#fef2f2', color: '#991b1b', fontSize: '0.82rem', fontWeight: 700 }}>
                    {joinError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={joinBusy || claimPin.length !== 4}
                  style={{
                    minHeight: '48px',
                    borderRadius: '12px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #c59b27, #9a7618)',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: '1rem',
                  }}
                >
                  {joinBusy ? (isSv ? 'Verifierar...' : 'Verifying...') : isSv ? 'Ta över laget' : 'Claim Team'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!snapshot || !selfTeam) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)' }}>
        <div style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>
          {status === 'reconnecting' ? (isSv ? 'Återansluter...' : 'Reconnecting...') : isSv ? 'Ansluter...' : 'Connecting...'}
        </div>
      </div>
    );
  }

  const leaveConfirmModal = showLeaveConfirm && (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isSv ? 'Lämna spelet?' : 'Leave game?'}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2500,
        background: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '380px',
          background: '#fff',
          borderRadius: '18px',
          padding: '22px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)',
          textAlign: 'center',
        }}
      >
        <h2 style={{ margin: '0 0 8px', fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>
          {isSv ? 'Vill du lämna spelet?' : 'Leave the game?'}
        </h2>
        <p style={{ margin: '0 0 18px', fontSize: '0.88rem', color: '#475569', lineHeight: 1.45 }}>
          {isSv
            ? 'Ert lag finns kvar i rummet och ni kan ansluta igen när som helst.'
            : 'Your team stays in the room and you can rejoin anytime.'}
        </p>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            onClick={() => {
              setShowLeaveConfirm(false);
              if (typeof window !== 'undefined') {
                const normCode = normalizeRoomCode(code);
                const cur =
                  window.history.state && typeof window.history.state === 'object'
                    ? (window.history.state as Record<string, unknown>)
                    : {};
                window.history.pushState(
                  { ...cur, liveGuard: normCode },
                  '',
                  `/live/${encodeURIComponent(normCode)}`
                );
              }
            }}
            style={{
              flex: 1,
              minHeight: '44px',
              borderRadius: '10px',
              border: 'none',
              background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
              color: '#fff',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {isSv ? 'Stanna kvar' : 'Stay'}
          </button>
          <button
            type="button"
            onClick={() => {
              guardBypassRef.current = true;
              setShowLeaveConfirm(false);
              onNavigate('/live');
            }}
            style={{
              flex: 1,
              minHeight: '44px',
              borderRadius: '10px',
              border: '1px solid var(--border-color)',
              background: '#fff',
              color: '#dc2626',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {isSv ? 'Lämna' : 'Leave'}
          </button>
        </div>
      </div>
    </div>
  );

  const actionToastBanner = actionToast && (
    <div
      role="status"
      style={{
        position: 'fixed',
        top: '56px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 2400,
        maxWidth: 'calc(100vw - 24px)',
        padding: '9px 14px',
        borderRadius: '10px',
        background: '#991b1b',
        color: '#fff',
        fontWeight: 800,
        fontSize: '0.84rem',
        boxShadow: '0 10px 24px rgba(0, 0, 0, 0.28)',
      }}
    >
      ⚠️ {actionToast}
    </div>
  );

  if (
    (snapshot.mode === 'music' || snapshot.currentItemKind === 'music') &&
    snapshot.phase !== 'leaderboard' &&
    snapshot.phase !== 'finished' &&
    session
  ) {
    return (
      <>
        <CountdownEdgePulse snapshot={snapshot} clockOffsetMs={clockOffsetMs} />
        {leaveConfirmModal}
        <MusicTeamPanel
          snapshot={snapshot}
          teamToken={session.teamToken}
          isSv={isSv}
          clockOffsetMs={clockOffsetMs}
          onSnapshotUpdate={setSnapshot}
          onToggleLang={onToggleLang}
          lang={lang}
        />
      </>
    );
  }

  // Persistent team header
  const teamHeader = (
    <>
    <CountdownEdgePulse snapshot={snapshot} clockOffsetMs={clockOffsetMs} />
    <header
      style={{
        background: '#0f172a',
        color: '#fff',
        padding: '8px 12px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px',
        flexShrink: 0,
        zIndex: 1100,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
        <span style={{ width: '11px', height: '11px', borderRadius: '999px', background: selfTeam.color, flexShrink: 0 }} />
        <span style={{ fontWeight: 800, fontSize: '0.88rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selfTeam.name}
        </span>
        <button
          type="button"
          onClick={() => setShowPin((v) => !v)}
          style={{
            padding: '2px 7px',
            borderRadius: '6px',
            border: '1px solid rgba(255,255,255,0.2)',
            background: 'rgba(255,255,255,0.08)',
            color: '#cbd5e1',
            fontSize: '0.7rem',
            fontFamily: 'monospace',
            fontWeight: 800,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
          }}
        >
          <KeyRound size={11} />
          {showPin ? selfTeam.pin : 'PIN'}
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
        {snapshot.phase === 'question' && (
          <span
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontVariantNumeric: 'tabular-nums',
              minWidth: '72px',
              justifyContent: 'center',
              fontWeight: 900,
              fontSize: '0.88rem',
              padding: '3px 8px',
              borderRadius: '8px',
              background: isPaused ? '#f59e0b' : remainingSeconds <= 15 && !isReadyCountdown ? '#dc2626' : 'rgba(255,255,255,0.12)',
              color: isPaused ? '#0f172a' : '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Clock size={13} />
            {isPaused ? (isSv ? 'PAUS' : 'PAUSE') : formatTime(remainingSeconds)}
          </span>
        )}
        <span style={{ fontWeight: 900, fontSize: '0.86rem', color: '#fbbf24', fontVariantNumeric: 'tabular-nums' }}>
          #{selfTeam.rank} · {selfTeam.totalScore}p
        </span>
        <button
          type="button"
          onClick={onToggleLang}
          style={{ padding: '4px 7px', borderRadius: '7px', border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.08)', color: '#fff', fontWeight: 700, fontSize: '0.72rem' }}
        >
          {lang.toUpperCase()}
        </button>
      </div>
    </header>
    {snapshot.currentRoundIsTest &&
      snapshot.phase !== 'lobby' &&
      snapshot.phase !== 'leaderboard' &&
      snapshot.phase !== 'finished' && (
        <div style={{ padding: '6px 10px', background: '#0f172a', flexShrink: 0, zIndex: 1099 }}>
          <TestQuestionBanner variant="mobile" isSv={isSv} />
        </div>
      )}
    </>
  );

  // ---------------------------------------------------------------------------
  // UNIFIED PARTY PHASES: INTRO, INTERVALLGISSNING, VEM ÄR DET?, PARA IHOP
  // ---------------------------------------------------------------------------
  const announcementStrip = snapshot.announcement ? (
    <div
      style={{
        padding: '8px 14px',
        background: '#fef3c7',
        borderBottom: '1px solid #fcd34d',
        color: '#92400e',
        fontSize: '0.84rem',
        fontWeight: 800,
        textAlign: 'center',
      }}
    >
      📣 {snapshot.announcement.text}
    </div>
  ) : null;

  if (snapshot.phase === 'intro' && snapshot.activeIntro) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
        {teamHeader}
        {announcementStrip}
        {leaveConfirmModal}
        {actionToastBanner}
        <IntroTeamPanel intro={snapshot.activeIntro} isSv={isSv} />
      </div>
    );
  }
  if (snapshot.phase === 'confidence' && snapshot.activeConfidenceRound && session) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
        {teamHeader}
        {announcementStrip}
        {leaveConfirmModal}
        {actionToastBanner}
        <ConfidenceTeamPanel
          snapshot={snapshot}
          teamToken={session.teamToken}
          isSv={isSv}
          clockOffsetMs={clockOffsetMs}
          onSnapshotUpdate={setSnapshot}
        />
      </div>
    );
  }
  if (snapshot.phase === 'portrait' && snapshot.activePortraitRound && session) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
        {teamHeader}
        {announcementStrip}
        {leaveConfirmModal}
        {actionToastBanner}
        <PortraitTeamPanel
          snapshot={snapshot}
          teamToken={session.teamToken}
          allPeople={allPeople}
          lang={lang}
          clockOffsetMs={clockOffsetMs}
          onSnapshotUpdate={setSnapshot}
        />
      </div>
    );
  }
  if (snapshot.phase === 'match' && snapshot.activeMatchRound && session) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
        {teamHeader}
        {announcementStrip}
        {leaveConfirmModal}
        {actionToastBanner}
        <MatchTeamPanel
          snapshot={snapshot}
          teamToken={session.teamToken}
          isSv={isSv}
          clockOffsetMs={clockOffsetMs}
          onSnapshotUpdate={setSnapshot}
        />
      </div>
    );
  }
  if (snapshot.phase === 'true_false' && snapshot.activeTrueFalseRound && session) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
        {teamHeader}
        {announcementStrip}
        {leaveConfirmModal}
        {actionToastBanner}
        <TrueFalseTeamPanel
          snapshot={snapshot}
          teamToken={session.teamToken}
          isSv={isSv}
          clockOffsetMs={clockOffsetMs}
          onSnapshotUpdate={setSnapshot}
        />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // LOBBY
  // ---------------------------------------------------------------------------
  if (snapshot.phase === 'lobby') {
    const isMixed = snapshot.mode === 'mixed';
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
        {teamHeader}
        {leaveConfirmModal}
        {actionToastBanner}
        <main style={{ flex: 1, padding: '20px 16px', maxWidth: '520px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px', justifyContent: 'center' }}>
          <div style={{ background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '18px', padding: '22px', textAlign: 'center', boxShadow: 'var(--shadow-md)' }}>
            <div style={{ fontSize: '2.2rem', marginBottom: '6px' }}>{isMixed ? '✨' : '🧭'}</div>
            <h1 className="serif-font" style={{ margin: '0 0 6px', fontSize: '1.35rem' }}>{snapshot.name}</h1>
            <p style={{ margin: '0 0 14px', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              {isSv ? 'Ni är inne! Väntar på att quizmastern startar...' : 'You are in! Waiting for host to start...'}
            </p>
            <div style={{ display: 'inline-block', padding: '6px 14px', borderRadius: '10px', background: '#faf6ed', border: '1px solid var(--border-color)', fontSize: '0.82rem', fontWeight: 700 }}>
              🔑 {isSv ? 'Er lag-PIN:' : 'Your Team PIN:'}{' '}
              <span style={{ fontFamily: 'monospace', fontWeight: 900, fontSize: '0.95rem' }}>{selfTeam.pin}</span>
            </div>
          </div>

          <div
            style={{
              background: '#fff',
              border: '1px solid var(--border-color)',
              borderRadius: '16px',
              padding: '14px 16px',
              fontSize: '0.82rem',
              lineHeight: 1.48,
              color: '#334155',
              display: 'flex',
              flexDirection: 'column',
              gap: '7px',
            }}
          >
            <div style={{ fontWeight: 900, fontSize: '0.76rem', color: 'var(--accent-blue)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              📜 {isMixed ? (isSv ? 'Så funkar spelet' : 'How It Works') : (isSv ? 'Så funkar poängen' : 'How Scoring Works')}
            </div>
            {isMixed ? (
              <>
                <div>
                  📱{' '}
                  {isSv
                    ? 'Svara direkt i mobilen när en fråga startar — ni kan vanligtvis ändra svar tills quizmastern låser.'
                    : 'Submit your answers directly on your phone — you can usually switch until answers lock.'}
                </div>
                <div>
                  📺{' '}
                  {isSv
                    ? 'Titta på storskärmen för regler inför varje rond, ledtrådar och avslöjanden!'
                    : 'Watch the big screen for rules before each round, clues, and reveals!'}
                </div>
                <div>
                  🏆{' '}
                  {isSv
                    ? 'Alla ronder samlas i en gemensam poängtabell.'
                    : 'All rounds combine into one shared leaderboard.'}
                </div>
              </>
            ) : (
              <>
                <div>
                  🗺️{' '}
                  {isSv ? (
                    <>Kartan visar <strong>födelseort & år → dödsort & år</strong>. Nu levande får Profil gratis.</>
                  ) : (
                    <>The map shows <strong>birthplace & year → deathplace & year</strong>. Living figures get Profile free.</>
                  )}
                </div>
                <div>
                  🔍{' '}
                  {isSv ? (
                    <>Ledtrådar kostar <strong>−{LIVE_CLUE_COSTS.profile} till −{LIVE_CLUE_COSTS.portrait} p</strong>. Fel gissning ger <strong>−{LIVE_WRONG_GUESS_PENALTY} p</strong> men visar spår och spöknål.</>
                  ) : (
                    <>Clues cost <strong>−{LIVE_CLUE_COSTS.profile} to −{LIVE_CLUE_COSTS.portrait} pts</strong>. Wrong guess costs <strong>−{LIVE_WRONG_GUESS_PENALTY} pts</strong> and reveals trail clues.</>
                  )}
                </div>
                <div>
                  ⚡{' '}
                  {isSv ? (
                    <>Inga poäng tappas per sekund! Första laget som gissar rätt får <strong>+{FIRST_SOLVE_BONUS} p</strong> i bonus.</>
                  ) : (
                    <>No per-second drain! First team to solve gets a <strong>+{FIRST_SOLVE_BONUS} pt</strong> bonus.</>
                  )}
                </div>
              </>
            )}
          </div>

          <div style={{ background: '#fff', border: '1px solid var(--border-color)', borderRadius: '16px', padding: '14px' }}>
            <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Users size={14} />
              {isSv ? `Lag i rummet (${snapshot.teams.length})` : `Teams in room (${snapshot.teams.length})`}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {snapshot.teams.map((t) => (
                <span
                  key={t.id}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '999px',
                    border: `1.5px solid ${t.color}`,
                    background: t.id === selfTeam.id ? `${t.color}18` : '#fff',
                    fontWeight: 800,
                    fontSize: '0.8rem',
                  }}
                >
                  {t.name}
                </span>
              ))}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // ACTIVE QUESTION (THINKING)
  // ---------------------------------------------------------------------------
  if (snapshot.phase === 'question' && currentPerson && selfTeam.currentRound.status === 'thinking') {
    const basePotential = computeLiveBaseRoundScore(
      currentPerson.tier,
      purchasedCluesSet,
      wrongGuesses.length
    );
    const desc = loc(currentPerson.description, lang);
    const occupationsCount = currentPerson.occupations.filter((o) => loc(o.name, lang)).length;
    const availableClues: ClueType[] = ['profile'];
    if (occupationsCount > 0 || desc) availableClues.push('occupation');
    availableClues.push('initials');
    availableClues.push('wikiSummary');
    if (currentPerson.image?.thumb) availableClues.push('portrait');
    const revealedCluesCount = availableClues.filter(
      (c) => purchasedCluesSet.has(c) || freeCluesSet.has(c)
    ).length;
    const firstBonusAvailable = !snapshot.teams.some((t) => t.currentStatus === 'solved');
    const safeBirthPlaceLabel = getSafePlaceName(
      currentPerson.birthPlace,
      currentPerson,
      lang,
      false,
      isSv ? 'Födelseort' : 'Birthplace'
    );
    const safeDeathPlaceLabel = getSafePlaceName(
      currentPerson.deathPlace,
      currentPerson,
      lang,
      false,
      isSv ? 'Dödsort' : 'Deathplace'
    );
    const birthYear = currentPerson.birthDate.year;
    const deathYear = currentPerson.deathDate?.year;
    const isLiving = !deathYear;
    const lifespan = deathYear ? deathYear - birthYear : new Date().getFullYear() - birthYear;
    const distanceKm =
      currentPerson.birthPlace?.coord && currentPerson.deathPlace?.coord
        ? haversineKm(currentPerson.birthPlace.coord, currentPerson.deathPlace.coord)
        : null;

    const readyOverlay = isReadyCountdown && (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.92)',
          backdropFilter: 'blur(6px)',
          zIndex: 2100,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '12px',
          color: '#fff',
          padding: '24px',
          textAlign: 'center',
        }}
      >
        <div style={{ fontSize: '0.9rem', fontWeight: 900, color: '#fbbf24', letterSpacing: '0.12em', textTransform: 'uppercase' }}>
          {snapshot.currentRoundIsTest
            ? isSv ? '🧪 TESTFRÅGA (0 P)' : '🧪 TEST (0 PTS)'
            : isSv
              ? `FRÅGA ${snapshot.questionNumber || snapshot.roundIndex + 1} AV ${snapshot.totalQuestions ?? snapshot.totalRounds}`
              : `ROUND ${snapshot.questionNumber || snapshot.roundIndex + 1} OF ${snapshot.totalQuestions ?? snapshot.totalRounds}`}
        </div>
        <div
          key={readyCountdownSeconds}
          className="live-ready-number"
          style={{
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: '5rem',
            fontWeight: 900,
            lineHeight: 1,
            color: '#fff',
          }}
        >
          {readyCountdownSeconds}
        </div>
        <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#e2e8f0' }}>
          {isSv ? 'Gör er redo!' : 'Get ready!'}
        </div>
      </div>
    );

    const pauseOverlay = isPaused && (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.72)',
          backdropFilter: 'blur(4px)',
          zIndex: 2000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#fff',
          padding: '24px',
        }}
      >
        <div style={{ textAlign: 'center', background: '#1e293b', padding: '28px 36px', borderRadius: '20px', border: '2px solid #fbbf24' }}>
          <Pause size={40} style={{ color: '#fbbf24', marginBottom: '8px' }} />
          <div style={{ fontSize: '1.6rem', fontWeight: 900 }}>
            {isSv ? 'SPELET ÄR PAUSAT' : 'GAME PAUSED'}
          </div>
        </div>
      </div>
    );

    if (isMobile) {
      const bottomOffsetPx = wrongGuesses.length > 0 ? 124 : 78;
      return (
        <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
          {teamHeader}
          {leaveConfirmModal}
          {actionToastBanner}
          {readyOverlay}
          {pauseOverlay}
          <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
            <JourneyMap
              ref={mapHandleRef}
              currentPerson={currentPerson}
              lang={lang}
              isMobile={true}
              bottomOffsetPx={bottomOffsetPx}
              isSolved={false}
              isSurrendered={false}
              wrongGuesses={wrongGuesses}
              showGhostPins={showGhostPins}
              onToggleGhostPins={() => setShowGhostPins((v) => !v)}
            />

            {/* Kompakt 2-radig topp-HUD (Solo-stil) */}
            <div
              style={{
                position: 'absolute',
                top: '8px',
                left: '10px',
                right: '10px',
                zIndex: 920,
                pointerEvents: 'none',
              }}
            >
              <div
                style={{
                  pointerEvents: 'auto',
                  background: 'rgba(255, 255, 255, 0.94)',
                  backdropFilter: 'blur(14px)',
                  border: '1px solid rgba(226, 232, 240, 0.95)',
                  borderRadius: '14px',
                  padding: '6px 10px',
                  boxShadow: '0 4px 16px rgba(15, 23, 42, 0.13)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                    <span style={{ fontSize: '0.82rem', flexShrink: 0 }}>🐣</span>
                    <strong style={{ color: '#166534', fontWeight: 900, fontSize: '0.82rem', flexShrink: 0 }}>{birthYear}</strong>
                    <span style={{ color: '#0f172a', fontWeight: 700, fontSize: '0.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>
                      {safeBirthPlaceLabel}
                    </span>
                    <span style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', padding: '0px 6px', borderRadius: '999px', fontWeight: 800, fontSize: '0.7rem', flexShrink: 0 }}>
                      {lifespan} {isSv ? 'år' : 'yr'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                    <span style={{ fontSize: '0.82rem', flexShrink: 0 }}>{isLiving ? '❤️' : '🪦'}</span>
                    {isLiving ? (
                      <strong style={{ color: '#be123c', fontWeight: 800, fontSize: '0.8rem' }}>
                        {isSv ? 'Nu levande' : 'Living'}
                      </strong>
                    ) : (
                      <>
                        <strong style={{ color: '#991b1b', fontWeight: 900, fontSize: '0.82rem', flexShrink: 0 }}>{deathYear}</strong>
                        <span style={{ color: '#0f172a', fontWeight: 700, fontSize: '0.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>
                          {safeDeathPlaceLabel}
                        </span>
                        {distanceKm !== null && (
                          <span style={{ fontSize: '0.68rem', color: '#64748b', fontWeight: 700, flexShrink: 0 }}>
                            {distanceKm === 0 ? (isSv ? 'Samma ort' : 'Same city') : `${distanceKm.toLocaleString('sv-SE')} km`}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
                <span
                  style={{
                    padding: '4px 8px',
                    borderRadius: '9px',
                    background: '#0f172a',
                    color: '#fbbf24',
                    fontSize: '0.72rem',
                    fontWeight: 900,
                    flexShrink: 0,
                  }}
                >
                  {snapshot.currentRoundIsTest
                    ? isSv ? '🧪 TEST' : '🧪 TEST'
                    : `F${snapshot.questionNumber || snapshot.roundIndex + 1}/${snapshot.totalQuestions ?? snapshot.totalRounds}`}
                </span>
              </div>
            </div>

            {/* Flytande tumlist längst ner (Solo-ergonomi) */}
            <div
              style={{
                position: 'absolute',
                bottom: '8px',
                left: '10px',
                right: '10px',
                zIndex: 950,
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              {guessFeedbacks.length > 0 && (
                <LatestGuessChip
                  feedback={guessFeedbacks[0]!}
                  totalCount={guessFeedbacks.length}
                  lang={lang}
                  onClick={() => setIsClueSheetOpen(true)}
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
                  onClick={() => setIsClueSheetOpen(true)}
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
                    ✨ {basePotential} p{firstBonusAvailable ? ' ⚡' : ''}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Expanderbar bottom sheet för ledtrådar & gissningshistorik */}
          {isClueSheetOpen && (
            <>
              <div
                onClick={() => setIsClueSheetOpen(false)}
                style={{
                  position: 'fixed',
                  inset: 0,
                  background: 'rgba(15, 23, 42, 0.48)',
                  backdropFilter: 'blur(3px)',
                  zIndex: 1200,
                }}
              />
              <div
                style={{
                  position: 'fixed',
                  left: 0,
                  right: 0,
                  bottom: 0,
                  maxHeight: '78dvh',
                  background: 'var(--bg-primary)',
                  borderTopLeftRadius: '20px',
                  borderTopRightRadius: '20px',
                  borderTop: '1px solid var(--border-color)',
                  boxShadow: '0 -10px 34px rgba(15, 23, 42, 0.25)',
                  zIndex: 1250,
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                  animation: 'sheetSlideUp 0.18s ease-out',
                }}
              >
                <div
                  style={{
                    padding: '12px 14px',
                    background: '#fff',
                    borderBottom: '1px solid var(--border-color)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexShrink: 0,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 900, fontSize: '0.94rem', color: '#0f172a' }}>
                      {isSv ? 'Ledtrådar & gissningar' : 'Clues & guesses'}
                    </div>
                    <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#166534' }}>
                      {isSv ? `Bas ${basePotential} p` : `Base ${basePotential} p`}
                      {firstBonusAvailable && (
                        <span style={{ color: '#b45309' }}>
                          {' '}· ⚡ {isSv ? `Först +${FIRST_SOLVE_BONUS} p` : `Fastest +${FIRST_SOLVE_BONUS} p`}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsClueSheetOpen(false)}
                    aria-label={isSv ? 'Stäng' : 'Close'}
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color)',
                      background: '#f8fafc',
                      color: '#334155',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>

                <div style={{ flex: 1, overflowY: 'auto', padding: '12px 12px calc(20px + env(safe-area-inset-bottom, 0px))', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {guessFeedbacks.length > 0 && (
                    <GuessHistory
                      guessFeedbacks={guessFeedbacks}
                      lang={lang}
                      onFocusPerson={(p) => {
                        setIsClueSheetOpen(false);
                        mapHandleRef.current?.focusPerson(p);
                      }}
                    />
                  )}
                  <ClueLadder
                    person={currentPerson}
                    lang={lang}
                    isMobile={true}
                    availableClues={availableClues}
                    purchasedClues={purchasedCluesSet}
                    expandedClues={expandedClues}
                    freeClues={freeCluesSet}
                    revealedCluesCount={revealedCluesCount}
                    wikiLoading={wikiLoading}
                    sanitizedWikiSummary={wikiData?.sanitized ?? ''}
                    wikiUrl={wikiData ? `https://${wikiData.lang}.wikipedia.org/wiki/${encodeURIComponent(wikiData.title)}` : undefined}
                    confirmingSurrender={confirmingSurrender}
                    pendingClue={pendingClue}
                    clueCosts={LIVE_CLUE_COSTS}
                    onToggleClue={handleToggleClue}
                    onSetConfirmingSurrender={setConfirmingSurrender}
                    onSurrender={handleSurrender}
                  />
                </div>
              </div>
            </>
          )}

          <MobileGuessOverlay
            isOpen={isGuessOverlayOpen}
            lang={lang}
            currentPotentialScore={basePotential}
            searchQuery={searchQuery}
            suggestions={suggestions}
            wrongGuesses={wrongGuesses}
            guessFeedbacks={guessFeedbacks}
            wrongGuessPenalty={LIVE_WRONG_GUESS_PENALTY}
            onQueryChange={setSearchQuery}
            onSelectGuess={handleSelectGuess}
            onFocusPerson={(p) => mapHandleRef.current?.focusPerson(p)}
            onClose={() => setIsGuessOverlayOpen(false)}
          />
        </div>
      );
    }

    // Desktop team layout
    return (
      <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {teamHeader}
        {leaveConfirmModal}
        {actionToastBanner}
        {readyOverlay}
        {pauseOverlay}
        <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 390px' }}>
          <div style={{ position: 'relative', minHeight: 0 }}>
            <JourneyMap
              ref={mapHandleRef}
              currentPerson={currentPerson}
              lang={lang}
              isMobile={false}
              rightPaddingPx={40}
              isSolved={false}
              isSurrendered={false}
              wrongGuesses={wrongGuesses}
              showGhostPins={showGhostPins}
              onToggleGhostPins={() => setShowGhostPins((v) => !v)}
            />
          </div>

          <aside style={{ background: 'var(--bg-primary)', borderLeft: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '12px 14px', background: '#fff', borderBottom: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 800, gap: '6px' }}>
                <span>
                  {isSv
                    ? `Fråga ${snapshot.questionNumber || snapshot.roundIndex + 1}/${snapshot.totalQuestions ?? snapshot.totalRounds}`
                    : `Round ${snapshot.questionNumber || snapshot.roundIndex + 1}/${snapshot.totalQuestions ?? snapshot.totalRounds}`}
                </span>
                <span style={{ color: '#166534' }}>
                  {isSv ? `Bas ${basePotential} p` : `Base ${basePotential} p`}
                  {firstBonusAvailable && (
                    <span style={{ color: '#b45309' }}> · ⚡ +{FIRST_SOLVE_BONUS} p</span>
                  )}
                </span>
              </div>

              <GuessInput
                lang={lang}
                searchQuery={searchQuery}
                suggestions={suggestions}
                showSuggestions={showSuggestions}
                wrongGuesses={wrongGuesses}
                wrongGuessPenalty={LIVE_WRONG_GUESS_PENALTY}
                onQueryChange={(q) => {
                  setSearchQuery(q);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
                onCloseSuggestions={() => setShowSuggestions(false)}
                onSelectGuess={handleSelectGuess}
              />
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {guessFeedbacks.length > 0 && (
                <GuessHistory
                  guessFeedbacks={guessFeedbacks}
                  lang={lang}
                  onFocusPerson={(p) => mapHandleRef.current?.focusPerson(p)}
                />
              )}
              <ClueLadder
                person={currentPerson}
                lang={lang}
                isMobile={false}
                availableClues={availableClues}
                purchasedClues={purchasedCluesSet}
                expandedClues={expandedClues}
                freeClues={freeCluesSet}
                revealedCluesCount={revealedCluesCount}
                wikiLoading={wikiLoading}
                sanitizedWikiSummary={wikiData?.sanitized ?? ''}
                wikiUrl={wikiData ? `https://${wikiData.lang}.wikipedia.org/wiki/${encodeURIComponent(wikiData.title)}` : undefined}
                confirmingSurrender={confirmingSurrender}
                pendingClue={pendingClue}
                clueCosts={LIVE_CLUE_COSTS}
                onToggleClue={handleToggleClue}
                onSetConfirmingSurrender={setConfirmingSurrender}
                onSurrender={handleSurrender}
              />
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // LOCKED IN (SOLVED / SURRENDERED / TIMEOUT) OR REVEAL — SOLO-STYLE MAP + RESULTCARD
  // ---------------------------------------------------------------------------
  if ((snapshot.phase === 'question' || snapshot.phase === 'reveal') && currentPerson) {
    const rec = selfTeam.currentRound;
    const solved = rec.status === 'solved';
    const remainingThinking = snapshot.teams.filter((t) => t.currentStatus === 'thinking').length;
    const basePoints = getLiveBasePoints(currentPerson.tier);
    const deductionsAtEnd = computeLiveRoundDeductions(purchasedCluesSet, wrongGuesses.length);
    const wikiTitle = wikiData?.title || currentPerson.wiki[lang] || currentPerson.wiki.sv || currentPerson.wiki.en;
    const wikiDomain = wikiData?.lang || (currentPerson.wiki[lang] ? lang : currentPerson.wiki.sv ? 'sv' : 'en');
    const wikiUrl = wikiTitle
      ? `https://${wikiDomain}.wikipedia.org/wiki/${encodeURIComponent(wikiTitle)}`
      : undefined;

    const isRevealPhase = snapshot.phase === 'reveal';
    const statusBanner = (
      <div
        style={{
          padding: '8px 10px',
          borderRadius: '10px',
          background: isRevealPhase ? '#fffbeb' : 'rgba(255, 255, 255, 0.86)',
          border: `1px solid ${isRevealPhase ? '#fcd34d' : 'rgba(15, 23, 42, 0.1)'}`,
          fontSize: '0.8rem',
          fontWeight: 700,
          color: isRevealPhase ? '#92400e' : 'var(--text-secondary)',
          textAlign: 'center',
        }}
      >
        {snapshot.phase === 'question'
          ? remainingThinking > 0
            ? isSv
              ? `${remainingThinking} lag tänker fortfarande... Titta på storskärmen!`
              : `${remainingThinking} team(s) still thinking... Watch the big screen!`
            : isSv
            ? 'Alla klara! Visar facit på storskärmen...'
            : 'All done! Revealing on big screen...'
          : isSv
          ? 'Facit visas på storskärmen med allas spökgissningar!'
          : 'Answer shown on the big screen with all team guesses!'}
      </div>
    );

    const resultCardNode = (
      <ResultCard
        person={currentPerson}
        lang={lang}
        isSolved={solved}
        score={rec.roundScore}
        basePoints={basePoints}
        timeBonus={rec.timeBonus}
        timeBonusLabel={isSv ? '⚡ Snabbast' : '⚡ Fastest'}
        unsolvedReason={rec.status === 'timeout' ? 'timeout' : 'surrendered'}
        deductionsAtEnd={deductionsAtEnd}
        wikiSummary={wikiData?.raw ?? null}
        wikiLoading={wikiLoading}
        wikiUrl={wikiUrl}
        isMatchActive={false}
        currentRoundIndex={Math.max(0, (snapshot.questionNumber || snapshot.roundIndex + 1) - 1)}
        matchLength={snapshot.totalQuestions ?? snapshot.totalRounds}
        hideActions={true}
        statusBanner={statusBanner}
      />
    );

    if (isMobile) {
      return (
        <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
          {teamHeader}
          {leaveConfirmModal}
          {actionToastBanner}
          <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
            <JourneyMap
              ref={mapHandleRef}
              currentPerson={currentPerson}
              lang={lang}
              isMobile={true}
              bottomOffsetPx={isResultSheetExpanded ? 240 : 64}
              isSolved={solved}
              isSurrendered={!solved}
              wrongGuesses={wrongGuesses}
              showGhostPins={showGhostPins}
              onToggleGhostPins={() => setShowGhostPins((v) => !v)}
            />

            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                maxHeight: isResultSheetExpanded ? '72dvh' : '54px',
                background: 'var(--bg-primary)',
                borderTopLeftRadius: '18px',
                borderTopRightRadius: '18px',
                borderTop: '1px solid var(--border-color)',
                boxShadow: '0 -6px 24px rgba(0,0,0,0.16)',
                zIndex: 950,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                transition: 'max-height 0.2s ease',
              }}
            >
              <button
                type="button"
                onClick={() => setIsResultSheetExpanded((v) => !v)}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  background: '#fff',
                  border: 'none',
                  borderBottom: isResultSheetExpanded ? '1px solid var(--border-color)' : 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontWeight: 800,
                  fontSize: '0.88rem',
                  color: 'var(--text-primary)',
                  flexShrink: 0,
                }}
              >
                <span>
                  {solved ? `✅ ${loc(currentPerson.name, lang)} (+${rec.roundScore} p)` : loc(currentPerson.name, lang)}
                </span>
                {isResultSheetExpanded ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
              </button>

              {isResultSheetExpanded && (
                <div style={{ overflowY: 'auto', padding: '12px 12px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {resultCardNode}
                  {guessFeedbacks.length > 0 && (
                    <GuessHistory
                      guessFeedbacks={guessFeedbacks}
                      lang={lang}
                      onFocusPerson={(p) => mapHandleRef.current?.focusPerson(p)}
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {teamHeader}
        {leaveConfirmModal}
        {actionToastBanner}
        <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 390px' }}>
          <div style={{ position: 'relative', minHeight: 0 }}>
            <JourneyMap
              ref={mapHandleRef}
              currentPerson={currentPerson}
              lang={lang}
              isMobile={false}
              rightPaddingPx={40}
              isSolved={solved}
              isSurrendered={!solved}
              wrongGuesses={wrongGuesses}
              showGhostPins={showGhostPins}
              onToggleGhostPins={() => setShowGhostPins((v) => !v)}
            />
          </div>

          <aside style={{ background: 'var(--bg-primary)', borderLeft: '1px solid var(--border-color)', overflowY: 'auto', padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {resultCardNode}
            {guessFeedbacks.length > 0 && (
              <GuessHistory
                guessFeedbacks={guessFeedbacks}
                lang={lang}
                onFocusPerson={(p) => mapHandleRef.current?.focusPerson(p)}
              />
            )}
          </aside>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // LEADERBOARD / FINISHED
  // ---------------------------------------------------------------------------
  const isFinished = snapshot.phase === 'finished';
  const delta = selfTeam.prevRank !== null ? selfTeam.prevRank - selfTeam.rank : 0;
  const qNum = snapshot.questionNumber || (snapshot.roundIndex + 1);
  const qTot = snapshot.totalQuestions ?? snapshot.totalRounds;
  const playedTotal = isFinished ? qTot : (snapshot.unifiedRoundHistory?.length ?? qNum);

  return (
    <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg-primary)' }}>
      {teamHeader}
      {leaveConfirmModal}
      {actionToastBanner}
      <main style={{ flex: 1, padding: '20px 16px', maxWidth: '540px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '18px', padding: '20px', textAlign: 'center', boxShadow: 'var(--shadow-md)' }}>
          <Trophy size={32} style={{ color: 'var(--accent-gold)', marginBottom: '6px' }} />
          <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            {isFinished ? (isSv ? 'Slutplacering' : 'Final Rank') : isSv ? 'Er placering' : 'Your Standing'}
          </div>
          <div style={{ fontSize: '2.4rem', fontWeight: 900, color: 'var(--text-primary)', lineHeight: 1.1, marginTop: '4px' }}>
            #{selfTeam.rank}
            {delta !== 0 && (
              <span style={{ fontSize: '1rem', marginLeft: '8px', color: delta > 0 ? '#16a34a' : '#dc2626' }}>
                {delta > 0 ? `↑${delta}` : `↓${Math.abs(delta)}`}
              </span>
            )}
          </div>
          <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--accent-blue)', marginTop: '4px' }}>
            {selfTeam.totalScore} p · {selfTeam.solvedCount}/{playedTotal} {isSv ? 'rätt' : 'solved'}
          </div>
        </div>

        <div style={{ background: '#fff', border: '1px solid var(--border-color)', borderRadius: '16px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>
            {isSv ? 'Topplista' : 'Standings'}
          </div>
          {snapshot.teams.map((t) => (
            <div
              key={t.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 10px',
                borderRadius: '10px',
                background: t.id === selfTeam.id ? '#eff6ff' : '#faf6ed',
                border: t.id === selfTeam.id ? '1.5px solid var(--accent-blue)' : '1px solid transparent',
                fontWeight: t.id === selfTeam.id ? 800 : 600,
                fontSize: '0.88rem',
              }}
            >
              <span>#{t.rank} {t.name}</span>
              <span>{t.totalScore} p</span>
            </div>
          ))}
        </div>

        {!isFinished && (
          <div
            style={{
              padding: '11px 14px',
              borderRadius: '12px',
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              color: '#1e40af',
              fontSize: '0.86rem',
              fontWeight: 700,
              textAlign: 'center',
            }}
          >
            ⏳{' '}
            {isSv
              ? `Väntar på att quizmastern startar nästa fråga (${playedTotal}/${qTot} spelade)...`
              : `Waiting for host to start the next question (${playedTotal}/${qTot} played)...`}
          </div>
        )}

        {isFinished && (
          <button
            type="button"
            onClick={() => onNavigate('/live')}
            style={{
              minHeight: '46px',
              borderRadius: '12px',
              border: 'none',
              background: 'var(--accent-blue)',
              color: '#fff',
              fontWeight: 800,
              fontSize: '0.96rem',
            }}
          >
            {isSv ? 'Tillbaka till Live-hubben' : 'Back to Live Hub'}
          </button>
        )}
      </main>
    </div>
  );
};
