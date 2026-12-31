import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Dices,
  ExternalLink,
  Eye,
  Globe,
  ListChecks,
  Music,
  Pencil,
  RefreshCw,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Tv,
} from 'lucide-react';
import { loc, type Lang, type Person, type Tier } from '../../types/person.ts';
import { useDragReorder } from '../../hooks/useDragReorder.tsx';
import { resolveMusicAudioUrl, type MusicTrack } from '../../../shared/musicQuiz.ts';
import {
  ALLOWED_ROUND_SECONDS,
  DEFAULT_LIVE_ROUNDS,
  DEFAULT_ROUND_SECONDS,
  FIRST_SOLVE_BONUS,
  MAX_ROUND_SECONDS,
  MIN_ROUND_SECONDS,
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
  fetchDefaultMusicTracks,
  getLiveScreenUrl,
  loadRecentLiveRooms,
  saveHostSession,
  type RecentLiveRoom,
} from '../../engine/liveClient.ts';
import { useIsMobile } from '../../hooks/useMediaQuery.ts';
import { useMusicDocumentTitle } from '../../hooks/useDocumentTitle.ts';

import { PackEditorSection } from './PackEditorSection.tsx';
import type { LiveQuizItem } from '../../../shared/quizPack.ts';

interface LiveControlViewProps {
  allPeople: Person[];
  lang: Lang;
  presetQuizId: string | null;
  presetPackId: string | null;
  onToggleLang: () => void;
  onNavigate: (path: string) => void;
  onExitLive: () => void;
}

type QuestionSource = 'filters' | 'custom';
type LibraryMusicTrack = MusicTrack & { enabled: boolean; isCustom?: boolean };

const ROUND_COUNT_OPTIONS = [5, 8, 10, 12, 15] as const;

function samplePeople(pool: Person[], count: number): Person[] {
  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy.slice(0, Math.min(count, copy.length));
}

export const LiveControlView: React.FC<LiveControlViewProps> = ({
  allPeople,
  lang,
  presetQuizId,
  presetPackId,
  onToggleLang,
  onNavigate,
  onExitLive,
}) => {
  const isSv = lang === 'sv';
  const isMobile = useIsMobile();

  const [recentHostedRooms] = useState<RecentLiveRoom[]>(() =>
    loadRecentLiveRooms().filter((r) => r.role === 'host')
  );

  // Skapa nytt live-rum
  const [quizMode, setQuizMode] = useState<'pack' | 'geo' | 'music'>(presetPackId ? 'pack' : 'geo');
  useMusicDocumentTitle(quizMode === 'music');
  const [musicTracks, setMusicTracks] = useState<LibraryMusicTrack[]>([]);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [musicLoading, setMusicLoading] = useState(false);
  const [missingAudioUrls, setMissingAudioUrls] = useState<Record<string, boolean>>({});
  const [queueMusicAfterGeo, setQueueMusicAfterGeo] = useState(false);
  const [showQueuedMusicList, setShowQueuedMusicList] = useState(true);
  const [roomName, setRoomName] = useState('');
  const [placeholderName, setPlaceholderName] = useState(() => generateRandomQuizName());
  const [roundSeconds, setRoundSeconds] = useState<number>(DEFAULT_ROUND_SECONDS);
  const [source, setSource] = useState<QuestionSource>(presetQuizId ? 'custom' : 'filters');
  const [roundCount, setRoundCount] = useState<number>(DEFAULT_LIVE_ROUNDS);
  const [filters, setFilters] = useState<GameFilters>({
    tiers: ['easy', 'standard'],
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
  const [previewPeople, setPreviewPeople] = useState<Person[]>([]);
  const [showGeoPreview, setShowGeoPreview] = useState(false);
  const [includeGeoTest, setIncludeGeoTest] = useState(false);
  const [geoTestPerson, setGeoTestPerson] = useState<Person | null>(null);

  const pickGeoTestPerson = (excludeIds: Set<string>, currentId?: string): Person | null => {
    const jesus = peopleById.get('Q302');
    if (!currentId && jesus && !excludeIds.has('Q302')) {
      return jesus;
    }
    const preferred = allPeople.filter(
      (p) =>
        !excludeIds.has(p.id) &&
        p.id !== currentId &&
        (p.tier === 'easy' || p.tier === 'standard')
    );
    const pool = preferred.length > 0 ? preferred : allPeople.filter((p) => !excludeIds.has(p.id) && p.id !== currentId);
    if (pool.length === 0) return null;
    return pool[Math.floor(Math.random() * pool.length)] ?? null;
  };

  const musicDrag = useDragReorder({
    items: musicTracks,
    onReorder: setMusicTracks,
    getLabel: (tr) => `${tr.title || (isSv ? '(ny låt)' : '(new track)')} — ${tr.artist || ''}`.trim(),
    isSv,
  });

  const queuedMusicDrag = useDragReorder({
    items: musicTracks,
    onReorder: setMusicTracks,
    getLabel: (tr) => `${tr.title || (isSv ? '(ny låt)' : '(new track)')} — ${tr.artist || ''}`.trim(),
    isSv,
  });

  const geoPreviewDrag = useDragReorder({
    items: previewPeople,
    onReorder: setPreviewPeople,
    getLabel: (p) => loc(p.name, lang, p.id),
    isSv,
  });

  useEffect(() => {
    setPreviewPeople(samplePeople(matchingPeople, roundCount));
  }, [matchingPeople, roundCount]);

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

  useEffect(() => {
    if ((quizMode !== 'music' && !queueMusicAfterGeo) || musicTracks.length === 0) return;
    let cancelled = false;
    const urls = new Set<string>();
    for (const tr of musicTracks) {
      const u1 = resolveMusicAudioUrl(tr.part1File);
      const u2 = resolveMusicAudioUrl(tr.part2File);
      if (u1 && !u1.startsWith('http://') && !u1.startsWith('https://')) urls.add(u1);
      if (u2 && !u2.startsWith('http://') && !u2.startsWith('https://')) urls.add(u2);
    }
    if (urls.size === 0) return;

    const timer = setTimeout(() => {
      void Promise.all(
        [...urls].map(async (url) => {
          try {
            const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
            const ct = res.headers.get('content-type') ?? '';
            const missing = !res.ok || ct.includes('text/html');
            return [url, missing] as const;
          } catch {
            return [url, true] as const;
          }
        })
      ).then((results) => {
        if (cancelled) return;
        const next: Record<string, boolean> = {};
        for (const [url, missing] of results) {
          if (missing) next[url] = true;
        }
        setMissingAudioUrls(next);
      });
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [quizMode, queueMusicAfterGeo, musicTracks]);

  useEffect(() => {
    if ((quizMode !== 'music' && !queueMusicAfterGeo) || musicTracks.length > 0) return;
    setMusicLoading(true);
    fetchDefaultMusicTracks()
      .then((tracks) => setMusicTracks(tracks.map((t) => ({ ...t, enabled: true }))))
      .catch(() => {})
      .finally(() => setMusicLoading(false));
  }, [quizMode, queueMusicAfterGeo, musicTracks.length]);

  const handleCreateRoom = async () => {
    setCreateError(null);
    if (quizMode === 'music') {
      const validTracks: MusicTrack[] = musicTracks
        .filter((t) => t.enabled && t.title.trim() && t.artist.trim())
        .map(({ enabled: _enabled, isCustom: _isCustom, ...rest }) => rest);
      if (validTracks.length === 0) {
        setCreateError(
          isSv
            ? 'Välj minst en låt (med titel och artist) i låtbiblioteket.'
            : 'Select at least one track (with title and artist) from the library.'
        );
        return;
      }
      setCreating(true);
      try {
        const res = await createLiveRoom({
          mode: 'music',
          name: roomName.trim() || (isSv ? 'Musikquiz' : 'Music Quiz'),
          musicTracks: validTracks,
        });
        saveHostSession(res.code, res.hostToken, res.name);
        onNavigate(`/live/${res.code}/host`);
      } catch (err) {
        setCreateError(err instanceof Error ? err.message : isSv ? 'Kunde inte skapa rum.' : 'Failed to create room.');
      } finally {
        setCreating(false);
      }
      return;
    }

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
      selectedPeople =
        previewPeople.length > 0 ? previewPeople : samplePeople(matchingPeople, roundCount);
    }

    let personIds = selectedPeople.map((p) => p.id);
    let livingPersonIds = selectedPeople.filter((p) => !p.deathDate).map((p) => p.id);
    let testRoundIndices: number[] | undefined;

    if (includeGeoTest) {
      const selectedIdSet = new Set(personIds);
      const testPerson =
        geoTestPerson && !selectedIdSet.has(geoTestPerson.id)
          ? geoTestPerson
          : pickGeoTestPerson(selectedIdSet);
      if (testPerson) {
        personIds = [testPerson.id, ...personIds];
        if (!testPerson.deathDate) {
          livingPersonIds = [testPerson.id, ...livingPersonIds];
        }
        testRoundIndices = [0];
      }
    }

    let queuedMusicTracks: MusicTrack[] | undefined;
    if (queueMusicAfterGeo) {
      const validQueued: MusicTrack[] = musicTracks
        .filter((t) => t.enabled && t.title.trim() && t.artist.trim())
        .map(({ enabled: _enabled, isCustom: _isCustom, ...rest }) => rest);
      if (validQueued.length === 0) {
        setCreateError(
          isSv
            ? 'Välj minst en låt till det efterföljande musikquizet, eller bocka ur rutan.'
            : 'Select at least one track for the follow-up music quiz, or uncheck the option.'
        );
        return;
      }
      queuedMusicTracks = validQueued;
    }

    setCreating(true);
    try {
      const res = await createLiveRoom({
        name: roomName.trim() || placeholderName,
        personIds,
        livingPersonIds,
        ...(testRoundIndices ? { testRoundIndices } : {}),
        roundDurationSeconds: roundSeconds,
        ...(queuedMusicTracks ? { queuedMusicTracks } : {}),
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
        <div style={{ maxWidth: '960px', margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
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
                <Tv size={16} />
              </span>
              <h1 className="serif-font" style={{ margin: 0, fontSize: isMobile ? '1rem' : '1.15rem', fontWeight: 900, color: 'var(--text-primary)' }}>
                {isSv ? 'LIVE CONTROL' : 'LIVE CONTROL'}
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

      <main style={{ maxWidth: '820px', margin: '0 auto', padding: isMobile ? '14px 12px' : '18px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <section
          style={{
            background: '#fff',
            border: '1.5px solid var(--border-color)',
            borderRadius: '18px',
            padding: isMobile ? '16px' : '18px 20px',
            boxShadow: 'var(--shadow-md)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Tv size={18} style={{ color: 'var(--accent-gold-dark)' }} />
            <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>
              {isSv ? 'Starta nytt Live-rum (Quizmaster)' : 'Host a New Live Room'}
            </h2>
          </div>

          {/* Quizläge: Frågebatteri (alla 6 typer) / Livslinjen / Musikquiz */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', background: 'var(--bg-subtle)', padding: '5px', borderRadius: '12px' }}>
            <button
              type="button"
              onClick={() => setQuizMode('pack')}
              style={{
                padding: '10px 8px',
                borderRadius: '9px',
                border: 'none',
                background: quizMode === 'pack' ? '#fff' : 'transparent',
                color: quizMode === 'pack' ? '#1e3a8a' : 'var(--text-secondary)',
                fontWeight: 800,
                fontSize: '0.84rem',
                boxShadow: quizMode === 'pack' ? 'var(--shadow-sm)' : 'none',
                cursor: 'pointer',
              }}
            >
              📚 {isSv ? 'Frågebatteri (Mix)' : 'Question Packs'}
            </button>
            <button
              type="button"
              onClick={() => setQuizMode('geo')}
              style={{
                padding: '10px 8px',
                borderRadius: '9px',
                border: 'none',
                background: quizMode === 'geo' ? '#fff' : 'transparent',
                color: quizMode === 'geo' ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: 800,
                fontSize: '0.84rem',
                boxShadow: quizMode === 'geo' ? 'var(--shadow-sm)' : 'none',
                cursor: 'pointer',
              }}
            >
              🗺️ {isSv ? 'Livslinjen' : 'Livslinjen'}
            </button>
            <button
              type="button"
              onClick={() => setQuizMode('music')}
              style={{
                padding: '10px 8px',
                borderRadius: '9px',
                border: 'none',
                background: quizMode === 'music' ? '#fff' : 'transparent',
                color: quizMode === 'music' ? '#6d28d9' : 'var(--text-secondary)',
                fontWeight: 800,
                fontSize: '0.84rem',
                boxShadow: quizMode === 'music' ? 'var(--shadow-sm)' : 'none',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <Music size={14} />
              {isSv ? 'Musikquiz' : 'Music Quiz'}
            </button>
          </div>

          {quizMode === 'pack' ? (
            <PackEditorSection
              allPeople={allPeople}
              lang={lang}
              presetPackId={presetPackId}
              creating={creating}
              onStartPackRoom={async (data: {
                name: string;
                items: LiveQuizItem[];
                extraSearchNames: string[];
              }) => {
                setCreateError(null);
                setCreating(true);
                try {
                  const res = await createLiveRoom({
                    name: data.name,
                    items: data.items,
                    extraSearchNames: data.extraSearchNames,
                  });
                  saveHostSession(res.code, res.hostToken, res.name);
                  onNavigate(`/live/${res.code}/host`);
                } catch (err) {
                  setCreateError(err instanceof Error ? err.message : isSv ? 'Kunde inte skapa rum.' : 'Failed to create room.');
                } finally {
                  setCreating(false);
                }
              }}
            />
          ) : (
            <>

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

          {quizMode === 'music' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <label style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--text-secondary)' }}>
                  {(() => {
                    const selectedCount = musicTracks.filter((t) => t.enabled).length;
                    return isSv
                      ? `Låtbibliotek · ${selectedCount} av ${musicTracks.length} valda`
                      : `Song Library · ${selectedCount} of ${musicTracks.length} selected`;
                  })()}
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setMusicTracks((prev) => prev.map((t) => ({ ...t, enabled: true })))}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '7px',
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#334155',
                      fontWeight: 700,
                      fontSize: '0.74rem',
                      cursor: 'pointer',
                    }}
                  >
                    {isSv ? 'Välj alla' : 'Select all'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMusicTracks((prev) => prev.map((t) => ({ ...t, enabled: false })))}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '7px',
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#64748b',
                      fontWeight: 700,
                      fontSize: '0.74rem',
                      cursor: 'pointer',
                    }}
                  >
                    {isSv ? 'Avmarkera' : 'Clear'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setMusicTracks((prev) => {
                        const copy = [...prev];
                        for (let i = copy.length - 1; i > 0; i--) {
                          const j = Math.floor(Math.random() * (i + 1));
                          [copy[i], copy[j]] = [copy[j]!, copy[i]!];
                        }
                        return copy;
                      })
                    }
                    style={{
                      padding: '4px 9px',
                      borderRadius: '7px',
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#334155',
                      fontWeight: 700,
                      fontSize: '0.74rem',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    <Shuffle size={12} />
                    {isSv ? 'Slumpa' : 'Shuffle'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const newId = `custom-${Date.now()}`;
                      setMusicTracks((prev) => [
                        ...prev,
                        {
                          id: newId,
                          title: '',
                          artist: '',
                          part1File: '',
                          part2File: '',
                          enabled: true,
                          isCustom: true,
                        },
                      ]);
                      setEditingTrackId(newId);
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '7px',
                      border: '1px solid #c4b5fd',
                      background: '#f5f3ff',
                      color: '#5b21b6',
                      fontWeight: 800,
                      fontSize: '0.74rem',
                      cursor: 'pointer',
                    }}
                  >
                    + {isSv ? 'Lägg till egen låt' : 'Add Custom Track'}
                  </button>
                </div>
              </div>
              {musicLoading && (
                <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  {isSv ? 'Laddar /music/tracks.json...' : 'Loading /music/tracks.json...'}
                </div>
              )}
              {(() => {
                const missingNames = musicTracks
                  .filter((tr) => tr.enabled)
                  .flatMap((tr) => {
                    const out: string[] = [];
                    const u1 = resolveMusicAudioUrl(tr.part1File);
                    const u2 = resolveMusicAudioUrl(tr.part2File);
                    if (u1 && missingAudioUrls[u1] && tr.part1File) out.push(tr.part1File);
                    if (u2 && missingAudioUrls[u2] && tr.part2File) out.push(tr.part2File);
                    return out;
                  });
                if (missingNames.length === 0) return null;
                return (
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: '9px',
                      background: '#fffbeb',
                      border: '1px solid #fcd34d',
                      color: '#92400e',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                    }}
                  >
                    ⚠️{' '}
                    {isSv
                      ? `Valda låtar saknar ljudfil på servern (${missingNames.join(', ')}). Avmarkera låten eller ladda via Lokal MP3.`
                      : `Selected tracks missing audio on server (${missingNames.join(', ')}). Uncheck the track or load via Local MP3.`}
                  </div>
                );
              })()}
              <div
                ref={musicDrag.setContainerEl}
                style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '360px', overflowY: 'auto' }}
              >
                {(() => {
                  let selectedSeq = 0;
                  return musicTracks.map((tr, idx) => {
                    const isTestTrack = Boolean(tr.enabled && tr.isTest);
                    if (tr.enabled && !tr.isTest) selectedSeq++;
                    const u1 = resolveMusicAudioUrl(tr.part1File);
                    const u2 = resolveMusicAudioUrl(tr.part2File);
                    const miss1 = Boolean(u1 && missingAudioUrls[u1]);
                    const miss2 = Boolean(u2 && missingAudioUrls[u2]);
                    const hasAudioIssue = miss1 || miss2 || !tr.part1File || !tr.part2File;
                    const isEditing = Boolean(tr.isCustom && (!tr.title.trim() || !tr.artist.trim())) || editingTrackId === tr.id;

                    return (
                      <div
                        key={tr.id + idx}
                        data-reorder-idx={idx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          background: !tr.enabled
                            ? '#f1f5f9'
                            : isTestTrack
                              ? '#fffbeb'
                              : miss1 || miss2
                                ? '#fffbeb'
                                : '#ffffff',
                          opacity: tr.enabled ? 1 : 0.65,
                          padding: '7px 10px',
                          borderRadius: '10px',
                          border: !tr.enabled
                            ? '1px solid #e2e8f0'
                            : isTestTrack
                              ? '1.5px solid #f59e0b'
                              : miss1 || miss2
                                ? '1px solid #f59e0b'
                                : '1px solid #cbd5e1',
                          ...musicDrag.getRowStyle(idx, musicTracks.length),
                        }}
                      >
                        {musicDrag.renderHandle(idx)}
                        <input
                          type="checkbox"
                          checked={tr.enabled}
                          onChange={(e) =>
                            setMusicTracks((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x))
                            )
                          }
                          style={{ width: '16px', height: '16px', accentColor: '#7c3aed', cursor: 'pointer', flexShrink: 0 }}
                        />

                        <span style={{ width: '24px', fontWeight: 800, fontSize: '0.76rem', color: !tr.enabled ? '#94a3b8' : isTestTrack ? '#b45309' : '#5b21b6', textAlign: 'center', flexShrink: 0 }}>
                          {!tr.enabled ? '—' : isTestTrack ? '🧪' : `#${selectedSeq}`}
                        </span>

                        {tr.imageUrl ? (
                          <img
                            src={tr.imageUrl}
                            alt={tr.artist}
                            style={{
                              width: '30px',
                              height: '30px',
                              borderRadius: '50%',
                              objectFit: 'cover',
                              objectPosition: 'center 20%',
                              border: '1px solid #cbd5e1',
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: '30px',
                              height: '30px',
                              borderRadius: '50%',
                              background: '#f5f3ff',
                              color: '#7c3aed',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <Music size={14} />
                          </div>
                        )}

                        {isEditing ? (
                          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr 78px 78px auto', gap: '5px', alignItems: 'center', minWidth: 0 }}>
                            <input
                              type="text"
                              value={tr.title}
                              onChange={(e) =>
                                setMusicTracks((prev) => prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))
                              }
                              placeholder={isSv ? 'Låttitel' : 'Title'}
                              style={{ padding: '4px 7px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.8rem', minWidth: 0 }}
                            />
                            <input
                              type="text"
                              value={tr.artist}
                              onChange={(e) =>
                                setMusicTracks((prev) => prev.map((x, i) => (i === idx ? { ...x, artist: e.target.value } : x)))
                              }
                              placeholder="Artist"
                              style={{ padding: '4px 7px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.8rem', minWidth: 0 }}
                            />
                            <input
                              type="text"
                              value={tr.part1File ?? ''}
                              onChange={(e) =>
                                setMusicTracks((prev) => prev.map((x, i) => (i === idx ? { ...x, part1File: e.target.value } : x)))
                              }
                              placeholder="1A.mp3"
                              style={{ padding: '4px 6px', borderRadius: '6px', border: miss1 ? '1.5px solid #dc2626' : '1px solid #cbd5e1', background: miss1 ? '#fef2f2' : '#fff', fontSize: '0.74rem', fontFamily: 'monospace', minWidth: 0 }}
                            />
                            <input
                              type="text"
                              value={tr.part2File ?? ''}
                              onChange={(e) =>
                                setMusicTracks((prev) => prev.map((x, i) => (i === idx ? { ...x, part2File: e.target.value } : x)))
                              }
                              placeholder="1B.mp3"
                              style={{ padding: '4px 6px', borderRadius: '6px', border: miss2 ? '1.5px solid #dc2626' : '1px solid #cbd5e1', background: miss2 ? '#fef2f2' : '#fff', fontSize: '0.74rem', fontFamily: 'monospace', minWidth: 0 }}
                            />
                            <button
                              type="button"
                              onClick={() => setEditingTrackId(null)}
                              title={isSv ? 'Klar' : 'Done'}
                              style={{ border: '1px solid #86efac', background: '#dcfce7', color: '#166534', borderRadius: '6px', padding: '4px 7px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                            >
                              <Check size={13} />
                            </button>
                          </div>
                        ) : (
                          <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                            <div style={{ minWidth: 0 }}>
                              <span style={{ fontWeight: 800, fontSize: '0.86rem', color: '#0f172a' }}>{tr.title}</span>
                              <span style={{ color: '#64748b', fontSize: '0.82rem', fontWeight: 600 }}> — {tr.artist}</span>
                            </div>
                            <span
                              style={{
                                fontSize: '0.7rem',
                                fontWeight: 800,
                                padding: '2px 7px',
                                borderRadius: '999px',
                                background: hasAudioIssue ? '#fef3c7' : '#dcfce7',
                                color: hasAudioIssue ? '#92400e' : '#166534',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {hasAudioIssue
                                ? isSv
                                  ? `⚠️ Saknar ${[miss1 || !tr.part1File ? tr.part1File || 'Intro' : '', miss2 || !tr.part2File ? tr.part2File || 'Refräng' : ''].filter(Boolean).join('/')}`
                                  : '⚠️ Missing MP3'
                                : `✓ ${tr.part1File} / ${tr.part2File}`}
                            </span>
                          </div>
                        )}

                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', flexShrink: 0 }}>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              setMusicTracks((prev) => {
                                if (idx === 0) return prev;
                                const copy = [...prev];
                                [copy[idx - 1], copy[idx]] = [copy[idx]!, copy[idx - 1]!];
                                return copy;
                              })
                            }
                            title={isSv ? 'Flytta upp' : 'Move up'}
                            style={{ border: '1px solid #e2e8f0', background: '#fff', color: idx === 0 ? '#cbd5e1' : '#475569', borderRadius: '6px', padding: '3px', cursor: idx === 0 ? 'default' : 'pointer', display: 'inline-flex' }}
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === musicTracks.length - 1}
                            onClick={() =>
                              setMusicTracks((prev) => {
                                if (idx === prev.length - 1) return prev;
                                const copy = [...prev];
                                [copy[idx], copy[idx + 1]] = [copy[idx + 1]!, copy[idx]!];
                                return copy;
                              })
                            }
                            title={isSv ? 'Flytta ner' : 'Move down'}
                            style={{ border: '1px solid #e2e8f0', background: '#fff', color: idx === musicTracks.length - 1 ? '#cbd5e1' : '#475569', borderRadius: '6px', padding: '3px', cursor: idx === musicTracks.length - 1 ? 'default' : 'pointer', display: 'inline-flex' }}
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={!tr.enabled}
                            onClick={() =>
                              setMusicTracks((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, isTest: x.isTest ? undefined : true } : x
                                )
                              )
                            }
                            title={isSv ? 'Markera som testlåt (0 riktiga poäng)' : 'Mark as test track (0 real points)'}
                            style={{
                              border: `1px solid ${tr.isTest && tr.enabled ? '#f59e0b' : '#e2e8f0'}`,
                              background: tr.isTest && tr.enabled ? '#fef3c7' : '#fff',
                              color: tr.isTest && tr.enabled ? '#92400e' : '#64748b',
                              borderRadius: '6px',
                              padding: '3px 6px',
                              fontSize: '0.7rem',
                              fontWeight: 800,
                              cursor: tr.enabled ? 'pointer' : 'default',
                              flexShrink: 0,
                            }}
                          >
                            🧪
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTrackId((cur) => (cur === tr.id ? null : tr.id))}
                            title={isSv ? 'Redigera' : 'Edit'}
                            style={{ border: '1px solid #e2e8f0', background: isEditing ? '#eff6ff' : '#fff', color: isEditing ? '#2563eb' : '#64748b', borderRadius: '6px', padding: '3px', cursor: 'pointer', display: 'inline-flex' }}
                          >
                            <Pencil size={13} />
                          </button>
                          {tr.isCustom && (
                            <button
                              type="button"
                              onClick={() => setMusicTracks((prev) => prev.filter((_, i) => i !== idx))}
                              style={{ border: 'none', background: 'transparent', color: '#dc2626', fontWeight: 900, cursor: 'pointer', padding: '2px 4px' }}
                              title={isSv ? 'Ta bort' : 'Remove'}
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          ) : (
            <>
              {/* Tid per fråga */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
              <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Clock size={14} />
                {isSv ? 'Tid per fråga' : 'Time per question'}
              </label>
              <span style={{ fontSize: '0.76rem', color: 'var(--accent-blue)', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                {Math.floor(roundSeconds / 60)}:{String(roundSeconds % 60).padStart(2, '0')} · ⚡ +{FIRST_SOLVE_BONUS} p {isSv ? 'först rätt' : 'fastest'}
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
              {ALLOWED_ROUND_SECONDS.map((sec) => {
                const active = roundSeconds === sec;
                return (
                  <button key={sec} type="button" onClick={() => setRoundSeconds(sec)} style={chipStyle(active)}>
                    {sec}s
                  </button>
                );
              })}
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', marginLeft: '4px' }}>
                <input
                  type="number"
                  min={MIN_ROUND_SECONDS}
                  max={MAX_ROUND_SECONDS}
                  step={5}
                  value={roundSeconds}
                  onChange={(e) => {
                    const n = parseInt(e.target.value, 10);
                    if (Number.isFinite(n)) {
                      setRoundSeconds(Math.min(MAX_ROUND_SECONDS, Math.max(MIN_ROUND_SECONDS, n)));
                    }
                  }}
                  aria-label={isSv ? 'Egen tid i sekunder' : 'Custom time in seconds'}
                  style={{
                    width: '78px',
                    padding: '6px 8px',
                    borderRadius: '9px',
                    border: '1.5px solid var(--border-color)',
                    fontSize: '0.86rem',
                    fontWeight: 800,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    textAlign: 'center',
                    outline: 'none',
                  }}
                />
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 700 }}>
                  {isSv ? `sek (${MIN_ROUND_SECONDS}–${MAX_ROUND_SECONDS})` : `sec (${MIN_ROUND_SECONDS}–${MAX_ROUND_SECONDS})`}
                </span>
              </div>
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px', borderRadius: '12px', background: '#faf6ed', border: '1px solid var(--border-color)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '10px' }}>
                <div>
                  <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {isSv ? 'Antal frågor' : 'Number of rounds'}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                    {ROUND_COUNT_OPTIONS.map((n) => (
                      <button key={n} type="button" onClick={() => setRoundCount(n)} style={chipStyle(roundCount === n)}>
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {isSv ? 'Personer' : 'Pool'}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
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
              </div>

              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  {isSv ? 'Svårighetsgrad' : 'Difficulty'}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {([
                    ['easy', isSv ? '🌱 Lätt' : '🌱 Easy'],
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

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', paddingTop: '2px' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: matchingPeople.length > 0 ? '#166534' : '#b91c1c' }}>
                  {isSv
                    ? `${matchingPeople.length} matchar · Urval: ${previewPeople.length} frågor`
                    : `${matchingPeople.length} match · Selected: ${previewPeople.length} rounds`}
                </div>
                {matchingPeople.length > 0 && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setPreviewPeople(samplePeople(matchingPeople, roundCount))}
                      style={{
                        padding: '4px 9px',
                        borderRadius: '7px',
                        border: '1px solid #cbd5e1',
                        background: '#fff',
                        color: '#334155',
                        fontWeight: 700,
                        fontSize: '0.74rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <Shuffle size={12} />
                      {isSv ? 'Slumpa nya' : 'Reshuffle'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowGeoPreview((v) => !v)}
                      style={{
                        padding: '4px 9px',
                        borderRadius: '7px',
                        border: `1px solid ${showGeoPreview ? 'var(--accent-blue)' : '#cbd5e1'}`,
                        background: showGeoPreview ? '#eff6ff' : '#fff',
                        color: showGeoPreview ? 'var(--accent-blue)' : '#334155',
                        fontWeight: 800,
                        fontSize: '0.74rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <Eye size={12} />
                      {isSv ? 'Förhandsgranska / byt ut' : 'Preview / swap'}
                      {showGeoPreview ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  </div>
                )}
              </div>

              {showGeoPreview && previewPeople.length > 0 && (
                <div
                  ref={geoPreviewDrag.setContainerEl}
                  style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '240px', overflowY: 'auto', paddingTop: '4px' }}
                >
                  {previewPeople.map((p, idx) => {
                    const pName = loc(p.name, lang, p.id);
                    const tierLabel =
                      p.tier === 'easy'
                        ? isSv ? '🌱 Lätt' : '🌱 Easy'
                        : p.tier === 'very_hard'
                          ? isSv ? '⚡ Mycket svår' : '⚡ Very hard'
                          : p.tier === 'hard'
                            ? isSv ? '🔥 Svår' : '🔥 Hard'
                            : '⭐ Standard';
                    const usedIds = new Set(previewPeople.map((x) => x.id));
                    const canSwap = matchingPeople.some((cand) => !usedIds.has(cand.id));
                    return (
                      <div
                        key={p.id}
                        data-reorder-idx={idx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          background: '#fff',
                          border: '1px solid #cbd5e1',
                          borderRadius: '9px',
                          padding: '5px 8px',
                          ...geoPreviewDrag.getRowStyle(idx, previewPeople.length),
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                          {geoPreviewDrag.renderHandle(idx)}
                          <span style={{ width: '22px', fontSize: '0.74rem', fontWeight: 800, color: 'var(--accent-blue)', textAlign: 'center', flexShrink: 0 }}>
                            #{idx + 1}
                          </span>
                          {p.image?.thumb ? (
                            <img
                              src={p.image.thumb}
                              alt={pName}
                              style={{ width: '28px', height: '28px', borderRadius: '50%', objectFit: 'cover', objectPosition: 'center 20%', flexShrink: 0 }}
                            />
                          ) : (
                            <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.8rem', flexShrink: 0 }}>
                              👤
                            </div>
                          )}
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 800, fontSize: '0.82rem', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {pName}
                            </div>
                            <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600 }}>
                              {p.birthDate.year}–{p.deathDate?.year ?? (isSv ? 'nu' : 'now')} · {tierLabel}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', flexShrink: 0 }}>
                          <button
                            type="button"
                            disabled={!canSwap}
                            onClick={() => {
                              setPreviewPeople((prev) => {
                                const used = new Set(prev.map((x) => x.id));
                                const candidates = matchingPeople.filter((cand) => !used.has(cand.id));
                                if (candidates.length === 0) return prev;
                                const pick = candidates[Math.floor(Math.random() * candidates.length)]!;
                                const next = [...prev];
                                next[idx] = pick;
                                return next;
                              });
                            }}
                            title={isSv ? 'Byt ut mot annan person' : 'Swap person'}
                            style={{ border: '1px solid #cbd5e1', background: '#fff', color: canSwap ? '#2563eb' : '#cbd5e1', borderRadius: '6px', padding: '3px 6px', cursor: canSwap ? 'pointer' : 'default', display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '0.7rem', fontWeight: 700 }}
                          >
                            <RefreshCw size={11} />
                            <span>{isSv ? 'Byt' : 'Swap'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              setPreviewPeople((prev) => {
                                if (idx === 0) return prev;
                                const copy = [...prev];
                                [copy[idx - 1], copy[idx]] = [copy[idx]!, copy[idx - 1]!];
                                return copy;
                              })
                            }
                            title={isSv ? 'Flytta upp' : 'Move up'}
                            style={{ border: '1px solid #e2e8f0', background: '#fff', color: idx === 0 ? '#cbd5e1' : '#475569', borderRadius: '6px', padding: '3px', cursor: idx === 0 ? 'default' : 'pointer', display: 'inline-flex' }}
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === previewPeople.length - 1}
                            onClick={() =>
                              setPreviewPeople((prev) => {
                                if (idx === prev.length - 1) return prev;
                                const copy = [...prev];
                                [copy[idx], copy[idx + 1]] = [copy[idx + 1]!, copy[idx]!];
                                return copy;
                              })
                            }
                            title={isSv ? 'Flytta ner' : 'Move down'}
                            style={{ border: '1px solid #e2e8f0', background: '#fff', color: idx === previewPeople.length - 1 ? '#cbd5e1' : '#475569', borderRadius: '6px', padding: '3px', cursor: idx === previewPeople.length - 1 ? 'default' : 'pointer', display: 'inline-flex' }}
                          >
                            <ArrowDown size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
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

              {quizError && <div style={{ fontSize: '0.8rem', color: '#991b1b', fontWeight: 600 }}>{quizError}</div>}

              {loadedQuiz && (
                <div style={{ padding: '8px 10px', borderRadius: '9px', background: '#f0fdf4', border: '1px solid #86efac', fontSize: '0.82rem', color: '#166534', fontWeight: 700 }}>
                  ✓ {loadedQuiz.name} · {loadedQuiz.personIds.length} {isSv ? 'frågor' : 'questions'}
                </div>
              )}
            </div>
          )}

          {/* Testfråga för Livslinjen */}
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '12px',
              background: '#fffbeb',
              border: `1.5px solid ${includeGeoTest ? '#f59e0b' : '#fde68a'}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer',
                fontSize: '0.84rem',
                fontWeight: 800,
                color: '#92400e',
                flex: 1,
                minWidth: '200px',
              }}
            >
              <input
                type="checkbox"
                checked={includeGeoTest}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIncludeGeoTest(checked);
                  if (checked && !geoTestPerson) {
                    const excludeIds = new Set(
                      (source === 'custom' && loadedQuiz ? loadedQuiz.personIds : previewPeople.map((p) => p.id))
                    );
                    setGeoTestPerson(pickGeoTestPerson(excludeIds));
                  }
                }}
                style={{ width: '16px', height: '16px', accentColor: '#d97706', cursor: 'pointer' }}
              />
              <span>
                🧪{' '}
                {isSv
                  ? 'Inled med en testfråga (övningsrunda utan poäng)'
                  : 'Start with a test question (practice round, 0 points)'}
              </span>
            </label>
            {includeGeoTest && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                {geoTestPerson && (
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#78350f' }}>
                    {loc(geoTestPerson.name, lang)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const excludeIds = new Set(
                      (source === 'custom' && loadedQuiz ? loadedQuiz.personIds : previewPeople.map((p) => p.id))
                    );
                    setGeoTestPerson(pickGeoTestPerson(excludeIds, geoTestPerson?.id));
                  }}
                  style={{
                    padding: '4px 9px',
                    borderRadius: '7px',
                    border: '1px solid #f59e0b',
                    background: '#fff',
                    color: '#92400e',
                    fontWeight: 800,
                    fontSize: '0.74rem',
                    cursor: 'pointer',
                  }}
                >
                  {isSv ? 'Byt' : 'Swap'}
                </button>
              </div>
            )}
          </div>

          {/* Valfritt: förvälj låtar till ett sammanhängande Musikquiz efter Livslinjen */}
          <div style={{ padding: '12px', borderRadius: '12px', background: '#f5f3ff', border: '1px solid #ddd6fe', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.84rem', fontWeight: 800, color: '#4c1d95' }}>
                <input
                  type="checkbox"
                  checked={queueMusicAfterGeo}
                  onChange={(e) => {
                    setQueueMusicAfterGeo(e.target.checked);
                    if (e.target.checked) setShowQueuedMusicList(true);
                  }}
                  style={{ width: '16px', height: '16px', accentColor: '#7c3aed', cursor: 'pointer' }}
                />
                <Music size={15} />
                <span>
                  {isSv
                    ? 'Fortsätt med Musikquiz efteråt (förvälj låtar)'
                    : 'Follow up with Music Quiz (pre-select tracks)'}
                </span>
              </label>
              {queueMusicAfterGeo && musicTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowQueuedMusicList((v) => !v)}
                  style={{
                    padding: '3px 9px',
                    borderRadius: '7px',
                    border: '1px solid #c4b5fd',
                    background: '#fff',
                    color: '#5b21b6',
                    fontWeight: 800,
                    fontSize: '0.74rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <span>
                    {musicTracks.filter((t) => t.enabled).length}/{musicTracks.length} {isSv ? 'valda' : 'selected'}
                  </span>
                  {showQueuedMusicList ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              )}
            </div>

            {queueMusicAfterGeo && (
              <>
                <div style={{ fontSize: '0.76rem', color: '#6d28d9' }}>
                  {isSv
                    ? 'Samma lag och poäng följer med (Livslinjen ger 16–30 p/fråga, Musikquiz max 20 p/låt). Du kan även justera låtarna i halvtid.'
                    : 'Same teams and scores carry over (Livslinjen awards 16–30 pts/round, Music Quiz max 20 pts/track). You can also tweak tracks at halftime.'}
                </div>

                {musicLoading ? (
                  <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                    {isSv ? 'Laddar /music/tracks.json...' : 'Loading /music/tracks.json...'}
                  </div>
                ) : (
                  showQueuedMusicList &&
                  musicTracks.length > 0 && (
                    <div style={{ background: '#fff', border: '1px solid #ddd6fe', borderRadius: '10px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setMusicTracks((prev) => prev.map((t) => ({ ...t, enabled: true })))}
                          style={{ padding: '4px 9px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontWeight: 700, fontSize: '0.74rem', cursor: 'pointer' }}
                        >
                          {isSv ? 'Välj alla' : 'Select all'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setMusicTracks((prev) => prev.map((t) => ({ ...t, enabled: false })))}
                          style={{ padding: '4px 9px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', color: '#64748b', fontWeight: 700, fontSize: '0.74rem', cursor: 'pointer' }}
                        >
                          {isSv ? 'Avmarkera' : 'Clear'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setMusicTracks((prev) => {
                              const copy = [...prev];
                              for (let i = copy.length - 1; i > 0; i--) {
                                const j = Math.floor(Math.random() * (i + 1));
                                [copy[i], copy[j]] = [copy[j]!, copy[i]!];
                              }
                              return copy;
                            })
                          }
                          style={{ padding: '4px 9px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontWeight: 700, fontSize: '0.74rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        >
                          <Shuffle size={12} />
                          {isSv ? 'Slumpa' : 'Shuffle'}
                        </button>
                      </div>

                      <div
                        ref={queuedMusicDrag.setContainerEl}
                        style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '240px', overflowY: 'auto' }}
                      >
                        {musicTracks.map((tr, idx) => {
                          const u1 = resolveMusicAudioUrl(tr.part1File);
                          const u2 = resolveMusicAudioUrl(tr.part2File);
                          const missingAudio = Boolean((u1 && missingAudioUrls[u1]) || (u2 && missingAudioUrls[u2]));
                          return (
                            <div
                              key={tr.id}
                              data-reorder-idx={idx}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '8px',
                                padding: '6px 8px',
                                borderRadius: '8px',
                                background: tr.enabled ? '#faf5ff' : '#f8fafc',
                                border: `1px solid ${tr.enabled ? '#ddd6fe' : '#e2e8f0'}`,
                                opacity: tr.enabled ? 1 : 0.65,
                                ...queuedMusicDrag.getRowStyle(idx, musicTracks.length),
                              }}
                            >
                              {queuedMusicDrag.renderHandle(idx)}
                              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1, cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={tr.enabled}
                                  onChange={(e) =>
                                    setMusicTracks((prev) =>
                                      prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x))
                                    )
                                  }
                                  style={{ width: '15px', height: '15px', accentColor: '#7c3aed', flexShrink: 0, cursor: 'pointer' }}
                                />
                                <span style={{ fontSize: '0.74rem', fontWeight: 800, color: tr.enabled && tr.isTest ? '#b45309' : '#7c3aed', width: '22px', flexShrink: 0 }}>
                                  {tr.enabled && tr.isTest ? '🧪' : `#${idx + 1}`}
                                </span>
                                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {tr.title}{' '}
                                  <span style={{ fontWeight: 500, color: '#64748b' }}>— {tr.artist}</span>
                                  {missingAudio && (
                                    <span style={{ marginLeft: '6px', fontSize: '0.7rem', fontWeight: 800, color: '#b91c1c' }}>
                                      ⚠ {isSv ? 'MP3 saknas' : 'MP3 missing'}
                                    </span>
                                  )}
                                </span>
                              </label>
                              <div style={{ display: 'flex', gap: '3px', flexShrink: 0 }}>
                                <button
                                  type="button"
                                  disabled={!tr.enabled}
                                  onClick={() =>
                                    setMusicTracks((prev) =>
                                      prev.map((x, i) =>
                                        i === idx ? { ...x, isTest: x.isTest ? undefined : true } : x
                                      )
                                    )
                                  }
                                  title={isSv ? 'Markera som testlåt (0 riktiga poäng)' : 'Mark as test track (0 real points)'}
                                  style={{
                                    padding: '3px 6px',
                                    borderRadius: '6px',
                                    border: `1px solid ${tr.isTest && tr.enabled ? '#f59e0b' : '#e2e8f0'}`,
                                    background: tr.isTest && tr.enabled ? '#fef3c7' : '#fff',
                                    color: tr.isTest && tr.enabled ? '#92400e' : '#64748b',
                                    fontSize: '0.7rem',
                                    fontWeight: 800,
                                    cursor: tr.enabled ? 'pointer' : 'default',
                                  }}
                                >
                                  🧪
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() =>
                                    setMusicTracks((prev) => {
                                      if (idx === 0) return prev;
                                      const copy = [...prev];
                                      [copy[idx - 1], copy[idx]] = [copy[idx]!, copy[idx - 1]!];
                                      return copy;
                                    })
                                  }
                                  style={{ padding: '3px 5px', borderRadius: '6px', border: '1px solid #e2e8f0', background: '#fff', color: '#475569', opacity: idx === 0 ? 0.35 : 1, cursor: idx === 0 ? 'not-allowed' : 'pointer' }}
                                >
                                  <ArrowUp size={12} />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === musicTracks.length - 1}
                                  onClick={() =>
                                    setMusicTracks((prev) => {
                                      if (idx === prev.length - 1) return prev;
                                      const copy = [...prev];
                                      [copy[idx], copy[idx + 1]] = [copy[idx + 1]!, copy[idx]!];
                                      return copy;
                                    })
                                  }
                                  style={{ padding: '3px 5px', borderRadius: '6px', border: '1px solid #e2e8f0', background: '#fff', color: '#475569', opacity: idx === musicTracks.length - 1 ? 0.35 : 1, cursor: idx === musicTracks.length - 1 ? 'not-allowed' : 'pointer' }}
                                >
                                  <ArrowDown size={12} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )
                )}
              </>
            )}
          </div>
            </>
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
            </>
          )}
        </section>

        {recentHostedRooms.length > 0 && (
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
              {isSv ? 'Dina senaste rum' : 'Your Recent Hosted Rooms'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {recentHostedRooms.slice(0, 6).map((r) => (
                <div
                  key={r.code}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color)',
                    background: '#faf6ed',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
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
                    <span style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {r.name}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/live/${r.code}/host`)}
                      style={{ padding: '5px 10px', borderRadius: '8px', border: 'none', background: 'var(--accent-blue)', color: '#fff', fontWeight: 700, fontSize: '0.78rem' }}
                    >
                      {isSv ? 'Quizmaster' : 'Host'}
                    </button>
                    <a
                      href={getLiveScreenUrl(r.code)}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ padding: '5px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: '#fff', color: 'var(--text-primary)', fontWeight: 700, fontSize: '0.78rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      <span>{isSv ? 'Storskärm' : 'Screen'}</span>
                      <ExternalLink size={12} />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
      {musicDrag.dragOverlay}
      {queuedMusicDrag.dragOverlay}
      {geoPreviewDrag.dragOverlay}
    </div>
  );
};
