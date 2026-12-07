import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Dices,
  Globe,
  Hash,
  ListChecks,
  Play,
  SlidersHorizontal,
  Sparkles,
  Tv,
  Users,
} from 'lucide-react';
import type { Lang, Person, Tier } from '../../types/person.ts';
import {
  ALLOWED_ROUND_SECONDS,
  DEFAULT_LIVE_ROUNDS,
  DEFAULT_ROUND_SECONDS,
  TIME_BONUS_POINTS_PER_SECOND,
  isValidRoomCode,
  normalizeRoomCode,
} from '../../../shared/liveRoom.ts';
import { generateRandomQuizName } from '../../../shared/randomName.ts';
import {
  CENTURY_OPTIONS,
  filterPlayablePeople,
  toggleCentury,
  toggleLifeStatus,
  toggleTier,
  type GameFilters,
  type LifeStatusOption,
} from '../../engine/filters.ts';
import {
  fetchCustomQuiz,
  loadMyQuizzes,
  parseQuizIdFromPath,
  type CustomQuiz,
  type SavedQuizRef,
} from '../../engine/customQuiz.ts';
import {
  createLiveRoom,
  fetchLiveRoomInfo,
  loadRecentLiveRooms,
  saveHostSession,
  type RecentLiveRoom,
} from '../../engine/liveClient.ts';
import { useIsMobile } from '../../hooks/useMediaQuery.ts';

interface LiveHubViewProps {
  allPeople: Person[];
  lang: Lang;
  presetQuizId: string | null;
  onToggleLang: () => void;
  onNavigate: (path: string) => void;
  onExitLive: () => void;
}

type QuestionSource = 'filters' | 'custom';

const ROUND_COUNT_OPTIONS = [5, 8, 10, 12, 15] as const;

export const LiveHubView: React.FC<LiveHubViewProps> = ({
  allPeople,
  lang,
  presetQuizId,
  onToggleLang,
  onNavigate,
  onExitLive,
}) => {
  const isSv = lang === 'sv';
  const isMobile = useIsMobile();

  // Gå med med rumskod
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [recentRooms] = useState<RecentLiveRoom[]>(() => loadRecentLiveRooms());

  // Skapa nytt live-rum
  const [roomName, setRoomName] = useState('');
  const [placeholderName, setPlaceholderName] = useState(() => generateRandomQuizName());
  const [roundSeconds, setRoundSeconds] = useState<number>(DEFAULT_ROUND_SECONDS);
  const [source, setSource] = useState<QuestionSource>(presetQuizId ? 'custom' : 'filters');
  const [roundCount, setRoundCount] = useState<number>(DEFAULT_LIVE_ROUNDS);
  const [filters, setFilters] = useState<GameFilters>({
    tiers: ['standard'],
    centuries: [],
    lifeStatuses: ['historical'],
    countries: [],
    countryMatchMode: 'any',
    requireBothCoords: true,
  });

  // Eget quiz-val
  const [myQuizzes] = useState<SavedQuizRef[]>(() => loadMyQuizzes());
  const [customQuizInput, setCustomQuizInput] = useState(presetQuizId ?? '');
  const [loadedQuiz, setLoadedQuiz] = useState<CustomQuiz | null>(null);
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);

  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const peopleById = useMemo(() => new Map(allPeople.map((p) => [p.id, p])), [allPeople]);

  const matchingPeople = useMemo(() => filterPlayablePeople(allPeople, filters), [allPeople, filters]);

  const extractQuizId = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    try {
      const url = new URL(trimmed);
      const fromPath = parseQuizIdFromPath(url.pathname);
      if (fromPath) return fromPath;
    } catch {
      // Inte en fullständig URL
    }
    const fromPath = parseQuizIdFromPath(trimmed);
    return fromPath ?? trimmed;
  };

  useEffect(() => {
    if (!presetQuizId) return;
    setSource('custom');
    setCustomQuizInput(presetQuizId);
    setLoadingQuiz(true);
    setQuizError(null);
    fetchCustomQuiz(presetQuizId)
      .then((q) => {
        setLoadedQuiz(q);
        setRoomName((prev) => prev || q.name);
      })
      .catch(() => {
        setQuizError(isSv ? 'Kunde inte hitta det valda quizet.' : 'Could not find the selected quiz.');
      })
      .finally(() => setLoadingQuiz(false));
  }, [presetQuizId, isSv]);

  const handleLoadCustomQuiz = async (rawId: string) => {
    const qId = extractQuizId(rawId);
    if (!qId) {
      setQuizError(isSv ? 'Ange ett quiz-ID eller en /q/-länk.' : 'Enter a quiz ID or a /q/ link.');
      return;
    }
    setLoadingQuiz(true);
    setQuizError(null);
    try {
      const q = await fetchCustomQuiz(qId);
      setLoadedQuiz(q);
      setCustomQuizInput(q.id);
      setRoomName((prev) => prev || q.name);
    } catch {
      setLoadedQuiz(null);
      setQuizError(isSv ? 'Kunde inte hitta quizet.' : 'Could not find that quiz.');
    } finally {
      setLoadingQuiz(false);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeRoomCode(joinCodeInput);
    if (!isValidRoomCode(norm)) {
      setJoinError(isSv ? 'Ange en giltig 4-tecken rumskod (t.ex. K7M4).' : 'Enter a valid 4-character room code (e.g. K7M4).');
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      await fetchLiveRoomInfo(norm);
      onNavigate(`/live/${norm}`);
    } catch {
      setJoinError(isSv ? `Hittade inget rum med kod "${norm}".` : `No room found with code "${norm}".`);
    } finally {
      setJoining(false);
    }
  };

  const handleCreateRoom = async () => {
    setCreateError(null);
    let selectedPeople: Person[] = [];

    if (source === 'custom') {
      if (!loadedQuiz) {
        setCreateError(isSv ? 'Ladda ett eget quiz först.' : 'Load a custom quiz first.');
        return;
      }
      selectedPeople = loadedQuiz.personIds
        .map((id) => peopleById.get(id))
        .filter((p): p is Person => Boolean(p));
      if (selectedPeople.length === 0) {
        setCreateError(isSv ? 'Quizet saknar giltiga personer.' : 'The quiz has no valid people.');
        return;
      }
    } else {
      if (matchingPeople.length === 0) {
        setCreateError(isSv ? 'Inga personer matchar dina filter.' : 'No people match your filters.');
        return;
      }
      const pool = [...matchingPeople];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j]!, pool[i]!];
      }
      selectedPeople = pool.slice(0, Math.min(roundCount, pool.length));
    }

    const personIds = selectedPeople.map((p) => p.id);
    const livingPersonIds = selectedPeople.filter((p) => !p.deathDate).map((p) => p.id);

    setCreating(true);
    try {
      const res = await createLiveRoom({
        name: roomName.trim() || placeholderName,
        personIds,
        livingPersonIds,
        roundDurationSeconds: roundSeconds,
      });
      saveHostSession(res.code, res.hostToken, res.name);
      onNavigate(`/live/${res.code}/host`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : isSv ? 'Kunde inte skapa rum.' : 'Failed to create room.');
    } finally {
      setCreating(false);
    }
  };

  const chipStyle = (active: boolean): React.CSSProperties => ({
    padding: '6px 11px',
    borderRadius: '999px',
    border: `1.5px solid ${active ? 'var(--accent-blue)' : 'var(--border-color)'}`,
    background: active ? '#eff6ff' : '#fff',
    color: active ? 'var(--accent-blue)' : 'var(--text-secondary)',
    fontWeight: active ? 800 : 600,
    fontSize: '0.8rem',
    cursor: 'pointer',
  });

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--bg-primary)', paddingBottom: '48px', overflowY: 'auto' }}>
      {/* Toppmeny */}
      <header
        style={{
          background: 'rgba(255, 255, 255, 0.94)',
          backdropFilter: 'blur(10px)',
          borderBottom: '1px solid var(--border-color)',
          padding: isMobile ? '10px 14px' : '12px 24px',
          position: 'sticky',
          top: 0,
          zIndex: 50,
        }}
      >
        <div style={{ maxWidth: '1040px', margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              onClick={onExitLive}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                background: '#fff',
                color: 'var(--text-secondary)',
                fontWeight: 700,
                fontSize: '0.8rem',
              }}
            >
              <ArrowLeft size={14} />
              <span>Livslinjen</span>
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                  color: '#fff',
                }}
              >
                <Users size={16} />
              </span>
              <h1 className="serif-font" style={{ margin: 0, fontSize: isMobile ? '1rem' : '1.15rem', fontWeight: 900, color: 'var(--text-primary)' }}>
                {isSv ? 'LIVE LAGSPEL' : 'LIVE TEAM MODE'}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleLang}
            style={{
              padding: '6px 10px',
              borderRadius: '8px',
              border: '1px solid var(--border-color)',
              background: '#fff',
              color: 'var(--text-primary)',
              fontWeight: 700,
              fontSize: '0.78rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Globe size={13} />
            {lang.toUpperCase()}
          </button>
        </div>
      </header>

      <main style={{ maxWidth: '1040px', margin: '0 auto', padding: isMobile ? '16px 14px' : '28px 24px', display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(300px, 0.9fr) minmax(380px, 1.3fr)', gap: '20px', alignItems: 'start' }}>
        {/* Vänster: Gå med i rum */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <section
            style={{
              background: '#fff',
              border: '1.5px solid var(--border-color)',
              borderRadius: '18px',
              padding: '20px',
              boxShadow: 'var(--shadow-md)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <Hash size={18} style={{ color: 'var(--accent-blue)' }} />
              <h2 className="serif-font" style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>
                {isSv ? 'Gå med i ett spel' : 'Join a Live Game'}
              </h2>
            </div>
            <p style={{ margin: '0 0 14px', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              {isSv
                ? 'Skriv in rumskoden som visas på storskärmen (t.ex. K7M4).'
                : 'Enter the room code shown on the big screen (e.g. K7M4).'}
            </p>

            <form onSubmit={handleJoinSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <input
                type="text"
                value={joinCodeInput}
                onChange={(e) => {
                  setJoinCodeInput(e.target.value.toUpperCase());
                  setJoinError(null);
                }}
                placeholder="K7M4"
                maxLength={8}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                style={{
                  width: '100%',
                  padding: '14px 16px',
                  borderRadius: '12px',
                  border: '2px solid var(--border-focus)',
                  background: '#fcfaf5',
                  fontSize: '1.65rem',
                  fontWeight: 900,
                  letterSpacing: '0.28em',
                  textAlign: 'center',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  color: '#0f172a',
                  outline: 'none',
                }}
              />

              {joinError && (
                <div style={{ padding: '8px 12px', borderRadius: '9px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '0.82rem', fontWeight: 600 }}>
                  {joinError}
                </div>
              )}

              <button
                type="submit"
                disabled={joining}
                style={{
                  width: '100%',
                  minHeight: '46px',
                  padding: '11px 16px',
                  borderRadius: '11px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: '0.96rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: '0 4px 12px rgba(37, 99, 235, 0.25)',
                }}
              >
                <Play size={16} />
                {joining ? (isSv ? 'Letar...' : 'Checking...') : isSv ? 'Gå med i rum' : 'Join Room'}
              </button>
            </form>
          </section>

          {/* Senaste rum på denna enhet */}
          {recentRooms.length > 0 && (
            <section
              style={{
                background: '#fff',
                border: '1px solid var(--border-color)',
                borderRadius: '16px',
                padding: '16px',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '10px' }}>
                {isSv ? 'Senaste rum på denna enhet' : 'Recent rooms on this device'}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {recentRooms.slice(0, 5).map((r) => (
                  <button
                    key={`${r.code}-${r.role}`}
                    type="button"
                    onClick={() => onNavigate(r.role === 'host' ? `/live/${r.code}/host` : `/live/${r.code}`)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: '9px 12px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color)',
                      background: '#faf6ed',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '0.86rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {r.name}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                        {r.role === 'host' ? (isSv ? 'Quizmaster' : 'Host') : isSv ? 'Lag' : 'Team'}
                      </div>
                    </div>
                    <span
                      style={{
                        fontFamily: 'ui-monospace, monospace',
                        fontWeight: 900,
                        fontSize: '0.85rem',
                        letterSpacing: '0.12em',
                        padding: '3px 8px',
                        borderRadius: '7px',
                        background: '#1e3a8a',
                        color: '#fff',
                        flexShrink: 0,
                      }}
                    >
                      {r.code}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Höger: Skapa nytt live-rum (Host) */}
        <section
          style={{
            background: '#fff',
            border: '1.5px solid var(--border-color)',
            borderRadius: '18px',
            padding: '20px',
            boxShadow: 'var(--shadow-md)',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Tv size={18} style={{ color: 'var(--accent-gold-dark)' }} />
            <h2 className="serif-font" style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>
              {isSv ? 'Starta nytt Live-rum (Quizmaster)' : 'Host a New Live Room'}
            </h2>
          </div>

          {/* Rumnamn */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)' }}>
              {isSv ? 'Namn på spelkvällen' : 'Game Night Title'}
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type="text"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder={placeholderName}
                maxLength={60}
                style={{
                  width: '100%',
                  padding: '10px 42px 10px 12px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-color)',
                  fontSize: '0.92rem',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                onClick={() => {
                  setRoomName('');
                  setPlaceholderName(generateRandomQuizName());
                }}
                title={isSv ? 'Slumpa namn' : 'Randomize name'}
                style={{
                  position: 'absolute',
                  right: '4px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: 'var(--accent-gold-dark)',
                  padding: '6px',
                }}
              >
                <Dices size={18} />
              </button>
            </div>
          </div>

          {/* Tid per fråga */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Clock size={14} />
                {isSv ? 'Tid per fråga & tidsbonus' : 'Time per question & time pot'}
              </label>
              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700 }}>
                {TIME_BONUS_POINTS_PER_SECOND} p/s
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {ALLOWED_ROUND_SECONDS.map((sec) => {
                const active = roundSeconds === sec;
                const pot = sec * TIME_BONUS_POINTS_PER_SECOND;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setRoundSeconds(sec)}
                    style={chipStyle(active)}
                  >
                    {sec}s ({pot}p)
                  </button>
                );
              })}
            </div>
          </div>

          {/* Källa för frågor */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)' }}>
              {isSv ? 'Frågor' : 'Questions'}
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', background: 'var(--bg-subtle)', padding: '4px', borderRadius: '10px' }}>
              <button
                type="button"
                onClick={() => setSource('filters')}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  background: source === 'filters' ? '#fff' : 'transparent',
                  color: source === 'filters' ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontWeight: 800,
                  fontSize: '0.82rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  boxShadow: source === 'filters' ? 'var(--shadow-sm)' : 'none',
                }}
              >
                <SlidersHorizontal size={14} />
                {isSv ? 'Slumpa från filter' : 'Quick-Generate'}
              </button>
              <button
                type="button"
                onClick={() => setSource('custom')}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  background: source === 'custom' ? '#fff' : 'transparent',
                  color: source === 'custom' ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontWeight: 800,
                  fontSize: '0.82rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  boxShadow: source === 'custom' ? 'var(--shadow-sm)' : 'none',
                }}
              >
                <ListChecks size={14} />
                {isSv ? 'Eget quiz (/q/...)' : 'Custom Quiz'}
              </button>
            </div>
          </div>

          {source === 'filters' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '12px', borderRadius: '12px', background: '#faf6ed', border: '1px solid var(--border-color)' }}>
              {/* Antal frågor */}
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  {isSv ? 'Antal frågor' : 'Number of rounds'}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {ROUND_COUNT_OPTIONS.map((n) => (
                    <button key={n} type="button" onClick={() => setRoundCount(n)} style={chipStyle(roundCount === n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              {/* Historiska / Nu levande */}
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  {isSv ? 'Personer' : 'Pool'}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {(['historical', 'living'] as LifeStatusOption[]).map((ls) => (
                    <button
                      key={ls}
                      type="button"
                      onClick={() => setFilters((f) => ({ ...f, lifeStatuses: toggleLifeStatus(f.lifeStatuses, ls) }))}
                      style={chipStyle(filters.lifeStatuses.includes(ls))}
                    >
                      {ls === 'historical' ? (isSv ? '🏛️ Historiska' : '🏛️ Historical') : isSv ? '🌟 Nu levande' : '🌟 Living'}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((f) => ({
                        ...f,
                        countries: f.countries.includes('Q34') ? [] : ['Q34'],
                      }))
                    }
                    style={chipStyle(filters.countries.includes('Q34'))}
                  >
                    🇸🇪 {isSv ? 'Endast Sverige' : 'Sweden only'}
                  </button>
                </div>
              </div>

              {/* Svårighetsgrad */}
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  {isSv ? 'Svårighetsgrad' : 'Difficulty'}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {([
                    ['standard', isSv ? '⭐ Standard' : '⭐ Standard'],
                    ['hard', isSv ? '🔥 Svår' : '🔥 Hard'],
                    ['very_hard', isSv ? '⚡ Mycket svår' : '⚡ Very hard'],
                  ] as Array<[Tier, string]>).map(([tier, label]) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setFilters((f) => ({ ...f, tiers: toggleTier(f.tiers, tier) }))}
                      style={chipStyle(filters.tiers.includes(tier))}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Epok */}
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  {isSv ? 'Epok (valfritt)' : 'Era (optional)'}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, centuries: [] }))}
                    style={chipStyle(filters.centuries.length === 0)}
                  >
                    {isSv ? 'Alla' : 'All'}
                  </button>
                  {CENTURY_OPTIONS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setFilters((f) => ({ ...f, centuries: toggleCentury(f.centuries, c.value) }))}
                      style={chipStyle(filters.centuries.includes(c.value))}
                    >
                      {isSv ? c.shortLabel : c.shortLabelEn}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: matchingPeople.length > 0 ? '#166534' : '#b91c1c' }}>
                {isSv
                  ? `${matchingPeople.length} personer matchar filtren`
                  : `${matchingPeople.length} people match your filters`}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px', borderRadius: '12px', background: '#faf6ed', border: '1px solid var(--border-color)' }}>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  type="text"
                  value={customQuizInput}
                  onChange={(e) => setCustomQuizInput(e.target.value)}
                  placeholder={isSv ? 'Klistra in /q/... länk eller quiz-ID' : 'Paste /q/... link or quiz ID'}
                  style={{
                    flex: 1,
                    padding: '8px 10px',
                    borderRadius: '9px',
                    border: '1px solid var(--border-color)',
                    fontSize: '0.86rem',
                    outline: 'none',
                  }}
                />
                <button
                  type="button"
                  onClick={() => handleLoadCustomQuiz(customQuizInput)}
                  disabled={loadingQuiz}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '9px',
                    border: '1px solid var(--border-color)',
                    background: '#fff',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                  }}
                >
                  {loadingQuiz ? '...' : isSv ? 'Hämta' : 'Load'}
                </button>
              </div>

              {myQuizzes.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {myQuizzes.slice(0, 6).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => handleLoadCustomQuiz(q.id)}
                      style={chipStyle(loadedQuiz?.id === q.id)}
                    >
                      {q.name} ({q.personCount})
                    </button>
                  ))}
                </div>
              )}

              {quizError && (
                <div style={{ fontSize: '0.8rem', color: '#991b1b', fontWeight: 600 }}>{quizError}</div>
              )}

              {loadedQuiz && (
                <div style={{ padding: '8px 10px', borderRadius: '9px', background: '#f0fdf4', border: '1px solid #86efac', fontSize: '0.82rem', color: '#166534', fontWeight: 700 }}>
                  ✓ {loadedQuiz.name} · {loadedQuiz.personIds.length} {isSv ? 'frågor' : 'questions'}
                </div>
              )}
            </div>
          )}

          {createError && (
            <div style={{ padding: '8px 12px', borderRadius: '9px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '0.82rem', fontWeight: 600 }}>
              {createError}
            </div>
          )}

          <button
            type="button"
            onClick={handleCreateRoom}
            disabled={creating}
            style={{
              width: '100%',
              minHeight: '48px',
              padding: '12px 18px',
              borderRadius: '12px',
              border: 'none',
              background: 'linear-gradient(135deg, #c59b27, #9a7618)',
              color: '#fff',
              fontWeight: 800,
              fontSize: '1rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              boxShadow: '0 4px 12px rgba(197, 155, 39, 0.3)',
            }}
          >
            <Sparkles size={17} />
            {creating ? (isSv ? 'Skapar rum...' : 'Creating room...') : isSv ? 'Skapa Live-rum' : 'Create Live Room'}
          </button>
        </section>
      </main>
    </div>
  );
};
