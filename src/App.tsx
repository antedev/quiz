import React, { Suspense, lazy, useState, useEffect, useMemo, useRef } from 'react';
import { loc, type PeopleDataset, type Person, type Tier } from './types/person.ts';
import { PersonCard } from './components/PersonCard.tsx';
import { GeoGuesserView } from './components/GeoGuesserView.tsx';
import { Search, Shuffle, Users, ChevronDown, LayoutGrid, Clock, Compass, Pencil, SlidersHorizontal, Globe, X } from 'lucide-react';
import { fetchCustomQuiz, parseQuizIdFromPath, type CustomQuiz } from './engine/customQuiz.ts';
import { parseLiveRoute, type LiveRoute } from './engine/liveClient.ts';
import { parseNewYearRoute, type NewYearRoute } from './nyar/nyarClient.ts';
import { CENTURY_OPTIONS, yearInCentury } from './engine/filters.ts';
import { hydratePeopleDataset, type CompactPeopleDataset } from './engine/dataset.ts';
import { useIsMobile } from './hooks/useMediaQuery.ts';
import { MobileBottomNav } from './components/common/MobileBottomNav.tsx';
import { ModalShell } from './components/common/ModalShell.tsx';

const PersonModal = lazy(() =>
  import('./components/PersonModal.tsx').then((m) => ({ default: m.PersonModal }))
);
const ProfileModal = lazy(() =>
  import('./components/ProfileModal.tsx').then((m) => ({ default: m.ProfileModal }))
);
const TimelineView = lazy(() =>
  import('./components/TimelineView.tsx').then((m) => ({ default: m.TimelineView }))
);
const CustomQuizBuilder = lazy(() =>
  import('./components/customQuiz/CustomQuizBuilder.tsx').then((m) => ({ default: m.CustomQuizBuilder }))
);
const LiveApp = lazy(() =>
  import('./components/live/LiveApp.tsx').then((m) => ({ default: m.LiveApp }))
);
const NewYearApp = lazy(() =>
  import('./nyar/NewYearApp.tsx').then((m) => ({ default: m.NewYearApp }))
);

import { loadAppState, saveAppState } from './engine/sessionPersistence.ts';
import {
  loadProfileState,
  getActiveProfile,
  updateActiveProfile,
  createProfile,
  switchProfile,
  deleteProfile,
  recordRoundInState,
  recordMatchInState,
  importProfileData,
} from './engine/profileStore.ts';

const ARCHIVE_CENTURIES = [
  { labelSv: 'Alla epoker', labelEn: 'All eras', value: 'all' },
  ...CENTURY_OPTIONS.map((c) => ({ labelSv: c.label, labelEn: c.labelEn, value: c.value })),
];

export const App: React.FC = () => {
  const [initialApp] = useState(() => loadAppState());
  const [profileState, setProfileState] = useState(() => loadProfileState());
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);

  const activeProfile = useMemo(() => getActiveProfile(profileState), [profileState]);
  const solvedPersonIdsSet = useMemo(() => new Set(activeProfile.solvedPersonIds), [activeProfile.solvedPersonIds]);

  const [dataset, setDataset] = useState<PeopleDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lang, setLang] = useState<'sv' | 'en'>(() => initialApp.lang ?? 'sv');
  const langRef = useRef(lang);
  langRef.current = lang;
  const [viewMode, setViewMode] = useState<'geoguesser' | 'timeline' | 'cards'>(() => initialApp.viewMode ?? 'geoguesser');
  const [geoGuesserPersonId, setGeoGuesserPersonId] = useState<string | null>(null);

  // Egna quiz ("Skapa ditt eget quiz" + delade länkar /q/<id>)
  const [isQuizBuilderOpen, setIsQuizBuilderOpen] = useState(false);
  const [customQuizToPlay, setCustomQuizToPlay] = useState<{ quiz: CustomQuiz; startNonce: number } | null>(null);
  const [customQuizError, setCustomQuizError] = useState<string | null>(null);

  // Live Team Mode (/live, /live/<CODE>, /live/<CODE>/screen, /live/<CODE>/host)
  const [liveRoute, setLiveRoute] = useState<LiveRoute | null>(() =>
    typeof window !== 'undefined' ? parseLiveRoute(window.location.pathname, window.location.search) : null
  );

  // Nyårsquiz (/nyar, /nyar/tv, /nyar/admin)
  const [nyarRoute, setNyarRoute] = useState<NewYearRoute | null>(() =>
    typeof window !== 'undefined' ? parseNewYearRoute(window.location.pathname) : null
  );

  const navigateToNyar = (path: string) => {
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', path);
      setNyarRoute(parseNewYearRoute(window.location.pathname));
    }
  };

  const handleExitNyar = () => {
    setNyarRoute(null);
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/nyar')) {
      window.history.pushState(null, '', '/');
    }
  };

  const navigateToLive = (path: string) => {
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', path);
      setLiveRoute(parseLiveRoute(window.location.pathname, window.location.search));
    }
  };

  const handleExitLive = () => {
    setLiveRoute(null);
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/live')) {
      window.history.pushState(null, '', '/');
    }
  };

  // Känner av /nyar*, /q/<id> och /live* vid start och historiknavigering
  useEffect(() => {
    const handleUrl = () => {
      if (typeof window === 'undefined') return;
      const nyar = parseNewYearRoute(window.location.pathname);
      setNyarRoute(nyar);
      if (nyar) {
        setLiveRoute(null);
        return;
      }

      const live = parseLiveRoute(window.location.pathname, window.location.search);
      setLiveRoute(live);
      if (live) return;

      const qId = parseQuizIdFromPath(window.location.pathname);
      if (qId) {
        fetchCustomQuiz(qId)
          .then((quiz) => {
            setCustomQuizToPlay({ quiz, startNonce: Date.now() });
            setViewMode('geoguesser');
            setCustomQuizError(null);
          })
          .catch(() => {
            setCustomQuizError(langRef.current === 'sv' ? 'Kunde inte hitta quizet.' : 'Could not find the quiz.');
            if (window.location.pathname.startsWith('/q/')) {
              window.history.replaceState(null, '', '/');
            }
          });
      } else {
        setCustomQuizToPlay(null);
      }
    };
    handleUrl();
    window.addEventListener('popstate', handleUrl);
    return () => window.removeEventListener('popstate', handleUrl);
  }, []);

  const handlePlayCustomQuiz = async (quizId: string) => {
    try {
      const quiz = await fetchCustomQuiz(quizId);
      setCustomQuizToPlay({ quiz, startNonce: Date.now() });
      setViewMode('geoguesser');
      setCustomQuizError(null);
      if (typeof window !== 'undefined' && window.location.pathname !== `/q/${quiz.id}`) {
        window.history.pushState(null, '', `/q/${quiz.id}`);
      }
    } catch {
      setCustomQuizError(lang === 'sv' ? 'Kunde inte ladda quizet.' : 'Could not load the quiz.');
    }
  };

  const handleExitCustomQuiz = () => {
    setCustomQuizToPlay(null);
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/q/')) {
      window.history.replaceState(null, '', '/');
    }
  };

  useEffect(() => {
    saveAppState({ lang, viewMode });
  }, [lang, viewMode]);

  // Filter-tillstånd
  const [search, setSearch] = useState('');
  const [selectedCentury, setSelectedCentury] = useState('all');
  const [selectedTier, setSelectedTier] = useState<'all' | Tier>('all');
  const [onlySwedish, setOnlySwedish] = useState(false);
  const [onlyLiving, setOnlyLiving] = useState(false);
  const [onlySolved, setOnlySolved] = useState(false);
  const [sortBy, setSortBy] = useState<'fame' | 'birth_asc' | 'birth_desc' | 'name'>('fame');

  // Paginering / Hur många som visas i taget
  const [visibleCount, setVisibleCount] = useState(24);

  // Inspektions-modal
  const [inspectedPerson, setInspectedPerson] = useState<Person | null>(null);

  // Mobil-detektering för anpassad vy
  const isMobile = useIsMobile();
  const [isArchiveFiltersOpen, setIsArchiveFiltersOpen] = useState(false);

  const activeArchiveFilterCount =
    (selectedCentury !== 'all' ? 1 : 0) +
    (selectedTier !== 'all' ? 1 : 0) +
    (onlySwedish ? 1 : 0) +
    (onlyLiving ? 1 : 0) +
    (onlySolved ? 1 : 0) +
    (sortBy !== 'fame' ? 1 : 0);

  useEffect(() => {
    fetch('/data/people.json?v=4')
      .then((res) => {
        if (!res.ok) throw new Error(`Kunde inte läsa databasen (HTTP ${res.status})`);
        return res.json() as Promise<PeopleDataset | CompactPeopleDataset>;
      })
      .then((raw) => {
        setDataset(hydratePeopleDataset(raw));
        setLoading(false);
      })
      .catch((err) => {
        setError(String(err));
        setLoading(false);
      });
  }, []);

  const people = dataset?.people ?? [];

  // Filtrering & Sökning
  const filteredPeople = useMemo(() => {
    return people.filter((p) => {
      // Söksträng
      if (search.trim()) {
        const q = search.toLowerCase();
        const pName = loc(p.name, lang).toLowerCase();
        const pDesc = loc(p.description, lang).toLowerCase();
        const pBirthPlace = loc(p.birthPlace?.name, lang).toLowerCase();
        const pOcc = p.occupations.map((o) => loc(o.name, lang).toLowerCase()).join(' ');
        const pWorks = p.notableWorks.map((w) => loc(w.name, lang).toLowerCase()).join(' ');
        if (!pName.includes(q) && !pDesc.includes(q) && !pBirthPlace.includes(q) && !pOcc.includes(q) && !pWorks.includes(q)) {
          return false;
        }
      }

      // Sekelfilter
      if (selectedCentury !== 'all' && !yearInCentury(p.birthDate.year, selectedCentury)) {
        return false;
      }

      // Nivåfilter
      if (selectedTier !== 'all' && p.tier !== selectedTier) return false;

      // Svensk-filter
      if (onlySwedish && !p.swedish) return false;

      // Levande-filter
      if (onlyLiving && p.deathDate !== null) return false;

      // Lösta-filter
      if (onlySolved && !solvedPersonIdsSet.has(p.id)) return false;

      return true;
    });
  }, [people, search, selectedCentury, selectedTier, onlySwedish, onlyLiving, onlySolved, solvedPersonIdsSet, lang]);

  // Sortering
  const sortedPeople = useMemo(() => {
    const list = [...filteredPeople];
    if (sortBy === 'fame') {
      list.sort((a, b) => b.sitelinks - a.sitelinks);
    } else if (sortBy === 'birth_asc') {
      list.sort((a, b) => a.birthDate.year - b.birthDate.year);
    } else if (sortBy === 'birth_desc') {
      list.sort((a, b) => b.birthDate.year - a.birthDate.year);
    } else if (sortBy === 'name') {
      list.sort((a, b) => {
        const na = loc(a.name, lang);
        const nb = loc(b.name, lang);
        return na.localeCompare(nb, lang);
      });
    }
    return list;
  }, [filteredPeople, sortBy, lang]);

  // Slumpa ett kort
  const handleRandomCard = () => {
    if (!sortedPeople.length) return;
    const random = sortedPeople[Math.floor(Math.random() * sortedPeople.length)]!;
    setInspectedPerson(random);
  };

  const isSv = lang === 'sv';

  if (nyarRoute) {
    return (
      <Suspense fallback={null}>
        <NewYearApp
          route={nyarRoute}
          onNavigate={navigateToNyar}
          onExit={handleExitNyar}
        />
      </Suspense>
    );
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: '1rem' }}>
        <h2 className="serif-font" style={{ fontSize: '1.75rem', color: 'var(--accent-gold-dark)' }}>
          {isSv ? 'Laddar Wikidata-databasen...' : 'Loading Wikidata database...'}
        </h2>
        <p style={{ color: 'var(--text-secondary)' }}>
          {isSv ? 'Läser in 7 829 historiska personer...' : 'Loading 7,829 historical people...'}
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--accent-red)' }}>
        <h2>{isSv ? 'Ett fel uppstod vid inläsning' : 'An error occurred while loading'}</h2>
        <p>{error}</p>
      </div>
    );
  }

  if (liveRoute) {
    return (
      <Suspense fallback={null}>
        <LiveApp
          route={liveRoute}
          allPeople={people}
          lang={lang}
          onToggleLang={() => setLang((prev) => (prev === 'sv' ? 'en' : 'sv'))}
          onNavigate={navigateToLive}
          onExitLive={handleExitLive}
        />
      </Suspense>
    );
  }

  return (
    <div
      style={
        isMobile
          ? {
              height: '100%',
              maxHeight: '100dvh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              background: 'var(--bg-primary)',
            }
          : {
              minHeight: '100svh',
              height: viewMode === 'geoguesser' ? '100svh' : undefined,
              display: 'flex',
              flexDirection: 'column',
            }
      }
    >
      {/* Topp-header */}
      <header
        style={{
          background: '#fff',
          borderBottom: '1px solid var(--border-color)',
          padding: isMobile ? 'calc(6px + env(safe-area-inset-top, 0px)) 12px 6px' : '0.55rem 1.25rem',
          minHeight: isMobile ? '48px' : undefined,
          position: isMobile ? 'relative' : 'sticky',
          top: 0,
          zIndex: 100,
          flexShrink: 0,
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <div style={{ maxWidth: '1400px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'nowrap', gap: isMobile ? '8px' : '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '7px' : '9px', flexShrink: 0 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: isMobile ? '28px' : '32px',
                height: isMobile ? '28px' : '32px',
                borderRadius: '9px',
                background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                color: '#fff',
                fontSize: isMobile ? '0.9rem' : '1rem',
                boxShadow: '0 2px 6px rgba(37, 99, 235, 0.22)',
                flexShrink: 0,
              }}
            >
              {viewMode === 'geoguesser' ? '🧭' : viewMode === 'timeline' ? '⏳' : '🏛️'}
            </span>
            <h1
              className="serif-font"
              style={{
                margin: 0,
                fontSize: isMobile ? '1.02rem' : '1.22rem',
                fontWeight: 900,
                color: 'var(--text-primary)',
                letterSpacing: '0.03em',
                whiteSpace: 'nowrap',
              }}
            >
              LIVSLINJEN
            </h1>
          </div>

          {/* Visningsläge (endast desktop; på mobil finns bottennav), Skapa quiz (desktop), Profil & Språkväxlare */}
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '8px' : '0.6rem', flexWrap: 'nowrap', flexShrink: 0 }}>
            {/* Vy-väljare (Desktop) */}
            {!isMobile && (
              <div style={{ display: 'flex', border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden', background: '#fff' }}>
                <button
                  onClick={() => setViewMode('geoguesser')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '6px 12px',
                    background: viewMode === 'geoguesser' ? 'var(--accent-blue)' : '#fff',
                    color: viewMode === 'geoguesser' ? '#fff' : 'var(--text-secondary)',
                    border: 'none',
                    fontWeight: viewMode === 'geoguesser' ? 700 : 500,
                    fontSize: '0.84rem',
                  }}
                  title={isSv ? 'Spela' : 'Play'}
                >
                  <Compass size={14} />
                  <span>{isSv ? 'Spela' : 'Play'}</span>
                </button>
                <button
                  onClick={() => setViewMode('timeline')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '6px 12px',
                    background: viewMode === 'timeline' ? 'var(--accent-blue)' : '#fff',
                    color: viewMode === 'timeline' ? '#fff' : 'var(--text-secondary)',
                    border: 'none',
                    borderLeft: '1px solid var(--border-color)',
                    fontWeight: viewMode === 'timeline' ? 700 : 500,
                    fontSize: '0.84rem',
                  }}
                  title={isSv ? 'Tidslinje' : 'Timeline'}
                >
                  <Clock size={14} />
                  <span>{isSv ? 'Tidslinje' : 'Timeline'}</span>
                </button>
                <button
                  onClick={() => setViewMode('cards')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '6px 12px',
                    background: viewMode === 'cards' ? 'var(--accent-blue)' : '#fff',
                    color: viewMode === 'cards' ? '#fff' : 'var(--text-secondary)',
                    border: 'none',
                    borderLeft: '1px solid var(--border-color)',
                    fontWeight: viewMode === 'cards' ? 700 : 500,
                    fontSize: '0.84rem',
                  }}
                  title={isSv ? 'Uppslagsverk' : 'Archive'}
                >
                  <LayoutGrid size={14} />
                  <span>{isSv ? 'Uppslagsverk' : 'Archive'}</span>
                </button>
              </div>
            )}

            {!isMobile && viewMode !== 'geoguesser' && (
              <button
                onClick={handleRandomCard}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 11px',
                  borderRadius: '8px',
                  background: 'var(--accent-gold)',
                  color: '#fff',
                  border: 'none',
                  fontWeight: 700,
                  fontSize: '0.83rem',
                  boxShadow: '0 2px 5px rgba(197, 155, 39, 0.25)',
                }}
              >
                <Shuffle size={14} />
                {isSv ? 'Slumpa' : 'Random'}
              </button>
            )}

            {/* Skapa eget quiz (på mobil nås det i Spela-modalen) */}
            {!isMobile && (
              <button
                onClick={() => setIsQuizBuilderOpen(true)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 11px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: '#fff',
                  color: 'var(--text-primary)',
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                }}
                title={isSv ? 'Skapa ditt eget quiz' : 'Create your own quiz'}
              >
                <Pencil size={13} style={{ color: 'var(--accent-blue)' }} />
                <span>{isSv ? 'Skapa quiz' : 'Create quiz'}</span>
              </button>
            )}

            {/* Spelarprofil & Statistik-knapp */}
            <button
              onClick={() => setIsProfileModalOpen(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: isMobile ? '5px' : '6px',
                minHeight: isMobile ? '38px' : undefined,
                padding: isMobile ? '4px 10px' : '5px 10px',
                borderRadius: isMobile ? '10px' : '8px',
                border: '1px solid var(--border-color)',
                background: '#f8fafc',
                color: 'var(--text-primary)',
                fontWeight: 700,
                fontSize: isMobile ? '0.8rem' : '0.82rem',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
              title={isSv ? 'Öppna spelarprofil, poäng & samling' : 'Open player profile, scores & collection'}
            >
              <span style={{ fontSize: isMobile ? '0.95rem' : '1rem' }}>{activeProfile.avatar}</span>
              {!isMobile && (
                <span style={{ maxWidth: '100px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {activeProfile.name}
                </span>
              )}
              <span
                style={{
                  background: '#dcfce7',
                  color: '#166534',
                  padding: '2px 7px',
                  borderRadius: '999px',
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  whiteSpace: 'nowrap',
                }}
              >
                ✓ {activeProfile.solvedPersonIds.length}
              </span>
            </button>

            {/* Kompakt språkväxlare */}
            <button
              onClick={() => setLang((prev) => (prev === 'sv' ? 'en' : 'sv'))}
              style={{
                minHeight: isMobile ? '38px' : undefined,
                padding: isMobile ? '5px 10px' : '6px 10px',
                borderRadius: isMobile ? '10px' : '8px',
                border: '1px solid var(--border-color)',
                background: '#fff',
                color: 'var(--text-primary)',
                fontWeight: 700,
                fontSize: '0.78rem',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
              title={isSv ? 'Switch to English' : 'Byt till svenska'}
            >
              {isMobile ? <Globe size={14} style={{ color: 'var(--accent-blue)' }} /> : <span>{lang === 'sv' ? '🇸🇪' : '🇬🇧'}</span>}
              <span>{lang === 'sv' ? 'SV' : 'EN'}</span>
            </button>
          </div>
        </div>

        {/* Statistik-chips (döljs i GeoGuesser och på mobil för att ge maximal yta) */}
        {!isMobile && viewMode !== 'geoguesser' && (
          <div style={{ maxWidth: '1400px', margin: '0.6rem auto 0', display: 'flex', gap: '8px', flexWrap: 'wrap', fontSize: '0.76rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>{isSv ? 'I databasen:' : 'In database:'}</span>
            <span className="badge badge-ref">{isSv ? 'Totalt' : 'Total'}: {dataset?.counts.total}</span>
            <span className="badge badge-easy">🌱 {isSv ? 'Lätt' : 'Easy'}: {dataset?.counts.easy}</span>
            <span className="badge badge-guess">⭐ Standard: {dataset?.counts.standard}</span>
            <span className="badge badge-med">🔥 {isSv ? 'Svår' : 'Hard'}: {dataset?.counts.hard}</span>
            <span className="badge badge-ref">⚡ {isSv ? 'Mycket svår' : 'Very Hard'}: {dataset?.counts.very_hard}</span>
            <span className="badge badge-swedish">🇸🇪 {isSv ? 'Svenska' : 'Swedish'}: {dataset?.counts.swedish}</span>
            <span className="badge badge-living">❤️ {isSv ? 'Nu levande' : 'Living'}: {dataset?.counts.living}</span>
            <span className="badge badge-ref">🖼️ {isSv ? 'Med porträtt' : 'With portrait'}: {dataset?.counts.withImage}</span>
          </div>
        )}
      </header>

      {customQuizError && (
        <div
          style={{
            background: '#fef2f2',
            color: '#991b1b',
            borderBottom: '1px solid #fecaca',
            padding: '7px 16px',
            fontSize: '0.82rem',
            fontWeight: 700,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>⚠️ {customQuizError}</span>
          <button
            onClick={() => setCustomQuizError(null)}
            style={{ background: 'none', border: 'none', color: '#991b1b', cursor: 'pointer', fontWeight: 900 }}
          >
            ✕
          </button>
        </div>
      )}

      {viewMode === 'geoguesser' ? (
        <main style={{ flex: 1, minHeight: 0, width: '100%', position: 'relative', overflow: 'hidden' }}>
          <GeoGuesserView
            allPeople={people}
            lang={lang}
            initialPersonId={geoGuesserPersonId}
            onInitialPersonConsumed={() => setGeoGuesserPersonId(null)}
            solvedPersonIds={solvedPersonIdsSet}
            onRoundComplete={(round) => setProfileState((prev) => recordRoundInState(prev, round))}
            onMatchComplete={(match) => setProfileState((prev) => recordMatchInState(prev, match))}
            onInspectPerson={(person) => setInspectedPerson(person)}
            onOpenCustomQuiz={() => setIsQuizBuilderOpen(true)}
            customQuiz={customQuizToPlay}
            onExitCustomQuiz={handleExitCustomQuiz}
          />
        </main>
      ) : viewMode === 'timeline' ? (
        <main
          style={
            isMobile
              ? { flex: 1, minHeight: 0, width: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }
              : { maxWidth: '1400px', margin: '0 auto', padding: '1.5rem', flex: 1, width: '100%' }
          }
        >
          <Suspense
            fallback={
              <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                {isSv ? 'Laddar tidslinje...' : 'Loading timeline...'}
              </div>
            }
          >
            <TimelineView people={people} lang={lang} onInspect={(person) => setInspectedPerson(person)} />
          </Suspense>
        </main>
      ) : isMobile ? (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            overflowX: 'hidden',
            WebkitOverflowScrolling: 'touch',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Kompakt klistrig mobil-sök & filterrad */}
          <div
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 20,
              background: 'rgba(252, 249, 242, 0.96)',
              backdropFilter: 'blur(10px)',
              borderBottom: '1px solid var(--border-color)',
              padding: '8px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '7px',
            }}
          >
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                <Search
                  size={17}
                  style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  type="text"
                  placeholder={isSv ? 'Sök namn, yrke, ort...' : 'Search name, role, place...'}
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setVisibleCount(24);
                  }}
                  style={{
                    width: '100%',
                    minHeight: '44px',
                    padding: search ? '9px 40px 9px 36px' : '9px 12px 9px 36px',
                    borderRadius: '11px',
                    border: '1px solid var(--border-color)',
                    background: '#fff',
                    fontSize: '16px',
                    outline: 'none',
                  }}
                />
                {search && (
                  <button
                    type="button"
                    aria-label={isSv ? 'Rensa sökning' : 'Clear search'}
                    onClick={() => {
                      setSearch('');
                      setVisibleCount(24);
                    }}
                    style={{
                      position: 'absolute',
                      right: '2px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      width: '40px',
                      height: '40px',
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={17} />
                  </button>
                )}
              </div>

              <button
                type="button"
                aria-label={isSv ? 'Filter och sortering' : 'Filters and sort'}
                onClick={() => setIsArchiveFiltersOpen(true)}
                style={{
                  position: 'relative',
                  width: '44px',
                  height: '44px',
                  flexShrink: 0,
                  borderRadius: '11px',
                  border: activeArchiveFilterCount > 0 ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
                  background: activeArchiveFilterCount > 0 ? '#eff6ff' : '#fff',
                  color: activeArchiveFilterCount > 0 ? 'var(--accent-blue)' : 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <SlidersHorizontal size={18} />
                {activeArchiveFilterCount > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: '-5px',
                      right: '-5px',
                      minWidth: '18px',
                      height: '18px',
                      padding: '0 4px',
                      borderRadius: '999px',
                      background: 'var(--accent-blue)',
                      color: '#fff',
                      fontSize: '0.68rem',
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {activeArchiveFilterCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                aria-label={isSv ? 'Slumpa person' : 'Random person'}
                onClick={handleRandomCard}
                style={{
                  width: '44px',
                  height: '44px',
                  flexShrink: 0,
                  borderRadius: '11px',
                  border: 'none',
                  background: 'var(--accent-gold)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 2px 6px rgba(197, 155, 39, 0.3)',
                }}
              >
                <Shuffle size={18} />
              </button>
            </div>

            {/* Horisontella snabbfilter */}
            <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', alignItems: 'center', WebkitOverflowScrolling: 'touch' }}>
              <button
                type="button"
                onClick={() => setOnlySwedish(!onlySwedish)}
                style={{
                  minHeight: '36px',
                  padding: '5px 11px',
                  borderRadius: '999px',
                  border: onlySwedish ? '1.5px solid #137333' : '1px solid var(--border-color)',
                  background: onlySwedish ? '#e6f4ea' : '#fff',
                  color: onlySwedish ? '#137333' : 'var(--text-secondary)',
                  fontWeight: 700,
                  fontSize: '0.76rem',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                🇸🇪 {isSv ? 'Svenska' : 'Swedish'}
              </button>

              <button
                type="button"
                onClick={() => setOnlyLiving(!onlyLiving)}
                style={{
                  minHeight: '36px',
                  padding: '5px 11px',
                  borderRadius: '999px',
                  border: onlyLiving ? '1.5px solid #c5221f' : '1px solid var(--border-color)',
                  background: onlyLiving ? '#fce8e6' : '#fff',
                  color: onlyLiving ? '#c5221f' : 'var(--text-secondary)',
                  fontWeight: 700,
                  fontSize: '0.76rem',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                ❤️ {isSv ? 'Levande' : 'Living'}
              </button>

              <button
                type="button"
                onClick={() => setOnlySolved(!onlySolved)}
                style={{
                  minHeight: '36px',
                  padding: '5px 11px',
                  borderRadius: '999px',
                  border: onlySolved ? '1.5px solid #16a34a' : '1px solid var(--border-color)',
                  background: onlySolved ? '#dcfce7' : '#fff',
                  color: onlySolved ? '#166534' : 'var(--text-secondary)',
                  fontWeight: 700,
                  fontSize: '0.76rem',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                ✓ {isSv ? `Lösta (${solvedPersonIdsSet.size})` : `Solved (${solvedPersonIdsSet.size})`}
              </button>

              {ARCHIVE_CENTURIES.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => {
                    setSelectedCentury(c.value);
                    setVisibleCount(24);
                  }}
                  style={{
                    minHeight: '36px',
                    padding: '5px 11px',
                    borderRadius: '999px',
                    fontSize: '0.76rem',
                    fontWeight: selectedCentury === c.value ? 800 : 600,
                    background: selectedCentury === c.value ? 'var(--accent-blue)' : '#fff',
                    color: selectedCentury === c.value ? '#fff' : 'var(--text-secondary)',
                    border: selectedCentury === c.value ? '1px solid var(--accent-blue)' : '1px solid var(--border-color)',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  {isSv ? c.labelSv : c.labelEn}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.73rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              <span>
                {isSv ? `${sortedPeople.length.toLocaleString('sv-SE')} av ${people.length.toLocaleString('sv-SE')} personer` : `${sortedPeople.length} of ${people.length} people`}
              </span>
              {(search || activeArchiveFilterCount > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setSelectedCentury('all');
                    setSelectedTier('all');
                    setOnlySwedish(false);
                    setOnlyLiving(false);
                    setOnlySolved(false);
                    setSortBy('fame');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--accent-red)',
                    fontWeight: 700,
                    fontSize: '0.74rem',
                    padding: '2px 4px',
                  }}
                >
                  {isSv ? 'Rensa filter' : 'Clear filters'}
                </button>
              )}
            </div>
          </div>

          <main style={{ padding: '10px 12px 20px', width: '100%', flex: 1 }}>
            {sortedPeople.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-secondary)' }}>
                <Users size={44} style={{ color: 'var(--border-focus)', marginBottom: '0.75rem' }} />
                <h3 style={{ fontSize: '1.1rem', marginBottom: '0.4rem' }}>
                  {isSv ? 'Inga personer matchade dina filter' : 'No people matched your filters'}
                </h3>
                <p style={{ fontSize: '0.86rem' }}>
                  {isSv ? 'Prova att rensa sökningen eller välja ett annat sekel.' : 'Try clearing the search or picking another era.'}
                </p>
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: '10px',
                  }}
                >
                  {sortedPeople.slice(0, visibleCount).map((p) => (
                    <PersonCard
                      key={p.id}
                      person={p}
                      allPeople={people}
                      lang={lang}
                      isSolved={solvedPersonIdsSet.has(p.id)}
                      isMobile
                      onInspect={(person) => setInspectedPerson(person)}
                    />
                  ))}
                </div>

                {visibleCount < sortedPeople.length && (
                  <div style={{ display: 'flex', justifyContent: 'center', marginTop: '16px', marginBottom: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setVisibleCount((prev) => prev + 24)}
                      style={{
                        width: '100%',
                        minHeight: '46px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        padding: '10px 18px',
                        borderRadius: '12px',
                        border: '1px solid var(--border-focus)',
                        background: '#fff',
                        color: 'var(--text-primary)',
                        fontWeight: 700,
                        fontSize: '0.88rem',
                        boxShadow: 'var(--shadow-sm)',
                      }}
                    >
                      <ChevronDown size={16} />
                      {isSv
                        ? `Visa fler (${visibleCount} av ${sortedPeople.length})`
                        : `Show more (${visibleCount} of ${sortedPeople.length})`}
                    </button>
                  </div>
                )}
              </>
            )}
          </main>

          {/* Mobil filter- & sorteringsblad för Arkiv */}
          <ModalShell
            isOpen={isArchiveFiltersOpen}
            onClose={() => setIsArchiveFiltersOpen(false)}
            isMobile
            alignBottomOnMobile
            zIndex={3000}
            ariaLabel={isSv ? 'Filter & Sortering' : 'Filters & Sort'}
          >
            <div
              style={{
                padding: '8px 16px 12px',
                borderBottom: '1px solid var(--border-color)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
                {isSv ? 'Filter & Sortering' : 'Filters & Sort'}
              </h3>
              <button
                type="button"
                aria-label={isSv ? 'Stäng' : 'Close'}
                onClick={() => setIsArchiveFiltersOpen(false)}
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '50%',
                  border: 'none',
                  background: '#f1f5f9',
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '14px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                  {isSv ? 'Sortering' : 'Sort by'}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                  {(
                    [
                      { id: 'fame', label: isSv ? 'Kändisskap' : 'Fame' },
                      { id: 'birth_asc', label: isSv ? 'Äldst först' : 'Oldest first' },
                      { id: 'birth_desc', label: isSv ? 'Nyast först' : 'Newest first' },
                      { id: 'name', label: isSv ? 'Namn (A–Ö)' : 'Name (A–Z)' },
                    ] as const
                  ).map((opt) => {
                    const active = sortBy === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSortBy(opt.id)}
                        style={{
                          minHeight: '42px',
                          padding: '8px 10px',
                          borderRadius: '10px',
                          border: active ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
                          background: active ? '#eff6ff' : '#fff',
                          color: active ? 'var(--accent-blue)' : 'var(--text-primary)',
                          fontWeight: active ? 800 : 600,
                          fontSize: '0.82rem',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                  {isSv ? 'Nivå' : 'Tier'}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                  {(
                    [
                      { id: 'all' as const, label: isSv ? 'Alla nivåer' : 'All tiers' },
                      { id: 'easy' as const, label: isSv ? '🌱 Lätt' : '🌱 Easy' },
                      { id: 'standard' as const, label: '⭐ Standard' },
                      { id: 'hard' as const, label: isSv ? '🔥 Svår' : '🔥 Hard' },
                      { id: 'very_hard' as const, label: isSv ? '⚡ Mycket svår' : '⚡ Very Hard' },
                    ]
                  ).map((opt) => {
                    const active = selectedTier === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSelectedTier(opt.id)}
                        style={{
                          gridColumn: opt.id === 'all' ? '1 / -1' : undefined,
                          minHeight: '42px',
                          padding: '8px 10px',
                          borderRadius: '10px',
                          border: active ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
                          background: active ? '#eff6ff' : '#fff',
                          color: active ? 'var(--accent-blue)' : 'var(--text-primary)',
                          fontWeight: active ? 800 : 600,
                          fontSize: '0.82rem',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                  {isSv ? 'Epok' : 'Era'}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
                  {ARCHIVE_CENTURIES.map((c) => {
                    const active = selectedCentury === c.value;
                    return (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => {
                          setSelectedCentury(c.value);
                          setVisibleCount(24);
                        }}
                        style={{
                          minHeight: '38px',
                          padding: '6px 12px',
                          borderRadius: '999px',
                          border: active ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
                          background: active ? '#eff6ff' : '#fff',
                          color: active ? 'var(--accent-blue)' : 'var(--text-secondary)',
                          fontWeight: active ? 800 : 600,
                          fontSize: '0.78rem',
                        }}
                      >
                        {isSv ? c.labelSv : c.labelEn}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                  {isSv ? 'Snabbfilter' : 'Quick filters'}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setOnlySwedish(!onlySwedish)}
                    style={{
                      minHeight: '44px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: onlySwedish ? '1.5px solid #137333' : '1px solid var(--border-color)',
                      background: onlySwedish ? '#e6f4ea' : '#fff',
                      color: onlySwedish ? '#137333' : 'var(--text-primary)',
                      fontWeight: 700,
                      fontSize: '0.84rem',
                      textAlign: 'left',
                    }}
                  >
                    🇸🇪 {isSv ? 'Bara svenska personer' : 'Only Swedish figures'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnlyLiving(!onlyLiving)}
                    style={{
                      minHeight: '44px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: onlyLiving ? '1.5px solid #c5221f' : '1px solid var(--border-color)',
                      background: onlyLiving ? '#fce8e6' : '#fff',
                      color: onlyLiving ? '#c5221f' : 'var(--text-primary)',
                      fontWeight: 700,
                      fontSize: '0.84rem',
                      textAlign: 'left',
                    }}
                  >
                    ❤️ {isSv ? 'Bara nu levande' : 'Only living'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnlySolved(!onlySolved)}
                    style={{
                      minHeight: '44px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: onlySolved ? '1.5px solid #16a34a' : '1px solid var(--border-color)',
                      background: onlySolved ? '#dcfce7' : '#fff',
                      color: onlySolved ? '#166534' : 'var(--text-primary)',
                      fontWeight: 700,
                      fontSize: '0.84rem',
                      textAlign: 'left',
                    }}
                  >
                    ✓ {isSv ? `Lösta i GeoGuesser (${solvedPersonIdsSet.size})` : `Solved in GeoGuesser (${solvedPersonIdsSet.size})`}
                  </button>
                </div>
              </div>
            </div>

            <div
              style={{
                padding: '12px 16px calc(14px + env(safe-area-inset-bottom, 0px))',
                borderTop: '1px solid var(--border-color)',
                background: '#fcfaf6',
                display: 'flex',
                gap: '8px',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSelectedCentury('all');
                  setSelectedTier('all');
                  setOnlySwedish(false);
                  setOnlyLiving(false);
                  setOnlySolved(false);
                  setSortBy('fame');
                }}
                style={{
                  flex: 1,
                  minHeight: '46px',
                  borderRadius: '11px',
                  border: '1px solid var(--border-color)',
                  background: '#fff',
                  color: 'var(--text-secondary)',
                  fontWeight: 700,
                  fontSize: '0.85rem',
                }}
              >
                {isSv ? 'Rensa' : 'Reset'}
              </button>
              <button
                type="button"
                onClick={() => setIsArchiveFiltersOpen(false)}
                style={{
                  flex: 2,
                  minHeight: '46px',
                  borderRadius: '11px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: '0.88rem',
                }}
              >
                {isSv ? `Visa ${sortedPeople.length} personer` : `Show ${sortedPeople.length} people`}
              </button>
            </div>
          </ModalShell>
        </div>
      ) : (
        <>
          {/* Kontrollpanel (Sök & Filter) */}
          <div style={{ background: 'var(--bg-subtle)', borderBottom: '1px solid var(--border-color)', padding: '1rem 1.5rem' }}>
            <div style={{ maxWidth: '1400px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {/* Rad 1: Sökfält & Sortering */}
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: '1 1 300px' }}>
                  <Search size={18} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    placeholder={isSv ? 'Sök på namn, yrke, ort, land eller verk (t.ex. Da Vinci, fysiker, Paris, Mona Lisa)...' : 'Search name, occupation, place, works...'}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setVisibleCount(24);
                    }}
                    style={{
                      width: '100%',
                      padding: '9px 12px 9px 38px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      background: '#fff',
                      fontSize: '0.9rem',
                      outline: 'none',
                    }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', fontWeight: 600 }}>{isSv ? 'Sortera:' : 'Sort:'}</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as any)}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      background: '#fff',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="fame">{isSv ? 'Kändisskap (Wikidata-sitelinks)' : 'Fame (Sitelinks)'}</option>
                    <option value="birth_asc">{isSv ? 'Födelseår (äldst först)' : 'Birth year (oldest first)'}</option>
                    <option value="birth_desc">{isSv ? 'Födelseår (nyast först)' : 'Birth year (newest first)'}</option>
                    <option value="name">{isSv ? 'Namn (A–Ö)' : 'Name (A–Z)'}</option>
                  </select>
                </div>
              </div>

              {/* Rad 2: Sekelflikar */}
              <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
                {ARCHIVE_CENTURIES.map((c) => (
                  <button
                    key={c.value}
                    onClick={() => {
                      setSelectedCentury(c.value);
                      setVisibleCount(24);
                    }}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '20px',
                      fontSize: '0.8rem',
                      fontWeight: selectedCentury === c.value ? 700 : 500,
                      background: selectedCentury === c.value ? 'var(--accent-blue)' : '#fff',
                      color: selectedCentury === c.value ? '#fff' : 'var(--text-secondary)',
                      border: '1px solid var(--border-color)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {isSv ? c.labelSv : c.labelEn}
                  </button>
                ))}
              </div>

              {/* Rad 3: Snabbfilter (Nivå, Svensk, Levande, Lösta) */}
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', fontSize: '0.82rem' }}>
                <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>{isSv ? 'Filter:' : 'Filters:'}</span>

                {/* Nivå */}
                <button
                  onClick={() =>
                    setSelectedTier(
                      selectedTier === 'all'
                        ? 'easy'
                        : selectedTier === 'easy'
                        ? 'standard'
                        : selectedTier === 'standard'
                        ? 'hard'
                        : selectedTier === 'hard'
                        ? 'very_hard'
                        : 'all'
                    )
                  }
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color)',
                    background: selectedTier === 'all' ? '#fff' : 'var(--tag-bg)',
                    fontWeight: 600,
                  }}
                >
                  {selectedTier === 'all'
                    ? (isSv ? 'Alla nivåer' : 'All tiers')
                    : selectedTier === 'easy'
                    ? (isSv ? '🌱 Bara Lätt' : '🌱 Only Easy')
                    : selectedTier === 'standard'
                    ? (isSv ? '⭐ Bara Standard' : '⭐ Only Standard')
                    : selectedTier === 'hard'
                    ? (isSv ? '🔥 Bara Svår' : '🔥 Only Hard')
                    : (isSv ? '⚡ Bara Mycket svår' : '⚡ Only Very Hard')}
                </button>

                {/* Svensk */}
                <button
                  onClick={() => setOnlySwedish(!onlySwedish)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: onlySwedish ? '1px solid #137333' : '1px solid var(--border-color)',
                    background: onlySwedish ? '#e6f4ea' : '#fff',
                    color: onlySwedish ? '#137333' : 'inherit',
                    fontWeight: 600,
                  }}
                >
                  🇸🇪 {isSv ? 'Bara svenska personer' : 'Only Swedish'}
                </button>

                {/* Levande */}
                <button
                  onClick={() => setOnlyLiving(!onlyLiving)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: onlyLiving ? '1px solid #c5221f' : '1px solid var(--border-color)',
                    background: onlyLiving ? '#fce8e6' : '#fff',
                    color: onlyLiving ? '#c5221f' : 'inherit',
                    fontWeight: 600,
                  }}
                >
                  ❤️ {isSv ? 'Bara nu levande' : 'Only living'}
                </button>

                {/* Upptäckta / Lösta i GeoGuesser */}
                <button
                  onClick={() => setOnlySolved(!onlySolved)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: onlySolved ? '1px solid #16a34a' : '1px solid var(--border-color)',
                    background: onlySolved ? '#dcfce7' : '#fff',
                    color: onlySolved ? '#166534' : 'inherit',
                    fontWeight: 600,
                  }}
                >
                  ✓ {isSv ? `Lösta i GeoGuesser (${solvedPersonIdsSet.size})` : `Solved (${solvedPersonIdsSet.size})`}
                </button>

                {/* Återställ-knapp */}
                {(search || selectedCentury !== 'all' || selectedTier !== 'all' || onlySwedish || onlyLiving || onlySolved) && (
                  <button
                    onClick={() => {
                      setSearch('');
                      setSelectedCentury('all');
                      setSelectedTier('all');
                      setOnlySwedish(false);
                      setOnlyLiving(false);
                      setOnlySolved(false);
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      background: 'none',
                      color: 'var(--accent-red)',
                      fontWeight: 600,
                      textDecoration: 'underline',
                    }}
                  >
                    {isSv ? 'Rensa filter' : 'Clear filters'}
                  </button>
                )}

                <div style={{ marginLeft: 'auto', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {isSv ? `Visar ${sortedPeople.length} av ${people.length} personer` : `Showing ${sortedPeople.length} of ${people.length} people`}
                </div>
              </div>
            </div>
          </div>

          {/* Huvudinnehåll: Kort-rutnät */}
          <main style={{ maxWidth: '1400px', margin: '0 auto', padding: '1.5rem', flex: 1, width: '100%' }}>
        {sortedPeople.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '4rem 1rem', color: 'var(--text-secondary)' }}>
            <Users size={48} style={{ color: 'var(--border-focus)', marginBottom: '1rem' }} />
            <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>
              {isSv ? 'Inga personer matchade dina filter' : 'No people matched your filters'}
            </h3>
            <p>
              {isSv
                ? 'Prova att rensa sökningen eller välja ett annat sekel.'
                : 'Try clearing the search or picking another era.'}
            </p>
          </div>
        ) : (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                gap: '1.25rem',
              }}
            >
              {sortedPeople.slice(0, visibleCount).map((p) => (
                <PersonCard
                  key={p.id}
                  person={p}
                  allPeople={people}
                  lang={lang}
                  isSolved={solvedPersonIdsSet.has(p.id)}
                  onInspect={(person) => setInspectedPerson(person)}
                />
              ))}
            </div>

            {/* "Visa fler"-knapp */}
            {visibleCount < sortedPeople.length && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: '2.5rem', marginBottom: '2rem' }}>
                <button
                  onClick={() => setVisibleCount((prev) => prev + 24)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '10px 24px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-focus)',
                    background: '#fff',
                    color: 'var(--text-primary)',
                    fontWeight: 700,
                    fontSize: '0.9rem',
                    boxShadow: 'var(--shadow-sm)',
                  }}
                >
                  <ChevronDown size={16} />
                  {isSv
                    ? `Visa fler personer (${visibleCount} av ${sortedPeople.length})`
                    : `Show more (${visibleCount} of ${sortedPeople.length})`}
                </button>
              </div>
            )}
          </>
        )}
      </main>
    </>
  )}

      {/* Modal för spelarprofil, poäng & samling */}
      {isProfileModalOpen && (
        <Suspense fallback={null}>
          <ProfileModal
            isOpen={isProfileModalOpen}
            onClose={() => setIsProfileModalOpen(false)}
            profileState={profileState}
            allPeople={people}
            lang={lang}
            onUpdateProfile={(updates) => setProfileState((prev) => updateActiveProfile(prev, updates))}
            onCreateProfile={(name, avatar) => setProfileState((prev) => createProfile(prev, name, avatar))}
            onSwitchProfile={(id) => setProfileState((prev) => switchProfile(prev, id))}
            onDeleteProfile={(id) => setProfileState((prev) => deleteProfile(prev, id))}
            onImportProfile={(jsonStr) => {
              const next = importProfileData(profileState, jsonStr);
              if (next) {
                setProfileState(next);
                return true;
              }
              return false;
            }}
            onInspectPerson={(person) => {
              setIsProfileModalOpen(false);
              setInspectedPerson(person);
            }}
          />
        </Suspense>
      )}

      {/* Modal för detaljgranskning */}
      {inspectedPerson && (
        <Suspense fallback={null}>
          <PersonModal
            person={inspectedPerson}
            allPeople={people}
            lang={lang}
            onClose={() => setInspectedPerson(null)}
            onPlayGeoGuesser={(person) => {
              setGeoGuesserPersonId(person.id);
              setViewMode('geoguesser');
            }}
          />
        </Suspense>
      )}

      {/* Modal för att skapa eget quiz */}
      {isQuizBuilderOpen && (
        <Suspense fallback={null}>
          <CustomQuizBuilder
            isOpen={isQuizBuilderOpen}
            onClose={() => setIsQuizBuilderOpen(false)}
            allPeople={people}
            lang={lang}
            onPlayQuiz={(quizId) => handlePlayCustomQuiz(quizId)}
            onHostLiveQuiz={(quizId) => {
              setIsQuizBuilderOpen(false);
              navigateToLive(`/live/control?quiz=${encodeURIComponent(quizId)}`);
            }}
          />
        </Suspense>
      )}

      {/* Footer (visas på desktop i kortvy och tidslinje, men döljs i GeoGuesser och på mobil) */}
      {!isMobile && viewMode !== 'geoguesser' && (
        <footer style={{ background: '#fff', borderTop: '1px solid var(--border-color)', padding: '1.5rem', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          <p>
            {isSv ? (
              <>
                Data från <a href="https://www.wikidata.org" target="_blank" rel="noreferrer" style={{ color: 'var(--text-secondary)' }}>Wikidata</a> (CC0 Public Domain).
                Bilder från Wikimedia Commons (se licens på respektive kort).
              </>
            ) : (
              <>
                Data from <a href="https://www.wikidata.org" target="_blank" rel="noreferrer" style={{ color: 'var(--text-secondary)' }}>Wikidata</a> (CC0 Public Domain).
                Images from Wikimedia Commons (see license on each card).
              </>
            )}
          </p>
        </footer>
      )}

      {isMobile && (
        <MobileBottomNav
          viewMode={viewMode}
          lang={lang}
          onChangeView={(mode) => setViewMode(mode)}
        />
      )}
    </div>
  );
};
