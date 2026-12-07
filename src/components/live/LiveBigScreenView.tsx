import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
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
import { TIME_BONUS_POINTS_PER_SECOND } from '../../../shared/liveRoom.ts';
import { generateQrDataUrl, getLiveHubUrl, getLiveJoinUrl } from '../../engine/liveClient.ts';
import { createLiveAudio } from '../../engine/liveAudio.ts';
import { getPersonWikipediaSummary } from '../../engine/wikipedia.ts';
import { useLiveCountdown, useLiveRoom } from '../../hooks/useLiveRoom.ts';
import { JourneyMap, type TeamGhostGuessPin } from '../geoguesser/JourneyMap.tsx';

interface LiveBigScreenViewProps {
  code: string;
  peopleById: Map<string, Person>;
  lang: Lang;
  onToggleLang: () => void;
}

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

export const LiveBigScreenView: React.FC<LiveBigScreenViewProps> = ({
  code,
  peopleById,
  lang,
  onToggleLang,
}) => {
  const isSv = lang === 'sv';
  const { snapshot, status, error, clockOffsetMs } = useLiveRoom(code, 'screen');
  const { remainingSeconds, liveTimeBonus, isPaused, autoEndSeconds } = useLiveCountdown(
    snapshot,
    clockOffsetMs
  );

  const [qrUrl, setQrUrl] = useState<string>('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [wikiBlurb, setWikiBlurb] = useState<string | null>(null);

  const audioRef = useRef<ReturnType<typeof createLiveAudio> | null>(null);
  if (!audioRef.current) {
    audioRef.current = createLiveAudio();
  }
  const [isMuted, setIsMuted] = useState(() => audioRef.current?.isMuted() ?? false);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const prevSnapshotRef = useRef<typeof snapshot>(null);
  const lastTickSecRef = useRef<number | null>(null);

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

  // Nedräknings-tick sista 10 sekunderna
  useEffect(() => {
    if (!snapshot || snapshot.phase !== 'question' || isPaused) return;
    if (remainingSeconds > 0 && remainingSeconds <= 10 && lastTickSecRef.current !== remainingSeconds) {
      lastTickSecRef.current = remainingSeconds;
      audioRef.current?.playCountdownTick(remainingSeconds);
    }
  }, [snapshot, isPaused, remainingSeconds]);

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
          <h1 className="serif-font" style={{ fontSize: '1.8rem', marginBottom: '10px' }}>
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
  const maxTimePot = snapshot.roundDurationSeconds * TIME_BONUS_POINTS_PER_SECOND;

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
  // LOBBY
  // ---------------------------------------------------------------------------
  if (snapshot.phase === 'lobby') {
    return (
      <div
        style={{
          minHeight: '100dvh',
          background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
          color: '#fff',
          padding: '28px 36px',
          display: 'flex',
          flexDirection: 'column',
          gap: '24px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
          <div>
            <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#fbbf24', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              LIVSLINJEN · {isSv ? 'LIVE LAGSPEL' : 'LIVE TEAM MODE'}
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
              padding: '28px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '18px',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.35)',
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

            <div style={{ display: 'flex', gap: '16px', fontSize: '0.9rem', fontWeight: 700, color: '#475569' }}>
              <span>🧭 {snapshot.totalRounds} {isSv ? 'frågor' : 'rounds'}</span>
              <span>·</span>
              <span>⏱️ {formatTime(snapshot.roundDurationSeconds)} / {isSv ? 'fråga' : 'round'} (+{maxTimePot}p)</span>
            </div>
          </div>

          {/* Höger: Anslutna lag */}
          <div
            style={{
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              borderRadius: '24px',
              padding: '28px',
              display: 'flex',
              flexDirection: 'column',
              gap: '20px',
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
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: '1.25rem', fontWeight: 600, border: '2px dashed rgba(255,255,255,0.16)', borderRadius: '18px' }}>
                {isSv ? 'Inga lag har gått med ännu...' : 'No teams have joined yet...'}
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '14px', alignContent: 'start' }}>
                {snapshot.teams.map((t) => (
                  <div
                    key={t.id}
                    style={{
                      background: 'rgba(255, 255, 255, 0.1)',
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
                    <span style={{ fontSize: '1.15rem', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t.name}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // ACTIVE QUESTION
  // ---------------------------------------------------------------------------
  if (snapshot.phase === 'question' && currentPerson) {
    const isUrgent = remainingSeconds <= 15 && !isPaused;
    const freeCategories = currentPerson.categories?.length ? currentPerson.categories : (['other'] as const);
    const freeCitizenship = currentPerson.citizenship.map((c) => loc(c.name, lang)).filter(Boolean);

    return (
      <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', background: '#0f172a', overflow: 'hidden' }}>
        {/* Högkontrast topp-HUD */}
        <header
          style={{
            background: '#0f172a',
            color: '#fff',
            padding: '12px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
            borderBottom: '1px solid rgba(255,255,255,0.12)',
            zIndex: 1000,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ padding: '6px 14px', borderRadius: '10px', background: 'rgba(255,255,255,0.1)', fontWeight: 800, fontSize: '1.05rem' }}>
              {isSv ? `Fråga ${snapshot.roundIndex + 1} / ${snapshot.totalRounds}` : `Round ${snapshot.roundIndex + 1} / ${snapshot.totalRounds}`}
            </div>
            <div style={{ fontSize: '0.95rem', color: '#cbd5e1', fontWeight: 700 }}>
              {snapshot.name} · <span style={{ fontFamily: 'monospace', color: '#fbbf24' }}>{snapshot.code}</span>
            </div>
          </div>

          {/* Centrerad Timer + Tidsbonus */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
            {isPaused ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 18px', borderRadius: '12px', background: '#f59e0b', color: '#0f172a', fontWeight: 900, fontSize: '1.4rem' }}>
                <Pause size={22} />
                <span>{isSv ? 'PAUSAD' : 'PAUSED'}</span>
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '10px',
                  padding: '6px 20px',
                  minWidth: '156px',
                  borderRadius: '14px',
                  background: isUrgent ? '#dc2626' : 'rgba(255,255,255,0.1)',
                  border: `2px solid ${isUrgent ? '#fca5a5' : 'rgba(255,255,255,0.18)'}`,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontVariantNumeric: 'tabular-nums',
                  fontSize: '2.1rem',
                  fontWeight: 900,
                  lineHeight: 1,
                }}
              >
                <Clock size={24} />
                <span>{formatTime(remainingSeconds)}</span>
              </div>
            )}

            <div
              style={{
                padding: '7px 16px',
                minWidth: '124px',
                textAlign: 'center',
                borderRadius: '12px',
                background: 'rgba(251, 191, 36, 0.16)',
                border: '1px solid rgba(251, 191, 36, 0.45)',
                color: '#fde68a',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontVariantNumeric: 'tabular-nums',
                fontWeight: 800,
                fontSize: '1.05rem',
              }}
            >
              ⏱️ +{liveTimeBonus} p
            </div>

            {autoEndSeconds !== null && (
              <div style={{ padding: '6px 12px', borderRadius: '10px', background: '#16a34a', color: '#fff', fontWeight: 800, fontSize: '0.9rem' }}>
                {isSv ? `Alla klara! (${autoEndSeconds}s)` : `All done! (${autoEndSeconds}s)`}
              </div>
            )}
          </div>

          {utilityBar}
        </header>

        {/* Full-bleed karta */}
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          <JourneyMap
            currentPerson={currentPerson}
            lang={lang}
            isMobile={false}
            rightPaddingPx={70}
            isSolved={false}
            isSurrendered={false}
            wrongGuesses={[]}
            showGhostPins={false}
            onToggleGhostPins={() => {}}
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
        </div>

        {/* Bottenremsa: Lagstatus utan spoilers */}
        <footer
          style={{
            background: '#0f172a',
            borderTop: '1px solid rgba(255,255,255,0.12)',
            padding: '10px 20px',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '10px',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          {snapshot.teams.map((t) => {
            const solved = t.currentStatus === 'solved';
            const gaveUp = t.currentStatus === 'surrendered' || t.currentStatus === 'timeout';
            return (
              <div
                key={t.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '8px 14px',
                  borderRadius: '12px',
                  background: solved ? 'rgba(22, 163, 74, 0.22)' : gaveUp ? 'rgba(100, 116, 139, 0.25)' : 'rgba(255,255,255,0.08)',
                  border: `2px solid ${solved ? '#22c55e' : t.color}`,
                  color: '#fff',
                  minWidth: '170px',
                }}
              >
                <span style={{ width: '11px', height: '11px', borderRadius: '999px', background: t.color, flexShrink: 0 }} />
                <span style={{ fontWeight: 800, fontSize: '0.95rem', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {t.name}
                </span>
                <span style={{ fontSize: '0.8rem', color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {t.currentCluesCount > 0 && <span>🔍{t.currentCluesCount}</span>}
                  {t.currentWrongCount > 0 && <span>❌{t.currentWrongCount}</span>}
                  <span>{solved ? '✅' : gaveUp ? '🏳️' : '🤔'}</span>
                </span>
              </div>
            );
          })}
        </footer>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // STEP 1: ANSWER REVEAL + ALL TEAMS GHOST GUESSES MAP
  // ---------------------------------------------------------------------------
  if (snapshot.phase === 'reveal' && currentPerson) {
    const pName = loc(currentPerson.name, lang, isSv ? 'Okänd' : 'Unknown');
    const pDesc = loc(currentPerson.description, lang);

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
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ padding: '5px 12px', borderRadius: '9px', background: '#c59b27', color: '#fff', fontWeight: 900, fontSize: '0.92rem' }}>
              {isSv ? `FACIT · Fråga ${snapshot.roundIndex + 1}/${snapshot.totalRounds}` : `ANSWER · Round ${snapshot.roundIndex + 1}/${snapshot.totalRounds}`}
            </span>
            <span style={{ color: '#cbd5e1', fontWeight: 700 }}>{snapshot.name}</span>
          </div>
          {utilityBar}
        </header>

        <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 420px' }}>
          <div style={{ position: 'relative', minHeight: 0 }}>
            <JourneyMap
              currentPerson={currentPerson}
              lang={lang}
              isMobile={false}
              rightPaddingPx={60}
              isSolved={true}
              isSurrendered={false}
              wrongGuesses={[]}
              showGhostPins={true}
              onToggleGhostPins={() => {}}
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
                👻 {isSv ? `${teamGhostGuesses.length} felgissningar utplacerade på kartan` : `${teamGhostGuesses.length} team wrong guesses plotted`}
              </div>
            )}
          </div>

          {/* Högerpanel: Rätt svar + alla lags poäng */}
          <aside
            style={{
              background: '#fcf9f2',
              borderLeft: '2px solid var(--border-color)',
              padding: '20px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
              {currentPerson.image?.thumb ? (
                <img
                  src={currentPerson.image.thumb}
                  alt={pName}
                  style={{ width: '82px', height: '82px', borderRadius: '50%', objectFit: 'cover', objectPosition: 'center 20%', border: '3px solid var(--accent-gold)', flexShrink: 0 }}
                />
              ) : (
                <div style={{ width: '82px', height: '82px', borderRadius: '50%', background: '#e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '2rem', flexShrink: 0 }}>
                  👤
                </div>
              )}
              <div>
                <h2 className="serif-font" style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: 'var(--text-primary)' }}>
                  {pName}
                </h2>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--accent-blue)', marginTop: '2px' }}>
                  {currentPerson.birthDate.year} – {currentPerson.deathDate?.year ?? (isSv ? 'nu levande' : 'living')}
                </div>
                {pDesc && (
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: '4px' }}>{pDesc}</div>
                )}
              </div>
            </div>

            {wikiBlurb && (
              <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--text-primary)', background: '#fff', padding: '12px', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                {wikiBlurb.length > 280 ? `${wikiBlurb.slice(0, 277)}...` : wikiBlurb}
              </p>
            )}

            <div>
              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px' }}>
                {isSv ? 'Omgångens resultat' : 'Round Results'}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                {(snapshot.revealDetails ?? []).map((d) => {
                  const solved = d.status === 'solved';
                  return (
                    <div
                      key={d.teamId}
                      style={{
                        background: '#fff',
                        border: `1.5px solid ${solved ? '#86efac' : 'var(--border-color)'}`,
                        borderLeft: `5px solid ${d.teamColor}`,
                        borderRadius: '11px',
                        padding: '9px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {d.teamName}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          {solved
                            ? `${formatSolveDuration(d.solveMs)} · ${isSv ? 'Bas' : 'Base'} ${d.baseScore} + ${isSv ? 'Tid' : 'Time'} ${d.timeBonus}`
                            : d.status === 'surrendered'
                            ? isSv ? 'Gav upp' : 'Gave up'
                            : isSv ? 'Tiden tog slut' : 'Time up'}
                        </div>
                      </div>
                      <div style={{ fontWeight: 900, fontSize: '1.05rem', color: solved ? '#16a34a' : '#94a3b8', flexShrink: 0 }}>
                        {solved ? `+${d.roundScore}` : '0'} p
                      </div>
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
                : isSv
                ? `STÄLLNING EFTER FRÅGA ${snapshot.roundIndex + 1} AV ${snapshot.totalRounds}`
                : `STANDINGS AFTER ROUND ${snapshot.roundIndex + 1} OF ${snapshot.totalRounds}`}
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
                    {team.solvedCount}/{snapshot.totalRounds} {isSv ? 'rätt' : 'solved'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Fullständig tabell */}
      <div style={{ maxWidth: '960px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {snapshot.teams.map((t) => {
          const pct = Math.max(8, Math.round((t.totalScore / topScore) * 100));
          const delta = t.prevRank !== null ? t.prevRank - t.rank : 0;
          return (
            <div
              key={t.id}
              style={{
                position: 'relative',
                background: 'rgba(255, 255, 255, 0.08)',
                borderRadius: '14px',
                padding: '14px 20px',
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
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
                  <span style={{ width: '36px', fontSize: '1.35rem', fontWeight: 900, color: t.rank === 1 ? '#fbbf24' : '#cbd5e1' }}>
                    #{t.rank}
                  </span>
                  <span style={{ width: '14px', height: '14px', borderRadius: '999px', background: t.color, flexShrink: 0 }} />
                  <span style={{ fontSize: '1.25rem', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {t.name}
                  </span>
                  {delta !== 0 && (
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: '999px',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        background: delta > 0 ? 'rgba(34, 197, 94, 0.25)' : 'rgba(239, 68, 68, 0.25)',
                        color: delta > 0 ? '#86efac' : '#fca5a5',
                      }}
                    >
                      {delta > 0 ? `↑${delta}` : `↓${Math.abs(delta)}`}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '18px', flexShrink: 0 }}>
                  {!isFinished && t.lastRoundScore !== undefined && (
                    <span style={{ fontSize: '0.95rem', fontWeight: 800, color: t.lastRoundSolved ? '#86efac' : '#94a3b8' }}>
                      {t.lastRoundSolved ? `+${t.lastRoundScore} p` : '+0 p'}
                    </span>
                  )}
                  <span style={{ fontSize: '0.85rem', color: '#cbd5e1', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <CheckCircle2 size={14} />
                    {t.solvedCount}/{isFinished ? snapshot.totalRounds : snapshot.roundIndex + 1}
                  </span>
                  <span style={{ fontSize: '1.45rem', fontWeight: 900, minWidth: '90px', textAlign: 'right' }}>
                    {t.totalScore} p
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
