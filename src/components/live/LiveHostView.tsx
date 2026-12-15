import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  Music,
  Pause,
  Play,
  Plus,
  QrCode,
  SkipForward,
  Trash2,
  Trophy,
  Tv,
  Users,
} from 'lucide-react';
import { loc, QUIZ_CATEGORIES, type Lang, type Person } from '../../types/person.ts';
import type { HostActionRequest } from '../../../shared/liveRoom.ts';
import type { MusicTrack } from '../../../shared/musicQuiz.ts';
import {
  fetchDefaultMusicTracks,
  generateQrDataUrl,
  getLiveHostUrl,
  getLiveJoinUrl,
  getLiveScreenUrl,
  loadHostToken,
  saveHostSession,
  sendHostAction,
} from '../../engine/liveClient.ts';
import { useLiveCountdown, useLiveRoom } from '../../hooks/useLiveRoom.ts';
import { useMusicDocumentTitle } from '../../hooks/useDocumentTitle.ts';
import { MusicHostPanel } from './MusicHostPanel.tsx';

interface LiveHostViewProps {
  code: string;
  tokenFromUrl: string | null;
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

export const LiveHostView: React.FC<LiveHostViewProps> = ({
  code,
  tokenFromUrl,
  peopleById,
  lang,
  onToggleLang,
  onNavigate,
}) => {
  const isSv = lang === 'sv';

  const [hostToken, setHostToken] = useState<string | null>(() => {
    if (tokenFromUrl) {
      saveHostSession(code, tokenFromUrl, code);
      return tokenFromUrl;
    }
    return loadHostToken(code);
  });

  useEffect(() => {
    if (tokenFromUrl) {
      saveHostSession(code, tokenFromUrl, code);
      setHostToken(tokenFromUrl);
      if (typeof window !== 'undefined' && window.location.search) {
        window.history.replaceState(null, '', `/live/${code}/host`);
      }
    }
  }, [code, tokenFromUrl]);

  const { snapshot, setSnapshot, status, error, clockOffsetMs } = useLiveRoom(code, 'host', hostToken);
  const { remainingSeconds, liveTimeBonus, isPaused } = useLiveCountdown(snapshot, clockOffsetMs);
  useMusicDocumentTitle(snapshot?.mode === 'music');

  useEffect(() => {
    if (snapshot && hostToken) {
      saveHostSession(snapshot.code, hostToken, snapshot.name);
    }
  }, [snapshot?.code, snapshot?.name, hostToken]);

  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [hostQrUrl, setHostQrUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [musicSwitchBusy, setMusicSwitchBusy] = useState(false);
  const [showTeamsPanel, setShowTeamsPanel] = useState(false);
  const [failedImgId, setFailedImgId] = useState<string | null>(null);

  useEffect(() => {
    if (!snapshot || snapshot.phase === 'lobby' || snapshot.phase === 'finished' || typeof window === 'undefined') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [snapshot?.phase]);

  const handleSwitchToMusic = async () => {
    setMusicSwitchBusy(true);
    setActionError(null);
    try {
      const tracks: MusicTrack[] = await fetchDefaultMusicTracks();
      await runAction({ action: 'switch_to_music', tracks });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Kunde inte starta musikquiz');
    } finally {
      setMusicSwitchBusy(false);
    }
  };
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);

  const screenUrl = useMemo(() => getLiveScreenUrl(code), [code]);
  const joinUrl = useMemo(() => getLiveJoinUrl(code), [code]);
  const hostMobileUrl = useMemo(() => getLiveHostUrl(code, hostToken ?? undefined), [code, hostToken]);

  useEffect(() => {
    if (!showSharePanel || !hostToken) return;
    generateQrDataUrl(hostMobileUrl)
      .then(setHostQrUrl)
      .catch(() => setHostQrUrl(''));
  }, [showSharePanel, hostMobileUrl, hostToken]);

  const copyText = (key: string, text: string) => {
    const done = () => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1800);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, () => window.prompt('', text));
    } else {
      window.prompt('', text);
    }
  };

  const runAction = async (req: HostActionRequest) => {
    if (!hostToken) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const next = await sendHostAction(code, hostToken, req);
      setSnapshot(next);
      setConfirmKickId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : isSv ? 'Åtgärden misslyckades.' : 'Action failed.');
    } finally {
      setActionBusy(false);
    }
  };

  if (!hostToken || error === 'unauthorized') {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)', padding: '20px' }}>
        <div style={{ maxWidth: '420px', background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '18px', padding: '24px', textAlign: 'center', boxShadow: 'var(--shadow-md)' }}>
          <h1 className="serif-font" style={{ margin: '0 0 8px', fontSize: '1.3rem' }}>
            {isSv ? 'Saknar Quizmaster-nyckel' : 'Missing Host Token'}
          </h1>
          <p style={{ margin: '0 0 16px', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            {isSv
              ? 'Öppna Quizmaster-länken från enheten som skapade rummet, eller skanna QR-koden under "Mobilkontroll".'
              : 'Open the host link from the device that created the room, or scan the QR code under "Share & Phone Control".'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/live/control')}
            style={{ padding: '10px 16px', borderRadius: '10px', border: 'none', background: 'var(--accent-blue)', color: '#fff', fontWeight: 700 }}
          >
            {isSv ? 'Till Live Control' : 'Back to Live Control'}
          </button>
        </div>
      </div>
    );
  }

  if (error === 'not_found') {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)', padding: '20px' }}>
        <div style={{ textAlign: 'center' }}>
          <h1 className="serif-font">{isSv ? 'Rummet hittades inte' : 'Room not found'}</h1>
          <button
            type="button"
            onClick={() => onNavigate('/live/control')}
            style={{ marginTop: '12px', padding: '10px 16px', borderRadius: '10px', border: 'none', background: 'var(--accent-blue)', color: '#fff', fontWeight: 700 }}
          >
            {isSv ? 'Till /live/control' : 'Go to /live/control'}
          </button>
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)' }}>
        <div style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>
          {status === 'reconnecting'
            ? isSv ? 'Återansluter...' : 'Reconnecting...'
            : isSv ? 'Laddar Quizmaster-vy...' : 'Loading Host Controller...'}
        </div>
      </div>
    );
  }

  const currentPerson = snapshot.currentPersonId ? peopleById.get(snapshot.currentPersonId) ?? null : null;
  const isLastRound = snapshot.roundIndex + 1 >= snapshot.totalRounds;

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--bg-primary)', paddingBottom: '40px', overflowY: 'auto' }}>
      {/* Toppmeny */}
      <header style={{ background: '#0f172a', color: '#fff', padding: '12px 16px', position: 'sticky', top: 0, zIndex: 60 }}>
        <div style={{ maxWidth: '960px', margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              style={{
                fontFamily: 'ui-monospace, monospace',
                fontWeight: 900,
                fontSize: '1rem',
                letterSpacing: '0.14em',
                padding: '4px 10px',
                borderRadius: '8px',
                background: '#fbbf24',
                color: '#0f172a',
              }}
            >
              {snapshot.code}
            </span>
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.92rem', lineHeight: 1.15 }}>{snapshot.name}</div>
              <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>
                {isSv ? 'Quizmaster' : 'Host'} ·{' '}
                {snapshot.phase === 'lobby'
                  ? 'Lobby'
                  : snapshot.phase === 'finished'
                  ? isSv ? 'Avslutad' : 'Finished'
                  : `${snapshot.mode === 'music' ? (isSv ? 'Låt' : 'Track') : (isSv ? 'Fråga' : 'Round')} ${snapshot.roundIndex + 1}/${snapshot.totalRounds}`}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <a
              href={screenUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                padding: '6px 11px',
                borderRadius: '8px',
                background: 'var(--accent-blue)',
                color: '#fff',
                textDecoration: 'none',
                fontWeight: 800,
                fontSize: '0.78rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <Tv size={14} />
              <span>{isSv ? 'Storskärm' : 'Big Screen'}</span>
              <ExternalLink size={12} />
            </a>

            <button
              type="button"
              onClick={() => setShowSharePanel((v) => !v)}
              style={{
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid rgba(255,255,255,0.2)',
                background: showSharePanel ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.08)',
                color: '#fff',
                fontWeight: 700,
                fontSize: '0.78rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <QrCode size={14} />
              <span>{isSv ? 'Dela / Mobil' : 'Share'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleLang}
              style={{
                padding: '6px 9px',
                borderRadius: '8px',
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(255,255,255,0.08)',
                color: '#fff',
                fontWeight: 700,
                fontSize: '0.76rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <Globe size={13} />
              {lang.toUpperCase()}
            </button>
          </div>
        </div>
      </header>

      <main style={{ maxWidth: '960px', margin: '0 auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Dela / Mobilkontroll-panel */}
        {showSharePanel && (
          <section style={{ background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '16px', padding: '16px', boxShadow: 'var(--shadow-sm)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', alignItems: 'center' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ fontWeight: 800, fontSize: '0.9rem' }}>
                {isSv ? 'Länkar till rummet' : 'Room Links'}
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => copyText('screen', screenUrl)}
                  style={{ padding: '7px 12px', borderRadius: '9px', border: '1px solid var(--border-color)', background: '#faf6ed', fontWeight: 700, fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  {copiedKey === 'screen' ? <Check size={14} color="#16a34a" /> : <Copy size={14} />}
                  {isSv ? 'Kopiera storskärmslänk' : 'Copy Big Screen URL'}
                </button>
                <button
                  type="button"
                  onClick={() => copyText('join', joinUrl)}
                  style={{ padding: '7px 12px', borderRadius: '9px', border: '1px solid var(--border-color)', background: '#faf6ed', fontWeight: 700, fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  {copiedKey === 'join' ? <Check size={14} color="#16a34a" /> : <Copy size={14} />}
                  {isSv ? 'Kopiera lag-länk' : 'Copy Team Join URL'}
                </button>
              </div>
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {isSv
                  ? 'Skanna QR-koden bredvid med din mobil om du vill styra spelet från mobilen medan storskärmen står på en dator/TV.'
                  : 'Scan the QR code with your phone to control the game from your pocket while the big screen runs on a TV/laptop.'}
              </p>
            </div>
            {hostQrUrl && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                <img src={hostQrUrl} alt="Host QR" style={{ width: '130px', height: '130px', borderRadius: '10px', border: '1px solid var(--border-color)' }} />
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                  {isSv ? 'Quizmaster på mobil' : 'Host on Phone'}
                </span>
              </div>
            )}
          </section>
        )}

        {/* Primära styrkontroller */}
        {snapshot.mode === 'music' ? (
          <>
            <MusicHostPanel
              snapshot={snapshot}
              isSv={isSv}
              actionBusy={actionBusy}
              onAction={runAction}
            />
            {snapshot.phase === 'finished' && (
              <section style={{ background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '16px', padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ fontWeight: 800, fontSize: '0.95rem', color: '#166534' }}>
                  🏆 {isSv ? 'Musikquizet är avslutat!' : 'Music Quiz finished!'}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/live/control')}
                  style={{ padding: '10px 18px', borderRadius: '10px', border: 'none', background: 'var(--accent-blue)', color: '#fff', fontWeight: 800 }}
                >
                  {isSv ? 'Skapa nytt spel' : 'Host New Game'}
                </button>
              </section>
            )}
            {actionError && (
              <div style={{ fontSize: '0.82rem', color: '#991b1b', fontWeight: 700 }}>{actionError}</div>
            )}
          </>
        ) : (
        <section style={{ background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '16px', padding: '14px 16px', boxShadow: 'var(--shadow-sm)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {snapshot.phase === 'question' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontVariantNumeric: 'tabular-nums', minWidth: '88px', fontSize: '1.5rem', fontWeight: 900, color: remainingSeconds <= 15 ? '#dc2626' : '#0f172a', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                  <Clock size={18} />
                  {formatTime(remainingSeconds)}
                </span>
                <span style={{ padding: '3px 9px', minWidth: '72px', textAlign: 'center', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontVariantNumeric: 'tabular-nums', borderRadius: '999px', background: '#fef3c7', color: '#92400e', fontWeight: 800, fontSize: '0.8rem' }}>
                  +{liveTimeBonus} p
                </span>
                {isPaused && (
                  <span style={{ padding: '3px 9px', borderRadius: '999px', background: '#fee2e2', color: '#991b1b', fontWeight: 800, fontSize: '0.78rem' }}>
                    {isSv ? 'PAUSAD' : 'PAUSED'}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => runAction({ action: isPaused ? 'resume' : 'pause' })}
                  style={{ padding: '8px 13px', borderRadius: '10px', border: '1px solid var(--border-color)', background: '#faf6ed', fontWeight: 800, fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  {isPaused ? <Play size={14} /> : <Pause size={14} />}
                  {isPaused ? (isSv ? 'Återuppta' : 'Resume') : isSv ? 'Pausa' : 'Pause'}
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => runAction({ action: 'add_time', seconds: 30 })}
                  style={{ padding: '8px 13px', borderRadius: '10px', border: '1px solid var(--border-color)', background: '#faf6ed', fontWeight: 800, fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <Plus size={14} />
                  30s
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => runAction({ action: 'end_round' })}
                  style={{ padding: '8px 14px', borderRadius: '10px', border: 'none', background: '#dc2626', color: '#fff', fontWeight: 800, fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  <SkipForward size={14} />
                  {isSv ? 'Avsluta fråga nu' : 'End Round Now'}
                </button>
              </div>
            </div>
          )}

          {snapshot.phase === 'lobby' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                {snapshot.teams.length === 0
                  ? isSv ? 'Väntar på att lag ska ansluta...' : 'Waiting for teams to join...'
                  : isSv ? `${snapshot.teams.length} lag redo att starta!` : `${snapshot.teams.length} team(s) ready!`}
              </div>
              <button
                type="button"
                disabled={actionBusy || snapshot.teams.length === 0}
                onClick={() => runAction({ action: 'start' })}
                style={{
                  padding: '11px 20px',
                  borderRadius: '11px',
                  border: 'none',
                  background: snapshot.teams.length === 0 ? '#cbd5e1' : 'linear-gradient(135deg, #16a34a, #15803d)',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: '0.95rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                }}
              >
                <Play size={16} />
                {isSv ? 'Starta spelet' : 'Start Game'}
              </button>
            </div>
          )}

          {snapshot.phase === 'reveal' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                {isSv ? 'Facit och allas gissningar visas på storskärmen.' : 'Answer and all team guesses are shown on the big screen.'}
              </div>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => runAction({ action: 'show_leaderboard' })}
                style={{
                  padding: '11px 20px',
                  borderRadius: '11px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: '0.95rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                }}
              >
                <Trophy size={16} />
                {isLastRound
                  ? isSv ? 'Visa slutresultat' : 'Show Final Podium'
                  : isSv ? 'Visa ställning' : 'Show Leaderboard'}
              </button>
            </div>
          )}

          {snapshot.phase === 'leaderboard' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                {isSv
                  ? `Redo för fråga ${snapshot.roundIndex + 2} av ${snapshot.totalRounds}?`
                  : `Ready for round ${snapshot.roundIndex + 2} of ${snapshot.totalRounds}?`}
              </div>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => runAction({ action: 'next_round' })}
                style={{
                  padding: '11px 20px',
                  borderRadius: '11px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #c59b27, #9a7618)',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: '0.95rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                }}
              >
                <span>{isSv ? 'Nästa fråga' : 'Next Question'}</span>
                <ArrowRight size={16} />
              </button>
            </div>
          )}

          {snapshot.phase === 'finished' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ fontWeight: 800, fontSize: '0.95rem', color: '#166534' }}>
                🏆 {isSv ? 'Spelet är avslutat!' : 'Game finished!'}
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={actionBusy || musicSwitchBusy}
                  onClick={handleSwitchToMusic}
                  style={{
                    padding: '10px 18px',
                    borderRadius: '10px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #7c3aed, #5b21b6)',
                    color: '#fff',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <Music size={16} />
                  {musicSwitchBusy
                    ? isSv ? 'Laddar låtar...' : 'Loading tracks...'
                    : isSv ? 'Fortsätt till Musikquiz (behåll lag & poäng)' : 'Continue to Music Quiz (keep teams & scores)'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/live/control')}
                  style={{ padding: '10px 18px', borderRadius: '10px', border: 'none', background: 'var(--accent-blue)', color: '#fff', fontWeight: 800 }}
                >
                  {isSv ? 'Skapa nytt spel' : 'Host New Game'}
                </button>
              </div>
            </div>
          )}

          {actionError && (
            <div style={{ fontSize: '0.82rem', color: '#991b1b', fontWeight: 700 }}>{actionError}</div>
          )}
        </section>
        )}

        {/* Quizmaster Commentary Card (visar facit för kommentering) */}
        {currentPerson && (snapshot.phase === 'question' || snapshot.phase === 'reveal') && (
          <section style={{ background: '#fffbeb', border: '1.5px solid #fcd34d', borderRadius: '16px', padding: '16px', display: 'flex', gap: '14px', alignItems: 'center' }}>
            {currentPerson.image?.thumb && failedImgId !== currentPerson.id ? (
              <img
                src={currentPerson.image.thumb}
                alt={loc(currentPerson.name, lang)}
                onError={() => setFailedImgId(currentPerson.id)}
                style={{ width: '64px', height: '64px', borderRadius: '50%', objectFit: 'cover', objectPosition: 'center 20%', border: '2px solid #f59e0b', flexShrink: 0 }}
              />
            ) : (
              <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.6rem', flexShrink: 0 }}>
                👤
              </div>
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', fontWeight: 800, color: '#b45309', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                <Eye size={13} />
                <span>{isSv ? 'Quizmaster-facit (hemligt för lagen)' : 'Quizmaster Answer (hidden from teams)'}</span>
              </div>
              <div className="serif-font" style={{ fontSize: '1.25rem', fontWeight: 900, color: '#0f172a', marginTop: '2px' }}>
                {loc(currentPerson.name, lang)}{' '}
                <span style={{ fontFamily: 'inherit', fontSize: '0.9rem', fontWeight: 700, color: '#475569' }}>
                  ({currentPerson.birthDate.year}–{currentPerson.deathDate?.year ?? (isSv ? 'nu' : 'now')})
                </span>
              </div>
              <div style={{ fontSize: '0.82rem', color: '#475569', marginTop: '2px' }}>
                {loc(currentPerson.description, lang)}
                {currentPerson.categories?.[0] && (
                  <> · {QUIZ_CATEGORIES[currentPerson.categories[0]]?.[lang] ?? ''}</>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Laglista med PIN, gissningar, poäng & Kick (hopfällbar under aktivt musikquiz) */}
        <section style={{ background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '16px', padding: '16px', boxShadow: 'var(--shadow-sm)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: (snapshot.mode === 'music' && snapshot.phase !== 'lobby' && snapshot.phase !== 'finished' && !showTeamsPanel) ? '0' : '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Users size={17} style={{ color: 'var(--accent-blue)' }} />
              <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>
                {isSv ? `Lag, PIN & Poäng (${snapshot.teams.length})` : `Teams, PIN & Scores (${snapshot.teams.length})`}
              </h2>
            </div>
            {snapshot.mode === 'music' && snapshot.phase !== 'lobby' && snapshot.phase !== 'finished' && (
              <button
                type="button"
                onClick={() => setShowTeamsPanel((v) => !v)}
                style={{
                  padding: '5px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: '#f8fafc',
                  color: '#475569',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {showTeamsPanel ? (isSv ? 'Dölj' : 'Hide') : (isSv ? 'Visa / Hantera' : 'Show / Manage')}
              </button>
            )}
          </div>

          {(snapshot.mode !== 'music' || snapshot.phase === 'lobby' || snapshot.phase === 'finished' || showTeamsPanel) && (snapshot.teams.length === 0 ? (
            <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
              {isSv ? 'Inga lag anslutna ännu.' : 'No teams joined yet.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {(snapshot.hostTeams ?? []).map((t) => {
                const wrongNames = t.wrongGuessIds.map((pid) => {
                  const p = peopleById.get(pid);
                  return p ? loc(p.name, lang) : pid;
                });
                return (
                  <div
                    key={t.teamId}
                    style={{
                      borderTop: '1px solid var(--border-color)',
                      borderRight: '1px solid var(--border-color)',
                      borderBottom: '1px solid var(--border-color)',
                      borderLeft: `5px solid ${t.teamColor}`,
                      borderRadius: '12px',
                      padding: '10px 12px',
                      background: t.status === 'solved' ? '#f0fdf4' : '#faf6ed',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 800, fontSize: '0.94rem' }}>
                          #{t.rank} {t.teamName}
                        </span>
                        <span style={{ fontFamily: 'monospace', fontSize: '0.74rem', fontWeight: 800, padding: '2px 6px', borderRadius: '6px', background: '#e2e8f0', color: '#334155' }}>
                          PIN {t.pin}
                        </span>
                        <span style={{ fontSize: '0.76rem', fontWeight: 700, color: t.status === 'solved' ? '#16a34a' : '#64748b' }}>
                          {snapshot.mode === 'music'
                            ? (() => {
                                const st = snapshot.musicTeamStatuses?.find((s) => s.teamId === t.teamId);
                                const hasAny = st && (st.hasPart1Artist || st.hasPart1Title || st.hasPart2Artist || st.hasPart2Title);
                                return hasAny ? '✅' : '—';
                              })()
                            : t.status === 'solved'
                              ? `✅ +${t.roundScore}p`
                              : t.status === 'surrendered'
                                ? '🏳️'
                                : t.status === 'timeout'
                                  ? '⏰'
                                  : '🤔'}
                        </span>
                      </div>

                      {(t.cluesUsed.length > 0 || wrongNames.length > 0) && snapshot.phase !== 'lobby' && (
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                          {t.cluesUsed.length > 0 && (
                            <span style={{ marginRight: '10px' }}>
                              🔍 {t.cluesUsed.join(', ')}
                            </span>
                          )}
                          {wrongNames.length > 0 && (
                            <span style={{ color: '#b91c1c', fontWeight: 600 }}>
                              ❌ {wrongNames.join(', ')}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ fontWeight: 900, fontSize: '0.96rem' }}>{t.totalScore} p</span>
                      {confirmKickId === t.teamId ? (
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            type="button"
                            onClick={() => runAction({ action: 'kick_team', teamId: t.teamId })}
                            style={{ padding: '4px 8px', borderRadius: '7px', border: 'none', background: '#dc2626', color: '#fff', fontWeight: 700, fontSize: '0.74rem' }}
                          >
                            {isSv ? 'Ta bort' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmKickId(null)}
                            style={{ padding: '4px 8px', borderRadius: '7px', border: '1px solid var(--border-color)', background: '#fff', fontWeight: 700, fontSize: '0.74rem' }}
                          >
                            {isSv ? 'Avbryt' : 'Cancel'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmKickId(t.teamId)}
                          title={isSv ? 'Ta bort lag' : 'Kick team'}
                          style={{ padding: '5px', borderRadius: '7px', border: '1px solid var(--border-color)', background: '#fff', color: '#94a3b8' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </section>

        {/* Aktivitetsflöde */}
        {(snapshot.activityFeed?.length ?? 0) > 0 && (
          <section style={{ background: '#fff', border: '1px solid var(--border-color)', borderRadius: '16px', padding: '14px 16px' }}>
            <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px' }}>
              {isSv ? 'Senaste händelser' : 'Live Activity'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '220px', overflowY: 'auto' }}>
              {snapshot.activityFeed!.map((ev) => {
                let text = '';
                if (ev.type === 'joined') text = isSv ? 'gick med i rummet' : 'joined the room';
                else if (ev.type === 'clue') text = isSv ? `öppnade ledtråd (${ev.detail})` : `unlocked clue (${ev.detail})`;
                else if (ev.type === 'wrong_guess') {
                  const gp = ev.detail ? peopleById.get(ev.detail) : undefined;
                  const gName = gp ? loc(gp.name, lang) : ev.detail ?? '';
                  text = isSv ? `gissade fel: ${gName}` : `guessed wrong: ${gName}`;
                } else if (ev.type === 'solved') text = isSv ? `klarade frågan! (+${ev.detail} p)` : `solved it! (+${ev.detail} p)`;
                else if (ev.type === 'surrendered') text = isSv ? 'gav upp' : 'gave up';
                else if (ev.type === 'kicked') text = isSv ? 'togs bort' : 'was removed';
                else if (ev.type === 'music_locked') {
                  const m = ev.hostMusicMeta;
                  if (m) {
                    const parts: string[] = [];
                    if (m.artistAction === 'locked') {
                      parts.push(isSv ? `låste in Artist: "${m.artistText}"` : `locked in Artist: "${m.artistText}"`);
                    } else if (m.artistAction === 'updated') {
                      parts.push(
                        isSv
                          ? `ändrade Artist → "${m.artistText}"${m.resetArtistTime ? ' (ny tid ⏱)' : ''}`
                          : `updated Artist → "${m.artistText}"${m.resetArtistTime ? ' (time reset ⏱)' : ''}`
                      );
                    } else if (m.artistAction === 'cleared') {
                      parts.push(isSv ? 'rensade Artist' : 'cleared Artist');
                    }

                    if (m.titleAction === 'locked') {
                      parts.push(isSv ? `låste in Låttitel: "${m.titleText}"` : `locked in Title: "${m.titleText}"`);
                    } else if (m.titleAction === 'updated') {
                      parts.push(
                        isSv
                          ? `ändrade Låttitel → "${m.titleText}"${m.resetTitleTime ? ' (ny tid ⏱)' : ''}`
                          : `updated Title → "${m.titleText}"${m.resetTitleTime ? ' (time reset ⏱)' : ''}`
                      );
                    } else if (m.titleAction === 'cleared') {
                      parts.push(isSv ? 'rensade Låttitel' : 'cleared Title');
                    }

                    text = parts.join(' · ');
                  } else {
                    text =
                      ev.detail === 'both'
                        ? isSv ? 'låste in Artist & Titel' : 'locked in Artist & Title'
                        : ev.detail === 'artist'
                          ? isSv ? 'låste in Artist' : 'locked in Artist'
                          : ev.detail === 'title'
                            ? isSv ? 'låste in Titel' : 'locked in Title'
                            : isSv ? 'rensade svar' : 'cleared answer';
                  }
                }

                const m = ev.hostMusicMeta;
                const timeStr = ev.elapsedMs !== undefined ? formatTime(ev.elapsedMs / 1000) : null;

                return (
                  <div key={ev.id} style={{ fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                    {timeStr && (
                      <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.72rem', color: '#94a3b8', flexShrink: 0 }}>
                        {timeStr}
                      </span>
                    )}
                    <span style={{ width: '8px', height: '8px', borderRadius: '999px', background: ev.teamColor, flexShrink: 0 }} />
                    <span style={{ fontWeight: 800 }}>{ev.teamName}</span>
                    {m && (
                      <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', background: '#f1f5f9', color: '#475569' }}>
                        {isSv ? `Låt ${m.trackNumber}` : `Track ${m.trackNumber}`} · {m.phase === 'intro' ? 'Intro' : isSv ? 'Refräng' : 'Chorus'}
                      </span>
                    )}
                    <span style={{ color: 'var(--text-secondary)' }}>{text}</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
