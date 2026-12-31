import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Maximize2,
  Minimize2,
  Pause,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { loc, QUIZ_CATEGORIES, type Lang, type Person } from '../../types/person.ts';
import { FIRST_SOLVE_BONUS, type LiveActivityEvent } from '../../../shared/liveRoom.ts';
import { resolveSpotifyTrackUrl } from '../../../shared/musicQuiz.ts';
import { generateQrDataUrl, getLiveHubUrl, getLiveJoinUrl } from '../../engine/liveClient.ts';
import { createLiveAudio } from '../../engine/liveAudio.ts';
import { getPersonWikipediaSummary } from '../../engine/wikipedia.ts';
import { useLiveCountdown, useLiveRoom } from '../../hooks/useLiveRoom.ts';
import { useMusicDocumentTitle } from '../../hooks/useDocumentTitle.ts';
import { JourneyMap, type TeamGhostGuessPin } from '../geoguesser/JourneyMap.tsx';
import { MusicBigScreenPanel } from './MusicBigScreenPanel.tsx';
import { IntroBigScreenPanel } from './IntroBigScreenPanel.tsx';
import { ConfidenceBigScreenPanel } from './ConfidenceBigScreenPanel.tsx';
import { PortraitBigScreenPanel } from './PortraitBigScreenPanel.tsx';
import { MatchBigScreenPanel } from './MatchBigScreenPanel.tsx';
import { TrueFalseBigScreenPanel } from './TrueFalseBigScreenPanel.tsx';
import { TestQuestionBanner } from './TestQuestionBanner.tsx';
import { CountdownEdgePulse } from './CountdownEdgePulse.tsx';

interface LiveBigScreenViewProps {
  code: string;
  peopleById: Map<string, Person>;
  lang: Lang;
  onToggleLang: () => void;
}

const EMPTY_WRONG_GUESSES: Person[] = [];
const NOOP = () => {};

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function formatSolveDuration(ms: number | null): string {
  if (ms === null || ms < 0) return '—';
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatClueLabel(clue: string | undefined, isSv: boolean): string {
  switch (clue) {
    case 'profile':
      return isSv ? 'Profil' : 'Profile';
    case 'occupation':
      return isSv ? 'Yrke' : 'Occupation';
    case 'initials':
      return isSv ? 'Initialer' : 'Initials';
    case 'wikiSummary':
      return 'Wikipedia';
    case 'portrait':
      return isSv ? 'Porträtt' : 'Portrait';
    default:
      return isSv ? 'ledtråd' : 'clue';
  }
}

function formatElapsedTimestamp(elapsedMs: number | undefined): string {
  if (elapsedMs === undefined || !Number.isFinite(elapsedMs)) return '0:00';
  return formatTime(Math.floor(Math.max(0, elapsedMs) / 1000));
}

function formatPopoutText(ev: LiveActivityEvent, isSv: boolean): string {
  if (ev.type === 'clue') return `🔍 ${formatClueLabel(ev.detail, isSv)}`;
  if (ev.type === 'wrong_guess') return isSv ? '❌ Fel gissning!' : '❌ Wrong guess!';
  if (ev.type === 'solved') return isSv ? '✅ Klar!' : '✅ Solved!';
  if (ev.type === 'surrendered') return isSv ? '🏳️ Gav upp' : '🏳️ Gave up';
  return '';
}

function formatFeedText(ev: LiveActivityEvent, isSv: boolean): string {
  if (ev.type === 'clue') {
    const label = formatClueLabel(ev.detail, isSv);
    return isSv ? `öppnade ${label}` : `unlocked ${label}`;
  }
  if (ev.type === 'wrong_guess') return isSv ? 'gissade fel' : 'guessed wrong';
  if (ev.type === 'solved') return isSv ? 'löste frågan!' : 'solved it!';
  if (ev.type === 'surrendered') return isSv ? 'gav upp' : 'gave up';
  return '';
}

export const LiveBigScreenView: React.FC<LiveBigScreenViewProps> = ({
  code,
  peopleById,
  lang,
  onToggleLang,
}) => {
  const isSv = lang === 'sv';
  const { snapshot, status, error, clockOffsetMs } = useLiveRoom(code, 'screen');
  useMusicDocumentTitle(snapshot?.mode === 'music');
  const {
    remainingSeconds,
    isPaused,
    autoEndSeconds,
    isReadyCountdown,
    readyCountdownSeconds,
  } = useLiveCountdown(snapshot, clockOffsetMs);

  const [qrUrl, setQrUrl] = useState<string>('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [wikiBlurb, setWikiBlurb] = useState<string | null>(null);
  const [failedImgId, setFailedImgId] = useState<string | null>(null);

  const audioRef = useRef<ReturnType<typeof createLiveAudio> | null>(null);
  if (!audioRef.current) {
    audioRef.current = createLiveAudio();
  }
  const [isMuted, setIsMuted] = useState(() => audioRef.current?.isMuted() ?? false);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const prevSnapshotRef = useRef<typeof snapshot>(null);
  const lastTickSecRef = useRef<number | null>(null);
  const lastReadySecRef = useRef<number | null>(null);
  const wasReadyRef = useRef<boolean>(false);
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const popoutTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const [activePopouts, setActivePopouts] = useState<
    Record<string, { eventId: string; text: string; type: LiveActivityEvent['type'] }>
  >({});

  const joinUrl = useMemo(() => getLiveJoinUrl(code), [code]);
  const hubDisplayUrl = useMemo(() => {
    try {
      const u = new URL(getLiveHubUrl());
      return `${u.host}${u.pathname}`;
    } catch {
      return '/live';
    }
  }, []);

  useEffect(() => {
    generateQrDataUrl(joinUrl)
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [joinUrl]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Ljud-signaler vid state-övergångar
  useEffect(() => {
    if (!snapshot) return;
    const prev = prevSnapshotRef.current;
    const audio = audioRef.current;

    if (prev && audio) {
      if (snapshot.teams.length > prev.teams.length && snapshot.phase === 'lobby') {
        audio.playTeamJoin();
      }
      if (snapshot.phase === 'question' && prev.phase === 'question') {
        const newlySolved = snapshot.teams.some((t) => {
          const old = prev.teams.find((pt) => pt.id === t.id);
          return t.currentStatus === 'solved' && old && old.currentStatus !== 'solved';
        });
        if (newlySolved) audio.playTeamSolved();
      }
      if (snapshot.phase === 'reveal' && prev.phase === 'question') {
        audio.playRoundEnd();
      }
      if (
        snapshot.phase === 'true_false' &&
        snapshot.activeTrueFalseRound?.status === 'revealed' &&
        prev.activeTrueFalseRound?.status !== 'revealed'
      ) {
        audio.playRoundEnd();
      }
      if (snapshot.phase === 'leaderboard' && prev.phase !== 'leaderboard') {
        audio.playLeaderboardReveal();
      }
      if (snapshot.phase === 'finished' && prev.phase !== 'finished') {
        audio.playPodiumFanfare();
      }
      setAudioBlocked(audio.isBlocked() && !audio.isMuted());
    }

    if (snapshot.phase !== 'question') {
      lastTickSecRef.current = null;
    }

    prevSnapshotRef.current = snapshot;
  }, [snapshot]);

  // 3-2-1 startnedräkning: tick + startsignal när ridån lyfter
  useEffect(() => {
    if (!snapshot || snapshot.phase !== 'question' || isPaused) {
      lastReadySecRef.current = null;
      wasReadyRef.current = false;
      return;
    }
    if (isReadyCountdown) {
      wasReadyRef.current = true;
      if (readyCountdownSeconds > 0 && lastReadySecRef.current !== readyCountdownSeconds) {
        lastReadySecRef.current = readyCountdownSeconds;
        audioRef.current?.playCountdownTick(readyCountdownSeconds);
      }
    } else if (wasReadyRef.current) {
      wasReadyRef.current = false;
      lastReadySecRef.current = null;
      audioRef.current?.playRoundStart();
    }
  }, [snapshot?.phase, isPaused, isReadyCountdown, readyCountdownSeconds]);

  // Nedräknings-tick sista 10 sekunderna
  useEffect(() => {
    if (!snapshot || snapshot.phase !== 'question' || isPaused || isReadyCountdown) return;
    if (remainingSeconds > 0 && remainingSeconds <= 10 && lastTickSecRef.current !== remainingSeconds) {
      lastTickSecRef.current = remainingSeconds;
      audioRef.current?.playCountdownTick(remainingSeconds);
    }
  }, [snapshot, isPaused, isReadyCountdown, remainingSeconds]);

  const currentPerson = snapshot?.currentPersonId ? peopleById.get(snapshot.currentPersonId) ?? null : null;

  // Hämta Wikipedia-sammanfattning för Reveal-panelen
  useEffect(() => {
    if (!currentPerson || snapshot?.phase !== 'reveal') {
      setWikiBlurb(null);
      return;
    }
    let cancelled = false;
    getPersonWikipediaSummary(currentPerson, lang)
      .then((res) => {
        if (!cancelled) setWikiBlurb(res?.raw ?? null);
      })
      .catch(() => {
        if (!cancelled) setWikiBlurb(null);
      });
    return () => {
      cancelled = true;
    };
  }, [currentPerson, snapshot?.phase, lang]);

  // Rensa pop-out-timers vid unmount
  useEffect(() => {
    return () => {
      for (const t of popoutTimersRef.current.values()) clearTimeout(t);
      popoutTimersRef.current.clear();
    };
  }, []);

  // Upptäck nya händelser i screenActivityFeed för pop-out-animation från laget
  useEffect(() => {
    if (!snapshot || snapshot.phase !== 'question') {
      seenEventIdsRef.current.clear();
      setActivePopouts({});
      return;
    }
    const feed = snapshot.screenActivityFeed ?? [];
    for (const ev of [...feed].reverse()) {
      if (seenEventIdsRef.current.has(ev.id)) continue;
      seenEventIdsRef.current.add(ev.id);
      const text = formatPopoutText(ev, isSv);
      if (!text) continue;
      setActivePopouts((prev) => ({
        ...prev,
        [ev.teamId]: { eventId: ev.id, text, type: ev.type },
      }));
      const prevTimer = popoutTimersRef.current.get(ev.teamId);
      if (prevTimer) clearTimeout(prevTimer);
      const timer = setTimeout(() => {
        setActivePopouts((prev) => {
          if (prev[ev.teamId]?.eventId !== ev.id) return prev;
          const next = { ...prev };
          delete next[ev.teamId];
          return next;
        });
        popoutTimersRef.current.delete(ev.teamId);
      }, 3600);
      popoutTimersRef.current.set(ev.teamId, timer);
    }
  }, [snapshot?.phase, snapshot?.roundIndex, snapshot?.screenActivityFeed, isSv]);

  // Samla anonyma live-spökgissningar under aktiv fråga
  const liveAnonymousGhosts: TeamGhostGuessPin[] = useMemo(() => {
    if (!snapshot || snapshot.phase !== 'question' || !snapshot.screenLiveGhosts) return [];
    const pins: TeamGhostGuessPin[] = [];
    for (const g of snapshot.screenLiveGhosts) {
      const p = peopleById.get(g.personId);
      if (p) {
        pins.push({
          person: p,
          teamName: g.teamName,
          teamColor: g.teamColor,
        });
      }
    }
    return pins;
  }, [snapshot, peopleById]);

  // Samla alla lags spökgissningar för Reveal-kartan
  const teamGhostGuesses: TeamGhostGuessPin[] = useMemo(() => {
    if (!snapshot || snapshot.phase !== 'reveal' || !snapshot.revealDetails) return [];
    const pins: TeamGhostGuessPin[] = [];
    for (const detail of snapshot.revealDetails) {
      for (const pid of detail.wrongGuessIds) {
        const p = peopleById.get(pid);
        if (p) {
          pins.push({
            person: p,
            teamName: detail.teamName,
            teamColor: detail.teamColor,
          });
        }
      }
    }
    return pins;
  }, [snapshot, peopleById]);

  const toggleMute = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    const next = !isMuted;
    audio.setMuted(next);
    setIsMuted(next);
    if (!next) {
      const ok = await audio.unlock();
      setAudioBlocked(!ok);
    } else {
      setAudioBlocked(false);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  if (error === 'not_found') {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f172a', color: '#fff', padding: '24px' }}>
        <div style={{ textAlign: 'center', maxWidth: '460px' }}>
          <h1 style={{ fontSize: '1.8rem', fontWeight: 800, marginBottom: '10px' }}>
            {isSv ? 'Rummet hittades inte' : 'Room not found'}
          </h1>
          <p style={{ color: '#94a3b8' }}>
            {isSv ? `Koden ${code} finns inte längre.` : `Room code ${code} does not exist.`}
          </p>
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f172a', color: '#fff' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>
            {status === 'reconnecting'
              ? isSv ? 'Återansluter...' : 'Reconnecting...'
              : isSv ? 'Ansluter till storskärm...' : 'Connecting big screen...'}
          </div>
        </div>
      </div>
    );
  }

  const spacedCode = snapshot.code.split('').join(' ');

  const utilityBar = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', zIndex: 1100 }}>
      {audioBlocked && !isMuted && (
        <button
          type="button"
          onClick={() => audioRef.current?.unlock().then((ok) => setAudioBlocked(!ok))}
          style={{
            padding: '6px 12px',
            borderRadius: '999px',
            border: '1px solid #f59e0b',
            background: '#fef3c7',
            color: '#92400e',
            fontWeight: 800,
            fontSize: '0.76rem',
          }}
        >
          🔊 {isSv ? 'Aktivera ljud' : 'Enable sound'}
        </button>
      )}
      <button
        type="button"
        onClick={toggleMute}
        title={isMuted ? (isSv ? 'Slå på ljud' : 'Unmute') : isSv ? 'Stäng av ljud' : 'Mute'}
        style={{
          padding: '7px 10px',
          borderRadius: '9px',
          border: '1px solid rgba(255,255,255,0.18)',
          background: 'rgba(15, 23, 42, 0.72)',
          color: '#fff',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          fontSize: '0.78rem',
          fontWeight: 700,
        }}
      >
        {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
      </button>
      <button
        type="button"
        onClick={toggleFullscreen}
        title={isSv ? 'Helskärm' : 'Fullscreen'}
        style={{
          padding: '7px 10px',
          borderRadius: '9px',
          border: '1px solid rgba(255,255,255,0.18)',
          background: 'rgba(15, 23, 42, 0.72)',
          color: '#fff',
          display: 'inline-flex',
          alignItems: 'center',
        }}
      >
        {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      </button>
      <button
        type="button"
        onClick={onToggleLang}
        style={{
          padding: '7px 10px',
          borderRadius: '9px',
          border: '1px solid rgba(255,255,255,0.18)',
          background: 'rgba(15, 23, 42, 0.72)',
          color: '#fff',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          fontSize: '0.78rem',
          fontWeight: 700,
        }}
      >
        <Globe size={14} />
        {lang.toUpperCase()}
      </button>
    </div>
  );

  // ---------------------------------------------------------------------------
  // ANNOUNCEMENT OVERLAY (optional live banner from quizmaster)
  // ---------------------------------------------------------------------------
  const announcementBanner = snapshot.announcement ? (
    <div
      style={{
        position: 'fixed',
        top: '16px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 1500,
        maxWidth: 'min(90vw, 760px)',
        padding: '10px 20px',
        borderRadius: '999px',
        background: 'rgba(251, 191, 36, 0.96)',
        color: '#0f172a',
        fontWeight: 900,
        fontSize: '1.05rem',
        boxShadow: '0 10px 28px rgba(0,0,0,0.45)',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
      }}
    >
      <span>📣</span>
      <span>{snapshot.announcement.text}</span>
    </div>
  ) : null;

  const urgentEdgePulse = (
    <CountdownEdgePulse snapshot={snapshot} clockOffsetMs={clockOffsetMs} />
  );

  // ---------------------------------------------------------------------------
  // UNIFIED PARTY PHASES: INTRO, INTERVALLGISSNING, VEM ÄR DET?, PARA IHOP
  // ---------------------------------------------------------------------------
  if (snapshot.phase === 'intro' && snapshot.activeIntro) {
    return (
      <>
        {announcementBanner}
        <IntroBigScreenPanel
          intro={snapshot.activeIntro}
          roomName={snapshot.name}
          isSv={isSv}
          utilityBar={utilityBar}
        />
      </>
    );
  }
  if (snapshot.phase === 'confidence' && snapshot.activeConfidenceRound) {
    return (
      <>
        {urgentEdgePulse}
        {announcementBanner}
        <ConfidenceBigScreenPanel
          snapshot={snapshot}
          isSv={isSv}
          clockOffsetMs={clockOffsetMs}
          utilityBar={utilityBar}
        />
      </>
    );
  }
  if (snapshot.phase === 'portrait' && snapshot.activePortraitRound) {
    return (
      <>
        {urgentEdgePulse}
        {announcementBanner}
        <PortraitBigScreenPanel
          snapshot={snapshot}
          isSv={isSv}
          clockOffsetMs={clockOffsetMs}
          utilityBar={utilityBar}
        />
      </>
    );
  }
  if (snapshot.phase === 'match' && snapshot.activeMatchRound) {
    return (
      <>
        {urgentEdgePulse}
        {announcementBanner}
        <MatchBigScreenPanel
          snapshot={snapshot}
          isSv={isSv}
          clockOffsetMs={clockOffsetMs}
          utilityBar={utilityBar}
        />
      </>
    );
  }
  if (snapshot.phase === 'true_false' && snapshot.activeTrueFalseRound) {
    return (
      <>
        {urgentEdgePulse}
        {announcementBanner}
        <TrueFalseBigScreenPanel
          snapshot={snapshot}
          isSv={isSv}
          clockOffsetMs={clockOffsetMs}
          utilityBar={utilityBar}
        />
      </>
    );
  }

  // ---------------------------------------------------------------------------
  // LOBBY
  // ---------------------------------------------------------------------------
  if (snapshot.phase === 'lobby') {
    const isMusic = snapshot.mode === 'music';
    const isMixed = snapshot.mode === 'mixed';
    return (
      <div
        style={{
          minHeight: '100dvh',
          background: isMusic
            ? 'linear-gradient(145deg, #0f172a 0%, #1e1b4b 55%, #312e81 100%)'
            : 'linear-gradient(145deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
          color: '#fff',
          padding: '28px 36px',
          display: 'flex',
          flexDirection: 'column',
          gap: '24px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
          <div>
            <div style={{ fontSize: '0.85rem', fontWeight: 800, color: isMusic ? '#c4b5fd' : '#fbbf24', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              {isMusic
                ? `🎵 ${isSv ? 'MUSIKQUIZ · INTRO + REFRÄNG' : 'MUSIC QUIZ · INTRO + CHORUS'}`
                : isMixed
                  ? `✨ ${isSv ? 'LIVE QUIZ · FRÅGEBATTERI' : 'LIVE QUIZ · QUESTION PACK'}`
                  : `LIVSLINJEN · ${isSv ? 'LIVE LAGSPEL' : 'LIVE TEAM MODE'}`}
            </div>
            <h1 className="serif-font" style={{ margin: '4px 0 0', fontSize: 'clamp(1.6rem, 3vw, 2.5rem)', fontWeight: 900 }}>
              {snapshot.name}
            </h1>
          </div>
          {utilityBar}
        </div>

        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'minmax(340px, 440px) 1fr', gap: '28px', alignItems: 'stretch' }}>
          {/* Vänster: QR + manuell anslutning */}
            <div
              style={{
                background: '#fff',
                color: '#0f172a',
                borderRadius: '24px',
                padding: '26px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '16px',
                boxShadow: '0 20px 50px rgba(0, 0, 0, 0.35)',
                alignSelf: 'start',
              }}
            >
            {qrUrl && (
              <img
                src={qrUrl}
                alt={joinUrl}
                style={{ width: '230px', height: '230px', borderRadius: '14px', border: '1px solid #e2e8f0' }}
              />
            )}

            <div style={{ textAlign: 'center', width: '100%' }}>
              <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                {isSv ? 'Skanna QR eller gå till' : 'Scan QR or go to'}
              </div>
              <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#1e3a8a', marginTop: '4px', wordBreak: 'break-all' }}>
                {hubDisplayUrl}
              </div>
            </div>

            <div
              style={{
                width: '100%',
                background: '#0f172a',
                color: '#fff',
                borderRadius: '16px',
                padding: '16px 20px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#94a3b8', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                {isSv ? 'RUMSKOD' : 'ROOM CODE'}
              </div>
              <div
                style={{
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: '3rem',
                  fontWeight: 900,
                  letterSpacing: '0.2em',
                  color: '#fbbf24',
                  lineHeight: 1.15,
                  marginTop: '4px',
                }}
              >
                {spacedCode}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '12px', fontSize: '0.88rem', fontWeight: 700, color: '#475569', flexWrap: 'wrap', justifyContent: 'center' }}>
              {snapshot.mode === 'music' ? (
                <>
                  <span>
                    🎵 {snapshot.totalQuestions ?? snapshot.totalRounds} {isSv ? 'låtar' : 'tracks'}
                    {(snapshot.totalTestQuestions ?? 0) > 0
                      ? ` + ${snapshot.totalTestQuestions} ${isSv ? 'testlåt' : 'test'}`
                      : ''}
                  </span>
                  <span>·</span>
                  <span>⚡ {isSv ? 'Intro + Refräng' : 'Intro + Chorus'}</span>
                </>
              ) : isMixed ? (
                <>
                  <span>
                    📚 {snapshot.totalQuestions ?? snapshot.totalRounds} {isSv ? 'frågor' : 'questions'}
                    {(snapshot.totalTestQuestions ?? 0) > 0
                      ? ` + ${snapshot.totalTestQuestions} ${isSv ? 'testfråga' : 'test'}`
                      : ''}
                  </span>
                  <span>·</span>
                  <span>📱 {isSv ? 'En mobil per lag' : 'One phone per team'}</span>
                </>
              ) : (
                <>
                  <span>
                    🧭 {snapshot.totalQuestions ?? snapshot.totalRounds} {isSv ? 'frågor' : 'rounds'}
                    {(snapshot.totalTestQuestions ?? 0) > 0
                      ? ` + ${snapshot.totalTestQuestions} ${isSv ? 'testfråga' : 'test'}`
                      : ''}
                  </span>
                  <span>·</span>
                  <span>⏱️ {formatTime(snapshot.roundDurationSeconds)}</span>
                  <span>·</span>
                  <span>⚡ +{FIRST_SOLVE_BONUS} p {isSv ? 'först' : 'fastest'}</span>
                </>
              )}
            </div>
          </div>

          {/* Höger: Regler + Anslutna lag */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', minWidth: 0 }}>
            {isMixed && (
              <div
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(251, 191, 36, 0.32)',
                  borderRadius: '22px',
                  padding: '20px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 900, color: '#fbbf24', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                    ✨ {isSv ? 'Så fungerar kvällens quiz' : 'How Tonight’s Quiz Works'}
                  </span>
                  <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#93c5fd' }}>
                    {isSv ? 'Gemensam poängtabell för alla ronder' : 'One shared leaderboard'}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
                  <div style={{ background: 'rgba(15, 23, 42, 0.48)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '14px', padding: '12px 14px' }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 900, color: '#86efac', marginBottom: '4px' }}>
                      📱 {isSv ? 'Svara i mobilen' : 'Answer on Your Phone'}
                    </div>
                    <div style={{ fontSize: '0.82rem', lineHeight: 1.45, color: '#cbd5e1' }}>
                      {isSv
                        ? 'En mobil per lag räcker fint — diskutera ihop och skicka in ert svar innan tiden går ut.'
                        : 'One phone per team is enough — discuss together and lock in your answer in time.'}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(15, 23, 42, 0.48)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '14px', padding: '12px 14px' }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 900, color: '#93c5fd', marginBottom: '4px' }}>
                      📺 {isSv ? 'Följ storskärmen' : 'Watch the Big Screen'}
                    </div>
                    <div style={{ fontSize: '0.82rem', lineHeight: 1.45, color: '#cbd5e1' }}>
                      {isSv
                        ? 'Regler för varje speltyp, ledtrådar, citat, ljud och rafflande avslöjanden visas här!'
                        : 'Rules for each game type, clues, quotes, audio, and reveals all happen right here!'}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(15, 23, 42, 0.48)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '14px', padding: '12px 14px' }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 900, color: '#fde68a', marginBottom: '4px' }}>
                      🏆 {isSv ? 'Samlad poängtabell' : 'Unified Standings'}
                    </div>
                    <div style={{ fontSize: '0.82rem', lineHeight: 1.45, color: '#cbd5e1' }}>
                      {isSv
                        ? 'Poängen från varje fråga samlas ihop och ställningen uppdateras live mellan ronderna.'
                        : 'Points from every round add up live in the shared standings.'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {!isMusic && !isMixed && (
              <div
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(251, 191, 36, 0.32)',
                  borderRadius: '22px',
                  padding: '20px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 900, color: '#fbbf24', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                    🧭 {isSv ? 'Så fungerar Livslinjen' : 'How Livslinjen Works'}
                  </span>
                  <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#93c5fd' }}>
                    {isSv ? 'Gissa den historiska personen!' : 'Guess the historical figure!'}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
                  <div style={{ background: 'rgba(15, 23, 42, 0.48)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '14px', padding: '12px 14px' }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 900, color: '#86efac', marginBottom: '4px' }}>
                      🗺️ {isSv ? 'Kartspåret' : 'The Map Trail'}
                    </div>
                    <div style={{ fontSize: '0.82rem', lineHeight: 1.45, color: '#cbd5e1' }}>
                      {isSv
                        ? 'Kartan visar 🐣 födelseort & år → 🪦 dödsort & år. Nu levande personer får Profil-ledtråden gratis.'
                        : 'The map plots 🐣 birthplace & year → 🪦 deathplace & year. Living figures get Profile for free.'}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(15, 23, 42, 0.48)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '14px', padding: '12px 14px' }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 900, color: '#93c5fd', marginBottom: '4px' }}>
                      🔍 {isSv ? 'Ledtrådar & Felgissning' : 'Clues & Wrong Guesses'}
                    </div>
                    <div style={{ fontSize: '0.82rem', lineHeight: 1.45, color: '#cbd5e1' }}>
                      {isSv
                        ? 'Köp ledtrådar (−2 till −7 p). Fel gissning ger −2 p men avslöjar spår och en spöknål på kartan.'
                        : 'Unlock clues (−2 to −7 pts). Wrong guesses cost −2 pts but reveal trail clues and ghost pins.'}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(15, 23, 42, 0.48)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '14px', padding: '12px 14px' }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 900, color: '#fde68a', marginBottom: '4px' }}>
                      ⚡ {isSv ? 'Först till rätt svar' : 'First to Solve Bonus'}
                    </div>
                    <div style={{ fontSize: '0.82rem', lineHeight: 1.45, color: '#cbd5e1' }}>
                      {isSv
                        ? `Inga poäng tappas per sekund — tänk smart! Snabbaste laget som löser frågan får +${FIRST_SOLVE_BONUS} p i bonus.`
                        : `No per-second point drain — think smart! The first team to solve each round earns +${FIRST_SOLVE_BONUS} pts bonus.`}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {isMusic && (
              <div
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(196, 181, 253, 0.28)',
                  borderRadius: '22px',
                  padding: '20px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 900, color: '#c4b5fd', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                    📜 {isSv ? 'Så fungerar musikquizet' : 'How the Music Quiz Works'}
                  </span>
                  <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#fde68a' }}>
                    {isSv ? 'Max 20 p per låt' : 'Max 20 pts per track'}
                  </span>
                </div>

                <p style={{ margin: 0, fontSize: '0.98rem', lineHeight: 1.5, color: '#f1f5f9', fontWeight: 500 }}>
                  {isSv ? (
                    <>
                      Varje låt är ursprungligen <strong>svensk</strong>, men texten har översatts till{' '}
                      <strong>engelska</strong> och tonsatts på nytt med AI — det kan alltså vara en helt annan genre
                      eller röst. Ert mål är att gissa den <strong>ursprungliga svenska artisten</strong> och{' '}
                      <strong>låttiteln</strong>!
                    </>
                  ) : (
                    <>
                      Each song is originally <strong>Swedish</strong>, translated into <strong>English</strong> and
                      re-imagined with AI — so the genre, tempo, or singer may be completely different. Guess the{' '}
                      <strong>original Swedish artist</strong> and <strong>song title</strong>!
                    </>
                  )}
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
                  <div
                    style={{
                      background: 'rgba(15, 23, 42, 0.48)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      borderRadius: '14px',
                      padding: '12px 14px',
                    }}
                  >
                    <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#93c5fd', marginBottom: '4px' }}>
                      🎧 {isSv ? 'Två delar (Intro → Refräng)' : 'Two Parts (Intro → Chorus)'}
                    </div>
                    <div style={{ fontSize: '0.82rem', lineHeight: 1.45, color: '#cbd5e1' }}>
                      {isSv ? (
                        <>
                          Låten bryts precis före refrängen. <strong>8 p</strong> per rätt fält i Intro och{' '}
                          <strong>4 p</strong> i Refräng. Artist och Låttitel poängsätts var för sig.
                        </>
                      ) : (
                        <>
                          The song pauses right before the chorus. <strong>8 p</strong> per correct field in Intro,{' '}
                          <strong>4 p</strong> in Chorus. Artist and Title are scored separately.
                        </>
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      background: 'rgba(15, 23, 42, 0.48)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      borderRadius: '14px',
                      padding: '12px 14px',
                    }}
                  >
                    <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#fde68a', marginBottom: '4px' }}>
                      ⚡ {isSv ? 'Snabbhetsbonus' : 'Speed Bonus'}
                    </div>
                    <div style={{ fontSize: '0.82rem', lineHeight: 1.45, color: '#cbd5e1' }}>
                      {isSv ? (
                        <>
                          Snabbast rätt på Artist respektive Låttitel får <strong>+2 p</strong> och tvåan{' '}
                          <strong>+1 p</strong>.
                        </>
                      ) : (
                        <>
                          Fastest correct answer for Artist and Title each gets <strong>+2 p</strong> and 2nd gets{' '}
                          <strong>+1 p</strong>.
                        </>
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      background: 'rgba(15, 23, 42, 0.48)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      borderRadius: '14px',
                      padding: '12px 14px',
                    }}
                  >
                    <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#a7f3d0', marginBottom: '4px' }}>
                      ✏️ {isSv ? 'Våga gissa & ändra' : 'Guess & Update Freely'}
                    </div>
                    <div style={{ fontSize: '0.82rem', lineHeight: 1.45, color: '#cbd5e1' }}>
                      {isSv ? (
                        <>
                          Gissa gärna i Introt om ni har en bra känsla — rätt där ger <strong>8 p</strong>! Ni kan
                          alltid ändra i Refrängen (då nollställs bara tiden för det fältet, och fel i Introt kostar bara
                          snabbhetsbonusen).
                        </>
                      ) : (
                        <>
                          Go for it in Intro if you have a hunch — right there earns <strong>8 p</strong>! You can
                          always update in Chorus (editing only resets that field’s speed time, and a wrong Intro guess
                          only forfeits that field’s speed bonus).
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div
              style={{
                flex: 1,
                background: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                borderRadius: '24px',
                padding: '24px 28px',
                display: 'flex',
                flexDirection: 'column',
                gap: '18px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '1.35rem', fontWeight: 800 }}>
                  <Users size={24} style={{ color: '#fbbf24' }} />
                  <span>
                    {isSv ? `Anslutna lag (${snapshot.teams.length})` : `Joined Teams (${snapshot.teams.length})`}
                  </span>
                </div>
                <span style={{ fontSize: '0.95rem', color: '#cbd5e1', fontWeight: 600 }}>
                  {isSv ? 'Väntar på att quizmastern startar...' : 'Waiting for host to start...'}
                </span>
              </div>

              {snapshot.teams.length === 0 ? (
                <div style={{ flex: 1, minHeight: '110px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: '1.2rem', fontWeight: 600, border: '2px dashed rgba(255,255,255,0.16)', borderRadius: '18px' }}>
                  {isSv ? 'Inga lag har gått med ännu...' : 'No teams have joined yet...'}
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '14px', alignContent: 'start' }}>
                  {snapshot.teams.map((t) => (
                    <div
                      key={t.id}
                      style={{
                        background: 'rgba(255, 255, 255, 0.1)',
                        borderTop: '1px solid rgba(255,255,255,0.12)',
                        borderRight: '1px solid rgba(255,255,255,0.12)',
                        borderBottom: '1px solid rgba(255,255,255,0.12)',
                        borderLeft: `6px solid ${t.color}`,
                        borderRadius: '14px',
                        padding: '14px 16px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        boxShadow: '0 6px 18px rgba(0,0,0,0.2)',
                      }}
                    >
                      <span style={{ width: '14px', height: '14px', borderRadius: '999px', background: t.color, flexShrink: 0 }} />
                      <span style={{ fontSize: '1.15rem', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                        {t.name}
                      </span>
                      {t.totalScore > 0 && (
                        <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#fbbf24', flexShrink: 0 }}>
                          {t.totalScore} p
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // MUSIC QUIZ STAGE (Del 1, Del 2, Rättning, Facit)
  // ---------------------------------------------------------------------------
  if (
    (snapshot.mode === 'music' || snapshot.currentItemKind === 'music') &&
    (snapshot.phase === 'music_part1' ||
      snapshot.phase === 'music_part2' ||
      snapshot.phase === 'music_grading' ||
      snapshot.phase === 'reveal')
  ) {
    return (
      <>
        {urgentEdgePulse}
        {announcementBanner}
        <MusicBigScreenPanel
          snapshot={snapshot}
          isSv={isSv}
          clockOffsetMs={clockOffsetMs}
          utilityBar={utilityBar}
        />
      </>
    );
  }

  // ---------------------------------------------------------------------------
  // ACTIVE QUESTION
  // ---------------------------------------------------------------------------
  if (snapshot.phase === 'question' && currentPerson) {
    const isCritical = remainingSeconds <= 10 && !isPaused && !isReadyCountdown;
    const isWarning = remainingSeconds <= 15 && remainingSeconds > 10 && !isPaused && !isReadyCountdown;
    const timeRatio =
      snapshot.roundDurationSeconds > 0
        ? Math.min(1, Math.max(0, remainingSeconds / snapshot.roundDurationSeconds))
        : 0;
    const clockBg = isCritical ? '#dc2626' : isWarning ? '#d97706' : '#1e293b';
    const clockBorder = isCritical ? '#fecaca' : isWarning ? '#fde68a' : '#38bdf8';
    const barColor = isCritical ? '#ef4444' : isWarning ? '#f59e0b' : '#38bdf8';
    const freeCategories = currentPerson.categories?.length ? currentPerson.categories : (['other'] as const);
    const freeCitizenship = currentPerson.citizenship.map((c) => loc(c.name, lang)).filter(Boolean);
    const firstSolvedEv = [...(snapshot.screenActivityFeed ?? [])].reverse().find((ev) => ev.type === 'solved');
    const anyTeamSolved = snapshot.teams.some((t) => t.currentStatus === 'solved');

    return (
      <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', background: '#0f172a', overflow: 'hidden', position: 'relative' }}>
        {urgentEdgePulse}
        {/* Gul förvarning 11–15 sekunder */}
        {!isPaused && !isReadyCountdown && remainingSeconds > 10 && remainingSeconds <= 15 && (
          <div
            aria-hidden="true"
            className="music-screen-edge-amber"
            style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 1050 }}
          />
        )}

        {/* Högkontrast topp-HUD med stor, tydlig klocka */}
        <header
          style={{
            position: 'relative',
            background: '#0f172a',
            color: '#fff',
            padding: '10px 24px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
            borderBottom: '1px solid rgba(255,255,255,0.12)',
            zIndex: 1000,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
            <div style={{ padding: '7px 14px', borderRadius: '10px', background: snapshot.currentRoundIsTest ? 'rgba(245,158,11,0.22)' : 'rgba(255,255,255,0.1)', border: snapshot.currentRoundIsTest ? '1.5px solid #fbbf24' : 'none', fontWeight: 800, fontSize: '1.08rem', color: snapshot.currentRoundIsTest ? '#fef3c7' : '#fff' }}>
              {snapshot.currentRoundIsTest
                ? isSv ? '🧪 TESTFRÅGA (0 P)' : '🧪 TEST (0 PTS)'
                : isSv
                  ? `Fråga ${snapshot.questionNumber ?? snapshot.roundIndex + 1} / ${snapshot.totalQuestions ?? snapshot.totalRounds}`
                  : `Round ${snapshot.questionNumber ?? snapshot.roundIndex + 1} / ${snapshot.totalQuestions ?? snapshot.totalRounds}`}
            </div>
            {snapshot.currentRoundIsTest && <TestQuestionBanner variant="tv" isSv={isSv} />}
            <div style={{ fontSize: '0.96rem', color: '#cbd5e1', fontWeight: 700 }}>
              {snapshot.name} · <span style={{ fontFamily: 'monospace', color: '#fbbf24' }}>{snapshot.code}</span>
            </div>
          </div>

          {/* Centrerad, mycket framträdande Timer + Tidsbonus */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            {isPaused ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 26px', borderRadius: '16px', background: '#f59e0b', color: '#0f172a', fontWeight: 900, fontSize: '2rem' }}>
                <Pause size={28} />
                <span>{isSv ? 'PAUSAD' : 'PAUSED'}</span>
              </div>
            ) : (
              <div
                className={isCritical ? 'live-clock-urgent' : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '12px',
                  padding: '8px 28px',
                  minWidth: '215px',
                  borderRadius: '16px',
                  background: clockBg,
                  border: `2.5px solid ${clockBorder}`,
                  color: '#fff',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontVariantNumeric: 'tabular-nums',
                  fontSize: '3.1rem',
                  fontWeight: 900,
                  lineHeight: 1,
                  transition: 'background-color 0.35s ease, border-color 0.35s ease',
                }}
              >
                <Clock size={32} />
                <span>{formatTime(remainingSeconds)}</span>
              </div>
            )}

            <div
              style={{
                padding: '10px 18px',
                textAlign: 'center',
                borderRadius: '14px',
                background: anyTeamSolved ? 'rgba(22, 163, 74, 0.24)' : 'rgba(251, 191, 36, 0.18)',
                border: `1.5px solid ${anyTeamSolved ? 'rgba(74, 222, 128, 0.55)' : 'rgba(251, 191, 36, 0.5)'}`,
                color: anyTeamSolved ? '#bbf7d0' : '#fde68a',
                fontWeight: 900,
                fontSize: '1.12rem',
                whiteSpace: 'nowrap',
              }}
            >
              {anyTeamSolved
                ? `⚡ +${FIRST_SOLVE_BONUS} p: ${firstSolvedEv?.teamName ?? (isSv ? 'Tagen' : 'Claimed')}`
                : isSv
                  ? `⚡ Först rätt: +${FIRST_SOLVE_BONUS} p`
                  : `⚡ Fastest: +${FIRST_SOLVE_BONUS} p`}
            </div>

            {autoEndSeconds !== null && (
              <div style={{ padding: '7px 14px', borderRadius: '10px', background: '#16a34a', color: '#fff', fontWeight: 800, fontSize: '0.95rem' }}>
                {isSv ? `Alla klara! (${autoEndSeconds}s)` : `All done! (${autoEndSeconds}s)`}
              </div>
            )}
          </div>

          {utilityBar}

          {/* Nedräkningslinje längs underkanten av topp-HUD */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: '5px',
              background: 'rgba(255,255,255,0.08)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${Math.round(timeRatio * 100)}%`,
                background: barColor,
                transition: 'width 0.25s linear, background-color 0.35s ease',
              }}
            />
          </div>
        </header>

        {/* Karta + Höger live-sidebar (matchar Reveal-bredden 420px) */}
        <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 420px' }}>
          <div style={{ position: 'relative', minHeight: 0 }}>
            <JourneyMap
              currentPerson={currentPerson}
              lang={lang}
              isMobile={false}
              rightPaddingPx={50}
              isSolved={false}
              isSurrendered={false}
              wrongGuesses={EMPTY_WRONG_GUESSES}
              showGhostPins={true}
              onToggleGhostPins={NOOP}
              teamGhostGuesses={liveAnonymousGhosts}
              maskTeamGhostNames={true}
              fitTeamGhosts={false}
              hideControls={true}
            />

            {/* Gratis profil-ledtråd för nu levande personer */}
            {snapshot.currentPersonIsLiving && (
              <div
                style={{
                  position: 'absolute',
                  top: '16px',
                  left: '16px',
                  zIndex: 900,
                  background: 'rgba(255,255,255,0.95)',
                  backdropFilter: 'blur(8px)',
                  borderRadius: '14px',
                  padding: '10px 14px',
                  border: '1.5px solid #0891b2',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.16)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap',
                  maxWidth: '520px',
                }}
              >
                <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0e7490', textTransform: 'uppercase' }}>
                  {isSv ? '🌟 Nu levande · Gratis profil:' : '🌟 Living · Free profile:'}
                </span>
                {freeCategories.map((cat) => {
                  const info = QUIZ_CATEGORIES[cat] || QUIZ_CATEGORIES.other;
                  return (
                    <span key={cat} style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a' }}>
                      {info.icon} {info[lang] || info.sv}
                    </span>
                  );
                })}
                {freeCitizenship.length > 0 && (
                  <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#334155' }}>
                    · {freeCitizenship.slice(0, 2).join(', ')}
                  </span>
                )}
              </div>
            )}

            {/* 3-2-1 "Gör er redo!"-ridå medan kartan förladdas */}
            {isReadyCountdown && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 980,
                  background: 'rgba(15, 23, 42, 0.94)',
                  backdropFilter: 'blur(8px)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '16px',
                  color: '#fff',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: '1rem', fontWeight: 900, color: '#fbbf24', letterSpacing: '0.14em', textTransform: 'uppercase' }}>
                  {snapshot.currentRoundIsTest
                    ? isSv ? '🧪 TESTFRÅGA (0 P)' : '🧪 TEST QUESTION (0 PTS)'
                    : isSv
                      ? `FRÅGA ${snapshot.questionNumber || snapshot.roundIndex + 1} AV ${snapshot.totalQuestions ?? snapshot.totalRounds}`
                      : `ROUND ${snapshot.questionNumber || snapshot.roundIndex + 1} OF ${snapshot.totalQuestions ?? snapshot.totalRounds}`}
                </div>
                <div
                  key={readyCountdownSeconds}
                  className="live-ready-number"
                  style={{
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 'clamp(5.5rem, 12vw, 8.5rem)',
                    fontWeight: 900,
                    lineHeight: 1,
                    color: '#fff',
                    textShadow: '0 0 40px rgba(251, 191, 36, 0.45)',
                  }}
                >
                  {readyCountdownSeconds}
                </div>
                <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#e2e8f0' }}>
                  {isSv ? 'Gör er redo — titta på kartan!' : 'Get ready — eyes on the map!'}
                </div>
              </div>
            )}
          </div>

          {/* Höger live-sidebar: Lagstatus med pop-out + Live-flöde */}
          <aside
            style={{
              background: '#111827',
              color: '#fff',
              borderLeft: '1px solid rgba(255,255,255,0.14)',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                {isSv ? `Lag (${snapshot.teams.length})` : `Teams (${snapshot.teams.length})`}
              </span>
              <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#86efac' }}>
                {snapshot.teams.filter((t) => t.currentStatus === 'solved').length}/{snapshot.teams.length}{' '}
                {isSv ? 'klara' : 'solved'}
              </span>
            </div>

            {/* Laglista med pop-out-bubbla från aktivt lag */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto', flexShrink: 0, maxHeight: '58%' }}>
              {snapshot.teams.map((t) => {
                const solved = t.currentStatus === 'solved';
                const gaveUp = t.currentStatus === 'surrendered' || t.currentStatus === 'timeout';
                const popout = activePopouts[t.id];

                return (
                  <div
                    key={popout ? `${t.id}-${popout.eventId}` : t.id}
                    className={popout ? 'live-card-flash' : undefined}
                    style={{
                      position: 'relative',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: '12px',
                      background: solved
                        ? 'rgba(22, 163, 74, 0.22)'
                        : gaveUp
                        ? 'rgba(100, 116, 139, 0.24)'
                        : 'rgba(255,255,255,0.07)',
                      borderTop: `1.5px solid ${solved ? '#22c55e' : popout ? '#fbbf24' : 'rgba(255,255,255,0.12)'}`,
                      borderRight: `1.5px solid ${solved ? '#22c55e' : popout ? '#fbbf24' : 'rgba(255,255,255,0.12)'}`,
                      borderBottom: `1.5px solid ${solved ? '#22c55e' : popout ? '#fbbf24' : 'rgba(255,255,255,0.12)'}`,
                      borderLeft: `5px solid ${t.color}`,
                    }}
                  >
                    <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: t.color, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', lineHeight: 1.15 }}>
                        {t.name}
                      </div>
                      <div style={{ fontSize: '0.73rem', fontWeight: 700, color: '#94a3b8', lineHeight: 1.2 }}>
                        #{t.rank} · {t.totalScore} p
                      </div>
                    </div>

                    {popout ? (
                      <span
                        key={popout.eventId}
                        className="live-popout-badge"
                        style={{
                          padding: '4px 10px',
                          borderRadius: '999px',
                          background:
                            popout.type === 'solved'
                              ? '#16a34a'
                              : popout.type === 'wrong_guess'
                              ? '#dc2626'
                              : popout.type === 'clue'
                              ? '#2563eb'
                              : '#475569',
                          color: '#fff',
                          fontWeight: 900,
                          fontSize: '0.8rem',
                          boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
                          flexShrink: 0,
                        }}
                      >
                        {popout.text}
                      </span>
                    ) : (
                      <span style={{ fontSize: '0.86rem', color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                        {t.currentCluesCount > 0 && <span>🔍 {t.currentCluesCount}</span>}
                        {t.currentWrongCount > 0 && <span>❌ {t.currentWrongCount}</span>}
                        <span style={{ fontSize: '1rem' }}>{solved ? '✅' : gaveUp ? '🏳️' : '🤔'}</span>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Live-händelseflöde i sidofältet */}
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', borderTop: '1px solid rgba(255,255,255,0.12)', paddingTop: '12px' }}>
              <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '8px' }}>
                {isSv ? 'Händer just nu' : 'Live Feed'}
              </div>
              {(snapshot.screenActivityFeed?.length ?? 0) === 0 ? (
                <div style={{ fontSize: '0.86rem', color: '#64748b', fontStyle: 'italic' }}>
                  {isSv ? 'Väntar på första ledtråden eller gissningen...' : 'Waiting for first clue or guess...'}
                </div>
              ) : (
                <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {snapshot.screenActivityFeed!.slice(0, 12).map((ev) => (
                    <div
                      key={ev.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '6px 9px',
                        borderRadius: '9px',
                        background: 'rgba(255,255,255,0.05)',
                        fontSize: '0.84rem',
                      }}
                    >
                      <span
                        style={{
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          fontVariantNumeric: 'tabular-nums',
                          fontSize: '0.72rem',
                          color: '#94a3b8',
                          flexShrink: 0,
                        }}
                      >
                        {formatElapsedTimestamp(ev.elapsedMs)}
                      </span>
                      <span style={{ width: '8px', height: '8px', borderRadius: '999px', background: ev.teamColor, flexShrink: 0 }} />
                      <span style={{ fontWeight: 800, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {ev.teamName}
                      </span>
                      <span style={{ color: '#cbd5e1', whiteSpace: 'nowrap' }}>{formatFeedText(ev, isSv)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // STEP 1: ANSWER REVEAL + ALL TEAMS GHOST GUESSES MAP (DARK CINEMA PANEL)
  // ---------------------------------------------------------------------------
  if (snapshot.phase === 'reveal' && currentPerson) {
    const pName = loc(currentPerson.name, lang, isSv ? 'Okänd' : 'Unknown');
    const pDesc = loc(currentPerson.description, lang);
    const birthPlaceName = currentPerson.birthPlace ? loc(currentPerson.birthPlace.name, lang) : '';
    const deathPlaceName = currentPerson.deathPlace ? loc(currentPerson.deathPlace.name, lang) : '';
    const works = currentPerson.notableWorks
      .map((w) => loc(w.name, lang))
      .filter(Boolean)
      .slice(0, 4);
    const sortedResults = [...(snapshot.revealDetails ?? [])].sort((a, b) => {
      if (b.roundScore !== a.roundScore) return b.roundScore - a.roundScore;
      return (a.solveMs ?? Number.MAX_SAFE_INTEGER) - (b.solveMs ?? Number.MAX_SAFE_INTEGER);
    });

    return (
      <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', background: '#0f172a', overflow: 'hidden' }}>
        <header
          style={{
            background: '#0f172a',
            color: '#fff',
            padding: '10px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid rgba(255,255,255,0.12)',
            zIndex: 1000,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span style={{ padding: '5px 12px', borderRadius: '9px', background: '#c59b27', color: '#fff', fontWeight: 900, fontSize: '0.92rem' }}>
              {snapshot.currentRoundIsTest
                ? isSv ? 'FACIT · 🧪 TESTFRÅGA (0 P)' : 'ANSWER · 🧪 TEST (0 PTS)'
                : isSv
                  ? `FACIT · Fråga ${snapshot.questionNumber || snapshot.roundIndex + 1}/${snapshot.totalQuestions ?? snapshot.totalRounds}`
                  : `ANSWER · Round ${snapshot.questionNumber || snapshot.roundIndex + 1}/${snapshot.totalQuestions ?? snapshot.totalRounds}`}
            </span>
            {snapshot.currentRoundIsTest && <TestQuestionBanner variant="tv" isSv={isSv} />}
            <span style={{ color: '#cbd5e1', fontWeight: 700 }}>{snapshot.name}</span>
          </div>
          {utilityBar}
        </header>

        <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 440px' }}>
          <div style={{ position: 'relative', minHeight: 0 }}>
            <JourneyMap
              currentPerson={currentPerson}
              lang={lang}
              isMobile={false}
              rightPaddingPx={60}
              isSolved={true}
              isSurrendered={false}
              wrongGuesses={EMPTY_WRONG_GUESSES}
              showGhostPins={true}
              onToggleGhostPins={NOOP}
              teamGhostGuesses={teamGhostGuesses}
              hideControls={true}
            />
            {teamGhostGuesses.length > 0 && (
              <div
                style={{
                  position: 'absolute',
                  bottom: '16px',
                  left: '16px',
                  zIndex: 900,
                  background: 'rgba(15, 23, 42, 0.88)',
                  color: '#fff',
                  padding: '8px 14px',
                  borderRadius: '999px',
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  border: '1px solid rgba(255,255,255,0.18)',
                }}
              >
                👻{' '}
                {teamGhostGuesses.length === 1
                  ? isSv
                    ? '1 felgissning utplacerad på kartan'
                    : '1 team wrong guess plotted'
                  : isSv
                    ? `${teamGhostGuesses.length} felgissningar utplacerade på kartan`
                    : `${teamGhostGuesses.length} team wrong guesses plotted`}
              </div>
            )}
          </div>

          {/* Mörk, projektorvänlig högerpanel: Rätt svar + kända verk + alla lags detaljerade resultat */}
          <aside
            style={{
              background: '#111827',
              color: '#fff',
              borderLeft: '1px solid rgba(255,255,255,0.14)',
              padding: '22px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
              {currentPerson.image?.thumb && failedImgId !== currentPerson.id ? (
                <img
                  src={currentPerson.image.thumb}
                  alt={pName}
                  onError={() => setFailedImgId(currentPerson.id)}
                  style={{ width: '86px', height: '86px', borderRadius: '50%', objectFit: 'cover', objectPosition: 'center 20%', border: '3px solid #fbbf24', flexShrink: 0, boxShadow: '0 6px 20px rgba(0,0,0,0.45)' }}
                />
              ) : (
                <div style={{ width: '86px', height: '86px', borderRadius: '50%', background: 'rgba(255,255,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '2.2rem', flexShrink: 0 }}>
                  👤
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                <h2 style={{ margin: 0, fontSize: '1.55rem', fontWeight: 900, color: '#fff', lineHeight: 1.15 }}>
                  {pName}
                </h2>
                <div style={{ fontSize: '0.98rem', fontWeight: 800, color: '#fbbf24', marginTop: '3px' }}>
                  {currentPerson.birthDate.year} – {currentPerson.deathDate?.year ?? (isSv ? 'nu levande' : 'living')}
                </div>
                {(birthPlaceName || deathPlaceName) && (
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#93c5fd', marginTop: '2px' }}>
                    {birthPlaceName && <span>🐣 {birthPlaceName}</span>}
                    {birthPlaceName && deathPlaceName && <span> → </span>}
                    {deathPlaceName && <span>🪦 {deathPlaceName}</span>}
                  </div>
                )}
                {pDesc && (
                  <div style={{ fontSize: '0.86rem', color: '#cbd5e1', marginTop: '4px', lineHeight: 1.35 }}>{pDesc}</div>
                )}
              </div>
            </div>

            {works.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {works.map((w, i) => (
                  <span
                    key={i}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '8px',
                      background: 'rgba(251, 191, 36, 0.16)',
                      border: '1px solid rgba(251, 191, 36, 0.4)',
                      color: '#fde68a',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                    }}
                  >
                    {w}
                  </span>
                ))}
              </div>
            )}

            {wikiBlurb && (
              <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.5, color: '#e2e8f0', background: 'rgba(255,255,255,0.07)', padding: '12px 14px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.12)' }}>
                {wikiBlurb.length > 280 ? `${wikiBlurb.slice(0, 277)}...` : wikiBlurb}
              </p>
            )}

            <div>
              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '8px' }}>
                {isSv ? 'Omgångens resultat' : 'Round Results'}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {sortedResults.map((d) => {
                  const solved = d.status === 'solved';
                  const wrongNames = d.wrongGuessIds
                    .map((pid) => {
                      const gp = peopleById.get(pid);
                      return gp ? loc(gp.name, lang) : pid;
                    })
                    .slice(0, 4);
                  const extraWrong = d.wrongGuessIds.length > 4 ? ` +${d.wrongGuessIds.length - 4}` : '';
                  return (
                    <div
                      key={d.teamId}
                      style={{
                        background: solved ? 'rgba(22, 163, 74, 0.15)' : 'rgba(255,255,255,0.06)',
                        borderTop: `1.5px solid ${solved ? 'rgba(74, 222, 128, 0.5)' : 'rgba(255,255,255,0.12)'}`,
                        borderRight: `1.5px solid ${solved ? 'rgba(74, 222, 128, 0.5)' : 'rgba(255,255,255,0.12)'}`,
                        borderBottom: `1.5px solid ${solved ? 'rgba(74, 222, 128, 0.5)' : 'rgba(255,255,255,0.12)'}`,
                        borderLeft: `5px solid ${d.teamColor}`,
                        borderRadius: '12px',
                        padding: '10px 13px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <span style={{ fontWeight: 900, fontSize: '1.05rem', color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {d.teamName}
                        </span>
                        <span style={{ fontWeight: 900, fontSize: '1.2rem', color: solved ? '#86efac' : '#94a3b8', flexShrink: 0 }}>
                          {solved ? `+${d.roundScore}` : '0'} p
                        </span>
                      </div>

                      <div style={{ fontSize: '0.8rem', color: '#cbd5e1', fontWeight: 600 }}>
                        {solved
                          ? `${formatSolveDuration(d.solveMs)} · ${isSv ? 'Bas' : 'Base'} ${d.baseScore}${d.timeBonus > 0 ? ` + ⚡ ${isSv ? 'Snabbast' : 'Fastest'} ${d.timeBonus}` : ''}`
                          : d.status === 'surrendered'
                            ? isSv ? 'Gav upp' : 'Gave up'
                            : isSv ? 'Tiden tog slut' : 'Time up'}
                      </div>

                      {(d.cluesUsed.length > 0 || wrongNames.length > 0) && (
                        <div style={{ fontSize: '0.76rem', color: '#94a3b8', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                          {d.cluesUsed.length > 0 && (
                            <span>🔍 {d.cluesUsed.length} {isSv ? 'ledtr.' : 'clues'}</span>
                          )}
                          {wrongNames.length > 0 && (
                            <span style={{ color: '#fca5a5' }}>
                              ❌ {wrongNames.join(', ')}{extraWrong}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // STEP 2: LEADERBOARD / FINISHED PODIUM
  // ---------------------------------------------------------------------------
  const isFinished = snapshot.phase === 'finished';
  const topScore = Math.max(1, snapshot.teams[0]?.totalScore ?? 1);
  const qNum = snapshot.questionNumber ?? 0;
  const qTot = snapshot.totalQuestions ?? snapshot.totalRounds;

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 60%, #172554 100%)',
        color: '#fff',
        padding: '28px 40px',
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <Trophy size={34} style={{ color: '#fbbf24' }} />
          <div>
            <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#fbbf24', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              {isFinished
                ? isSv ? 'SLUTRESULTAT' : 'FINAL STANDINGS'
                : qNum === 0
                  ? isSv ? 'STÄLLNING EFTER TESTFRÅGA' : 'STANDINGS AFTER TEST QUESTION'
                  : snapshot.mode === 'mixed'
                  ? isSv
                    ? `STÄLLNING EFTER FRÅGA ${qNum} AV ${qTot}`
                    : `STANDINGS AFTER QUESTION ${qNum} OF ${qTot}`
                  : snapshot.mode === 'music'
                  ? isSv
                    ? `STÄLLNING EFTER LÅT ${qNum} AV ${qTot}`
                    : `STANDINGS AFTER TRACK ${qNum} OF ${qTot}`
                  : isSv
                    ? `STÄLLNING EFTER FRÅGA ${qNum} AV ${qTot}`
                    : `STANDINGS AFTER ROUND ${qNum} OF ${qTot}`}
            </div>
            <h1 className="serif-font" style={{ margin: 0, fontSize: '2rem', fontWeight: 900 }}>
              {snapshot.name}
            </h1>
          </div>
        </div>
        {utilityBar}
      </header>

      {/* Topp-3 prispall vid slutresultat */}
      {isFinished && snapshot.teams.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '16px', maxWidth: '900px', width: '100%', margin: '0 auto' }}>
          {[snapshot.teams[1], snapshot.teams[0], snapshot.teams[2]].map((team, slotIdx) => {
            if (!team) return <div key={slotIdx} />;
            const medal = slotIdx === 1 ? '🥇' : slotIdx === 0 ? '🥈' : '🥉';
            const height = slotIdx === 1 ? '160px' : slotIdx === 0 ? '130px' : '110px';
            return (
              <div
                key={team.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'flex-end',
                  alignItems: 'center',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: '2.4rem', marginBottom: '4px' }}>{medal}</div>
                <div style={{ fontWeight: 900, fontSize: '1.2rem', marginBottom: '8px' }}>{team.name}</div>
                <div
                  style={{
                    width: '100%',
                    height,
                    borderRadius: '18px 18px 8px 8px',
                    background: `linear-gradient(180deg, ${team.color}, rgba(15,23,42,0.9))`,
                    border: '2px solid rgba(255,255,255,0.25)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '12px',
                  }}
                >
                  <div style={{ fontSize: '1.8rem', fontWeight: 900 }}>{team.totalScore} p</div>
                  <div style={{ fontSize: '0.85rem', color: '#e2e8f0', fontWeight: 700 }}>
                    {snapshot.mode === 'music'
                      ? `${team.musicHitsCount ?? 0}/${qTot * 2} ${isSv ? 'rätt' : 'hits'}`
                      : `${team.solvedCount}/${qTot} ${isSv ? 'rätt' : 'solved'}`}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Tvåkolumnsvy: Ställning till vänster, Höjdpunkter + Upptäckta hittills till höger */}
      <div
        style={{
          maxWidth: '1380px',
          width: '100%',
          margin: '0 auto',
          display: 'grid',
          gridTemplateColumns: 'minmax(480px, 1.3fr) minmax(340px, 0.9fr)',
          gap: '24px',
          alignItems: 'start',
        }}
      >
        {/* VÄNSTER: Fullständig tabell */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
          {snapshot.mode === 'music' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '0.76rem', color: '#94a3b8', paddingLeft: '4px' }}>
              <span style={{ fontWeight: 700 }}>
                {isSv ? 'Prickar (övre: Artist · undre: Låttitel):' : 'Dots (top: Artist · bottom: Title):'}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '999px', background: '#22c55e', border: '1px solid #86efac' }} />
                Intro
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '999px', background: '#38bdf8', border: '1px solid #7dd3fc' }} />
                {isSv ? 'Refräng' : 'Chorus'}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '999px', background: 'rgba(148, 163, 184, 0.35)', border: '1px solid rgba(148, 163, 184, 0.4)' }} />
                {isSv ? 'Fel' : 'Wrong'}
              </span>
            </div>
          )}
          {snapshot.teams.map((t) => {
            const pct = Math.max(8, Math.round((t.totalScore / topScore) * 100));
            const delta = t.prevRank !== null ? t.prevRank - t.rank : 0;
            const leaderScore = snapshot.teams[0]?.totalScore ?? 0;
            const gapToLeader = leaderScore - t.totalScore;
            return (
              <div
                key={t.id}
                style={{
                  position: 'relative',
                  background: 'rgba(255, 255, 255, 0.08)',
                  borderRadius: '14px',
                  padding: '13px 18px',
                  overflow: 'hidden',
                  border: t.rank === 1 ? '2px solid #fbbf24' : '1px solid rgba(255,255,255,0.14)',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: `${pct}%`,
                    background: `${t.color}33`,
                    transition: 'width 0.6s ease',
                  }}
                />
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                    <span style={{ width: '34px', fontSize: '1.3rem', fontWeight: 900, color: t.rank === 1 ? '#fbbf24' : '#cbd5e1', flexShrink: 0 }}>
                      #{t.rank}
                    </span>
                    <span style={{ width: '13px', height: '13px', borderRadius: '999px', background: t.color, flexShrink: 0 }} />
                    <span style={{ fontSize: '1.18rem', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t.name}
                    </span>
                    {delta !== 0 && (
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: '999px',
                          fontSize: '0.76rem',
                          fontWeight: 800,
                          background: delta > 0 ? 'rgba(34, 197, 94, 0.25)' : 'rgba(239, 68, 68, 0.25)',
                          color: delta > 0 ? '#86efac' : '#fca5a5',
                          flexShrink: 0,
                        }}
                      >
                        {delta > 0 ? `↑${delta}` : `↓${Math.abs(delta)}`}
                      </span>
                    )}
                    {(t.currentStreak ?? 0) >= 2 && (
                      <span
                        title={isSv ? `${t.currentStreak} rätt i rad` : `${t.currentStreak} in a row`}
                        style={{
                          padding: '2px 8px',
                          borderRadius: '999px',
                          fontSize: '0.75rem',
                          fontWeight: 800,
                          background: 'rgba(245, 158, 11, 0.24)',
                          color: '#fde68a',
                          border: '1px solid rgba(245, 158, 11, 0.4)',
                          flexShrink: 0,
                        }}
                      >
                        🔥 {t.currentStreak}
                      </span>
                    )}
                    {snapshot.mode === 'music' && t.musicRoundOutcomes && t.musicRoundOutcomes.length > 0 ? (
                      <div style={{ display: 'inline-flex', flexDirection: 'column', gap: '3px', flexShrink: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#94a3b8', width: '10px' }} title="Artist">
                            A
                          </span>
                          {t.musicRoundOutcomes.map((m, rIdx) => {
                            const bg = m.artist === 'part1' ? '#22c55e' : m.artist === 'part2' ? '#38bdf8' : 'rgba(148, 163, 184, 0.3)';
                            const bd = m.artist === 'part1' ? '#86efac' : m.artist === 'part2' ? '#7dd3fc' : 'rgba(148, 163, 184, 0.4)';
                            const lbl = m.artist === 'part1' ? 'Intro' : m.artist === 'part2' ? (isSv ? 'Refräng' : 'Chorus') : (isSv ? 'Fel' : 'Wrong');
                            return (
                              <span
                                key={`a-${rIdx}`}
                                title={`${isSv ? 'Låt' : 'Track'} ${rIdx + 1} · Artist: ${lbl}`}
                                style={{ width: '8px', height: '8px', borderRadius: '999px', background: bg, border: `1px solid ${bd}` }}
                              />
                            );
                          })}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#94a3b8', width: '10px' }} title={isSv ? 'Låttitel' : 'Title'}>
                            T
                          </span>
                          {t.musicRoundOutcomes.map((m, rIdx) => {
                            const bg = m.title === 'part1' ? '#22c55e' : m.title === 'part2' ? '#38bdf8' : 'rgba(148, 163, 184, 0.3)';
                            const bd = m.title === 'part1' ? '#86efac' : m.title === 'part2' ? '#7dd3fc' : 'rgba(148, 163, 184, 0.4)';
                            const lbl = m.title === 'part1' ? 'Intro' : m.title === 'part2' ? (isSv ? 'Refräng' : 'Chorus') : (isSv ? 'Fel' : 'Wrong');
                            return (
                              <span
                                key={`t-${rIdx}`}
                                title={`${isSv ? 'Låt' : 'Track'} ${rIdx + 1} · ${isSv ? 'Låttitel' : 'Title'}: ${lbl}`}
                                style={{ width: '8px', height: '8px', borderRadius: '999px', background: bg, border: `1px solid ${bd}` }}
                              />
                            );
                          })}
                        </div>
                      </div>
                    ) : t.roundOutcomes && t.roundOutcomes.length > 0 ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        {t.roundOutcomes.map((outcome, rIdx) => (
                          <span
                            key={rIdx}
                            title={`${isSv ? 'Fråga' : 'Round'} ${rIdx + 1}: ${outcome === 'solved' ? (isSv ? 'Rätt' : 'Solved') : (isSv ? 'Missad' : 'Missed')}`}
                            style={{
                              width: '9px',
                              height: '9px',
                              borderRadius: '999px',
                              background: outcome === 'solved' ? '#22c55e' : 'rgba(148, 163, 184, 0.35)',
                              border: outcome === 'solved' ? '1px solid #86efac' : '1px solid rgba(148, 163, 184, 0.4)',
                            }}
                          />
                        ))}
                      </span>
                    ) : null}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexShrink: 0 }}>
                    {!isFinished && t.lastRoundScore !== undefined && (
                      <span style={{ fontSize: '0.9rem', fontWeight: 800, color: t.lastRoundSolved ? '#86efac' : '#94a3b8' }}>
                        {t.lastRoundSolved ? `+${t.lastRoundScore} p` : '+0 p'}
                      </span>
                    )}
                    {t.rank > 1 && gapToLeader > 0 && (
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#94a3b8' }}>
                        -{gapToLeader} p
                      </span>
                    )}
                    <span
                      title={snapshot.mode === 'music' ? (isSv ? 'Antal rätt (Artist + Låttitel)' : 'Correct answers (Artist + Title)') : undefined}
                      style={{ fontSize: '0.84rem', color: '#cbd5e1', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      <CheckCircle2 size={14} />
                      {snapshot.mode === 'music' && t.musicRoundOutcomes
                        ? `${t.musicHitsCount ?? 0}/${t.musicRoundOutcomes.length * 2}`
                        : snapshot.unifiedRoundHistory
                          ? `${t.solvedCount}/${isFinished ? (snapshot.totalQuestions ?? snapshot.unifiedRoundHistory.length) : snapshot.unifiedRoundHistory.length}`
                          : `${t.solvedCount}/${isFinished ? (snapshot.totalQuestions ?? snapshot.totalRounds) : (snapshot.roundHistory?.length ?? qNum)}`}
                    </span>
                    <span style={{ fontSize: '1.4rem', fontWeight: 900, minWidth: '84px', textAlign: 'right' }}>
                      {t.totalScore} p
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* HÖGER: Höjdpunkter + Upptäckta hittills */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', minWidth: 0 }}>
          {snapshot.highlights &&
            (snapshot.highlights.fastestSolve ||
              snapshot.highlights.sharpestTeam ||
              snapshot.highlights.bestStreakTeam ||
              snapshot.highlights.mostGuessesTeam) && (
              <section
                style={{
                  background: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  borderRadius: '16px',
                  padding: '16px',
                }}
              >
                <div
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    color: '#fbbf24',
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                    marginBottom: '12px',
                  }}
                >
                  {isSv ? 'Matchens höjdpunkter' : 'Game Highlights'}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
                  {snapshot.highlights.fastestSolve && (
                    <div
                      style={{
                        background: 'rgba(15, 23, 42, 0.55)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        borderRadius: '12px',
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#94a3b8', marginBottom: '4px' }}>
                        ⚡ {isSv ? 'Snabbaste lösning' : 'Fastest Solve'}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 900, fontSize: '0.96rem' }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '999px', background: snapshot.highlights.fastestSolve.teamColor, flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {snapshot.highlights.fastestSolve.teamName}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#86efac', fontWeight: 700, marginTop: '2px' }}>
                        {formatSolveDuration(snapshot.highlights.fastestSolve.solveMs)} · #{snapshot.highlights.fastestSolve.roundIndex + 1}
                      </div>
                    </div>
                  )}

                  {snapshot.highlights.sharpestTeam && (
                    <div
                      style={{
                        background: 'rgba(15, 23, 42, 0.55)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        borderRadius: '12px',
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#94a3b8', marginBottom: '4px' }}>
                        🎯 {isSv ? 'Skarpaste detektiv' : 'Sharpest Detective'}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 900, fontSize: '0.96rem' }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '999px', background: snapshot.highlights.sharpestTeam.teamColor, flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {snapshot.highlights.sharpestTeam.teamName}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#93c5fd', fontWeight: 700, marginTop: '2px' }}>
                        {snapshot.highlights.sharpestTeam.avgClues}{' '}
                        {snapshot.highlights.sharpestTeam.avgClues === 1
                          ? isSv ? 'ledtråd/rätt' : 'clue/solve'
                          : isSv ? 'ledtrådar/rätt' : 'clues/solve'}
                      </div>
                    </div>
                  )}

                  {snapshot.highlights.bestStreakTeam && (
                    <div
                      style={{
                        background: 'rgba(15, 23, 42, 0.55)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        borderRadius: '12px',
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#94a3b8', marginBottom: '4px' }}>
                        🔥 {isSv ? 'Längsta svit' : 'Best Streak'}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 900, fontSize: '0.96rem' }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '999px', background: snapshot.highlights.bestStreakTeam.teamColor, flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {snapshot.highlights.bestStreakTeam.teamName}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#fde68a', fontWeight: 700, marginTop: '2px' }}>
                        {snapshot.highlights.bestStreakTeam.streak} {isSv ? 'rätt i rad' : 'in a row'}
                      </div>
                    </div>
                  )}

                  {snapshot.highlights.mostGuessesTeam && (
                    <div
                      style={{
                        background: 'rgba(15, 23, 42, 0.55)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        borderRadius: '12px',
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#94a3b8', marginBottom: '4px' }}>
                        🎲 {isSv ? 'Flest vilda gissningar' : 'Most Bold Guesses'}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 900, fontSize: '0.96rem' }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '999px', background: snapshot.highlights.mostGuessesTeam.teamColor, flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {snapshot.highlights.mostGuessesTeam.teamName}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#fca5a5', fontWeight: 700, marginTop: '2px' }}>
                        {snapshot.highlights.mostGuessesTeam.wrongGuesses}{' '}
                        {snapshot.highlights.mostGuessesTeam.wrongGuesses === 1
                          ? isSv ? 'felgissning' : 'wrong guess'
                          : isSv ? 'felgissningar' : 'wrong guesses'}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

          {snapshot.mode === 'music' && snapshot.musicRoundHistory && snapshot.musicRoundHistory.length > 0 && (
            <section
              style={{
                background: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                borderRadius: '16px',
                padding: '16px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#c4b5fd', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  🎵 {isSv ? 'Låtar hittills' : 'Songs So Far'}
                </span>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#94a3b8' }}>
                  {snapshot.musicRoundHistory.length}/{snapshot.totalQuestions ?? snapshot.totalRounds}
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '460px', overflowY: 'auto' }}>
                {snapshot.musicRoundHistory.map((m, histIdx) => (
                  <div
                    key={m.roundIndex}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: '9px 11px',
                      borderRadius: '12px',
                      background: 'rgba(15, 23, 42, 0.55)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      {m.imageUrl && (
                        <img
                          src={m.imageUrl}
                          alt={m.artist}
                          style={{
                            width: '44px',
                            height: '44px',
                            borderRadius: '50%',
                            objectFit: 'cover',
                            objectPosition: 'center 20%',
                            border: '2px solid rgba(251, 191, 36, 0.7)',
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#fbbf24' }}>#{histIdx + 1}</span>
                          <span style={{ fontWeight: 800, fontSize: '0.94rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {m.title}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.76rem', color: '#94a3b8', marginTop: '2px' }}>
                          {m.artist} · {m.solvedAnyCount}/{m.totalTeams} {isSv ? 'poäng' : 'scored'}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      {(() => {
                        const spotifyUrl = resolveSpotifyTrackUrl(m);
                        if (!spotifyUrl) return null;
                        return (
                          <a
                            href={spotifyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={isSv ? 'Lyssna på Spotify' : 'Listen on Spotify'}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '3px 8px',
                              borderRadius: '999px',
                              background: 'rgba(29, 185, 84, 0.22)',
                              border: '1px solid rgba(29, 185, 84, 0.5)',
                              color: '#86efac',
                              textDecoration: 'none',
                              fontSize: '0.7rem',
                              fontWeight: 800,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <ExternalLink size={11} />
                            <span>Spotify</span>
                          </a>
                        );
                      })()}
                      {m.topTeamName && m.topScore !== undefined && (
                        <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#86efac', whiteSpace: 'nowrap' }}>
                          {m.topTeamName} ({m.topScore} p)
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {snapshot.unifiedRoundHistory && snapshot.unifiedRoundHistory.length > 0 && (
            <>
              {snapshot.progression && snapshot.progression.roundNumbers.length >= 3 && snapshot.progression.series.length > 0 && (
                <section
                  style={{
                    background: 'rgba(255, 255, 255, 0.06)',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    borderRadius: '16px',
                    padding: '16px',
                  }}
                >
                  <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#93c5fd', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '10px' }}>
                    📈 {isSv ? 'Poängutveckling' : 'Score Progression'}
                  </div>
                  {(() => {
                    const { roundNumbers, series, maxPoints } = snapshot.progression!;
                    const w = 440;
                    const h = 165;
                    const padL = 32;
                    const padR = 14;
                    const padT = 12;
                    const padB = 22;
                    const plotW = w - padL - padR;
                    const plotH = h - padT - padB;
                    const niceMax = Math.max(10, Math.ceil(maxPoints / 10) * 10);
                    const toX = (i: number) => padL + (i / Math.max(1, roundNumbers.length - 1)) * plotW;
                    const toY = (v: number) => padT + plotH - (v / niceMax) * plotH;
                    return (
                      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
                        {[0, Math.round(niceMax / 2), niceMax].map((tick) => (
                          <g key={tick}>
                            <line x1={padL} y1={toY(tick)} x2={w - padR} y2={toY(tick)} stroke="rgba(148,163,184,0.22)" strokeDasharray="3 3" />
                            <text x={padL - 6} y={toY(tick) + 4} textAnchor="end" fontSize="10" fill="#94a3b8" fontWeight="700">{tick}</text>
                          </g>
                        ))}
                        {roundNumbers.map((rn, idx) => (
                          <text key={rn} x={toX(idx)} y={h - 5} textAnchor="middle" fontSize="10" fill="#94a3b8" fontWeight="700">
                            {rn === 0 ? '0' : `#${rn}`}
                          </text>
                        ))}
                        {series.map((s) => {
                          const d = s.points
                            .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(pt).toFixed(1)}`)
                            .join(' ');
                          const lastPt = s.points[s.points.length - 1] ?? 0;
                          return (
                            <g key={s.teamId}>
                              <path d={d} fill="none" stroke={s.teamColor} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
                              <circle cx={toX(s.points.length - 1)} cy={toY(lastPt)} r="4" fill={s.teamColor} stroke="#0f172a" strokeWidth="1.5" />
                            </g>
                          );
                        })}
                      </svg>
                    );
                  })()}
                </section>
              )}

              <section
                style={{
                  background: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  borderRadius: '16px',
                  padding: '16px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#cbd5e1', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                    {isSv ? 'Spelade frågor hittills' : 'Played Questions'}
                  </span>
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#94a3b8' }}>
                    {snapshot.unifiedRoundHistory.length}/{snapshot.totalQuestions ?? snapshot.unifiedRoundHistory.length}
                  </span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '380px', overflowY: 'auto' }}>
                  {snapshot.unifiedRoundHistory.map((h) => {
                    const icon =
                      h.kind === 'geo'
                        ? '🗺️'
                        : h.kind === 'music'
                          ? '🎵'
                          : h.kind === 'confidence'
                            ? '🎯'
                            : h.kind === 'portrait'
                              ? '🖼️'
                              : h.kind === 'true_false'
                                ? '⚖️'
                                : '🔗';
                    const geoPerson = h.kind === 'geo' ? peopleById.get(h.personId ?? h.title) : undefined;
                    const title =
                      h.kind === 'geo'
                        ? (geoPerson ? loc(geoPerson.name, lang, h.personId ?? h.title) : (h.personId ?? h.title))
                        : h.title;
                    const geoLifespan = geoPerson
                      ? `${geoPerson.birthDate.year}–${geoPerson.deathDate?.year ?? ''}`
                      : '';
                    const tfAnswerBadge =
                      h.kind === 'true_false'
                        ? h.answerSummary === 'Sant'
                          ? isSv ? '✓ Sant' : '✓ True'
                          : isSv ? '✗ Falskt' : '✗ False'
                        : '';
                    return (
                      <div
                        key={h.itemId}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          padding: '9px 11px',
                          borderRadius: '12px',
                          background: 'rgba(15, 23, 42, 0.55)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                          {geoPerson?.image?.thumb ? (
                            <img
                              src={geoPerson.image.thumb}
                              alt={title}
                              style={{
                                width: '42px',
                                height: '42px',
                                borderRadius: '50%',
                                objectFit: 'cover',
                                objectPosition: 'center 20%',
                                border: '2px solid rgba(251, 191, 36, 0.7)',
                                flexShrink: 0,
                              }}
                            />
                          ) : (
                            <span style={{ fontSize: '1.05rem', flexShrink: 0 }}>{icon}</span>
                          )}
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 800, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              <span style={{ color: '#fbbf24', marginRight: '6px' }}>#{h.roundNumber}</span>
                              {title}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.75rem', color: '#94a3b8', flexWrap: 'wrap' }}>
                              {geoLifespan && <span>{geoLifespan}</span>}
                              {tfAnswerBadge && (
                                <span style={{ color: h.answerSummary === 'Sant' ? '#86efac' : '#fca5a5', fontWeight: 800 }}>
                                  {tfAnswerBadge}
                                </span>
                              )}
                              <span style={{ color: h.solvedCount > 0 ? '#86efac' : '#94a3b8', fontWeight: 700 }}>
                                {h.solvedCount}/{h.totalTeams} {h.kind === 'geo' || h.kind === 'true_false' ? (isSv ? 'rätt' : 'correct') : (isSv ? 'poäng' : 'scored')}
                              </span>
                            </div>
                          </div>
                        </div>
                        {(h.topTeamName || h.fastestTeamName) && (
                          <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#86efac', whiteSpace: 'nowrap', flexShrink: 0 }}>
                            {h.kind === 'geo' && h.fastestTeamName && h.fastestSolveMs !== undefined
                              ? `${h.fastestTeamName}${h.topScore !== undefined ? ` (+${h.topScore} p` : ' ('}${h.topScore !== undefined ? ' · ' : ''}${formatSolveDuration(h.fastestSolveMs)})`
                              : h.topTeamName && h.topScore !== undefined
                                ? `${h.topTeamName} (+${h.topScore} p)`
                                : null}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}

          {snapshot.roundHistory && snapshot.roundHistory.length > 0 && (
            <section
              style={{
                background: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                borderRadius: '16px',
                padding: '16px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '12px',
                }}
              >
                <span
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    color: '#cbd5e1',
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                  }}
                >
                  {isSv ? 'Upptäckta hittills' : 'Discovered So Far'}
                </span>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#94a3b8' }}>
                  {snapshot.roundHistory.length}/{snapshot.totalQuestions ?? snapshot.totalRounds}
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '9px', maxHeight: '460px', overflowY: 'auto' }}>
                {snapshot.roundHistory.map((h) => {
                  const person = peopleById.get(h.personId);
                  const personName = person ? loc(person.name, lang, h.personId) : h.personId;
                  const lifespan = person
                    ? `${person.birthDate.year}–${person.deathDate?.year ?? ''}`
                    : '';
                  return (
                    <div
                      key={h.roundIndex}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '11px',
                        padding: '9px 11px',
                        borderRadius: '12px',
                        background: 'rgba(15, 23, 42, 0.55)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                      }}
                    >
                      {person?.image?.thumb ? (
                        <img
                          src={person.image.thumb}
                          alt={personName}
                          style={{
                            width: '44px',
                            height: '44px',
                            borderRadius: '50%',
                            objectFit: 'cover',
                            objectPosition: 'center 20%',
                            border: '2px solid rgba(251, 191, 36, 0.7)',
                            flexShrink: 0,
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            width: '44px',
                            height: '44px',
                            borderRadius: '50%',
                            background: 'rgba(255,255,255,0.12)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 900,
                            fontSize: '0.9rem',
                            flexShrink: 0,
                          }}
                        >
                          #{h.roundIndex + 1}
                        </div>
                      )}

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#fbbf24', flexShrink: 0 }}>
                            #{h.roundIndex + 1}
                          </span>
                          <span style={{ fontWeight: 800, fontSize: '0.96rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {personName}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.76rem', color: '#94a3b8', marginTop: '2px', flexWrap: 'wrap' }}>
                          {lifespan && <span>{lifespan}</span>}
                          <span style={{ color: h.solvedCount > 0 ? '#86efac' : '#94a3b8', fontWeight: 700 }}>
                            {h.solvedCount}/{h.totalTeams} {isSv ? 'rätt' : 'solved'}
                          </span>
                          {h.fastestTeamName && h.fastestSolveMs !== undefined && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#cbd5e1', fontWeight: 700 }}>
                              <span style={{ width: '6px', height: '6px', borderRadius: '999px', background: h.fastestTeamColor || '#fbbf24' }} />
                              {h.fastestTeamName} ({formatSolveDuration(h.fastestSolveMs)})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
