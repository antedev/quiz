import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  QrCode,
  Trash2,
  Tv,
  Users,
} from 'lucide-react';
import { loc, type Lang, type Person } from '../../types/person.ts';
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
import { useLiveRoom } from '../../hooks/useLiveRoom.ts';
import { useMusicDocumentTitle } from '../../hooks/useDocumentTitle.ts';
import { GeoHostPanel } from './GeoHostPanel.tsx';
import { MusicHostPanel } from './MusicHostPanel.tsx';
import { IntroHostPanel } from './IntroHostPanel.tsx';
import { ConfidenceHostPanel } from './ConfidenceHostPanel.tsx';
import { PortraitHostPanel } from './PortraitHostPanel.tsx';
import { MatchHostPanel } from './MatchHostPanel.tsx';
import { TrueFalseHostPanel } from './TrueFalseHostPanel.tsx';
import { TestQuestionBanner } from './TestQuestionBanner.tsx';
import { getQuizItemKindLabel } from '../../../shared/quizPack.ts';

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
      return clue ?? (isSv ? 'ledtråd' : 'clue');
  }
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

  useEffect(() => {
    if (!snapshot || snapshot.phase === 'lobby' || snapshot.phase === 'finished' || typeof window === 'undefined') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [snapshot?.phase]);

  const handleSwitchToMusic = async (resetScores = false, selectedTracks?: MusicTrack[]) => {
    setMusicSwitchBusy(true);
    setActionError(null);
    try {
      const tracks: MusicTrack[] =
        selectedTracks && selectedTracks.length > 0
          ? selectedTracks
          : snapshot?.hostQueuedMusicTracks && snapshot.hostQueuedMusicTracks.length > 0
            ? snapshot.hostQueuedMusicTracks
            : await fetchDefaultMusicTracks();
      await runAction({ action: 'switch_to_music', tracks, resetScores });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Kunde inte starta musikquiz');
    } finally {
      setMusicSwitchBusy(false);
    }
  };
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);
  const [announceText, setAnnounceText] = useState('');
  const [showPlaylist, setShowPlaylist] = useState(false);
  const [adjustingTeamId, setAdjustingTeamId] = useState<string | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('');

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
          <h1 style={{ margin: '0 0 8px', fontSize: '1.3rem', fontWeight: 800 }}>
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
          <h1 style={{ fontWeight: 800 }}>{isSv ? 'Rummet hittades inte' : 'Room not found'}</h1>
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

  const isLastRound = snapshot.roundIndex + 1 >= snapshot.totalRounds;
  void isLastRound;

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
                  : snapshot.phase === 'intro'
                  ? isSv ? 'Startsida' : 'Intro'
                  : snapshot.currentRoundIsTest
                  ? isSv ? '🧪 Testfråga (0 p)' : '🧪 Test question (0 pts)'
                  : `${snapshot.mode === 'music' ? (isSv ? 'Låt' : 'Track') : (isSv ? 'Fråga' : 'Round')} ${snapshot.questionNumber || snapshot.roundIndex + 1}/${snapshot.totalQuestions ?? snapshot.totalRounds}`}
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

        {/* Testfråga-markering */}
        {snapshot.currentRoundIsTest && snapshot.phase !== 'lobby' && snapshot.phase !== 'finished' && (
          <TestQuestionBanner variant="host" isSv={isSv} />
        )}

        {/* Primära styrkontroller */}
        {snapshot.phase === 'lobby' && snapshot.hostPlaylist && snapshot.hostPlaylist.length > 0 ? (
          <section style={{ background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '18px', padding: '20px', boxShadow: 'var(--shadow-sm)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
              <div>
                <h2 className="serif-font" style={{ margin: 0, fontSize: '1.25rem' }}>{snapshot.name}</h2>
                <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {snapshot.totalQuestions ?? snapshot.totalRounds} {isSv ? 'frågor i batteriet' : 'questions in pack'}
                  {snapshot.totalTestQuestions && snapshot.totalTestQuestions > 0
                    ? ` + ${snapshot.totalTestQuestions} ${isSv ? 'testfråga' : 'test'}`
                    : ''}{' '}
                  · {snapshot.teams.length} {isSv ? 'lag anslutna' : 'teams joined'}
                </div>
              </div>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => runAction({ action: 'start' })}
                style={{
                  padding: '12px 22px',
                  borderRadius: '12px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #15803d, #16a34a)',
                  color: '#fff',
                  fontWeight: 900,
                  fontSize: '0.96rem',
                  cursor: 'pointer',
                }}
              >
                ▶ {isSv ? 'Starta quizet' : 'Start Quiz'}
              </button>
            </div>
          </section>
        ) : snapshot.phase === 'intro' && snapshot.activeIntro ? (
          <IntroHostPanel intro={snapshot.activeIntro} isSv={isSv} actionBusy={actionBusy} onAction={runAction} />
        ) : snapshot.phase === 'confidence' && snapshot.activeConfidenceRound ? (
          <ConfidenceHostPanel snapshot={snapshot} isSv={isSv} actionBusy={actionBusy} onAction={runAction} />
        ) : snapshot.phase === 'portrait' && snapshot.activePortraitRound ? (
          <PortraitHostPanel snapshot={snapshot} isSv={isSv} actionBusy={actionBusy} clockOffsetMs={clockOffsetMs} onAction={runAction} />
        ) : snapshot.phase === 'match' && snapshot.activeMatchRound ? (
          <MatchHostPanel snapshot={snapshot} isSv={isSv} actionBusy={actionBusy} onAction={runAction} />
        ) : snapshot.phase === 'true_false' && snapshot.activeTrueFalseRound ? (
          <TrueFalseHostPanel snapshot={snapshot} isSv={isSv} actionBusy={actionBusy} clockOffsetMs={clockOffsetMs} onAction={runAction} />
        ) : (snapshot.mode === 'music' || snapshot.currentItemKind === 'music') && snapshot.phase !== 'finished' && snapshot.phase !== 'leaderboard' ? (
          <>
            <MusicHostPanel
              snapshot={snapshot}
              isSv={isSv}
              actionBusy={actionBusy}
              clockOffsetMs={clockOffsetMs}
              onAction={runAction}
            />
          </>
        ) : snapshot.hostPlaylist && (snapshot.phase === 'leaderboard' || snapshot.phase === 'finished') ? (
          <section style={{ background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '16px', padding: '16px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ fontWeight: 800, fontSize: '0.96rem', color: snapshot.phase === 'finished' ? '#166534' : '#0f172a' }}>
              {snapshot.phase === 'finished'
                ? isSv ? '🏆 Quizet är avslutat!' : '🏆 Quiz finished!'
                : isSv ? '📊 Ställning visas på storskärmen' : '📊 Standings showing on big screen'}
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {snapshot.phase === 'leaderboard' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => runAction({ action: 'next_round' })}
                  style={{ padding: '10px 18px', borderRadius: '10px', border: 'none', background: 'linear-gradient(135deg, #1e3a8a, #2563eb)', color: '#fff', fontWeight: 800, cursor: 'pointer' }}
                >
                  {isSv ? 'Nästa punkt i batteriet →' : 'Next item →'}
                </button>
              )}
              {snapshot.phase === 'finished' && (
                <button
                  type="button"
                  onClick={() => onNavigate('/live/control')}
                  style={{ padding: '10px 18px', borderRadius: '10px', border: 'none', background: 'var(--accent-blue)', color: '#fff', fontWeight: 800, cursor: 'pointer' }}
                >
                  {isSv ? 'Skapa nytt spel' : 'Host New Game'}
                </button>
              )}
            </div>
          </section>
        ) : snapshot.mode === 'music' ? (
          <>
            <MusicHostPanel
              snapshot={snapshot}
              isSv={isSv}
              actionBusy={actionBusy}
              clockOffsetMs={clockOffsetMs}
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
          </>
        ) : (
          <GeoHostPanel
            snapshot={snapshot}
            peopleById={peopleById}
            lang={lang}
            isSv={isSv}
            actionBusy={actionBusy}
            musicSwitchBusy={musicSwitchBusy}
            clockOffsetMs={clockOffsetMs}
            onAction={runAction}
            onSwitchToMusic={handleSwitchToMusic}
            onCreateNew={() => onNavigate('/live/control')}
          />
        )}
        {actionError && (
          <div style={{ fontSize: '0.82rem', color: '#991b1b', fontWeight: 700 }}>{actionError}</div>
        )}

        {/* Spellista / Frågeväljare för blandade batterier */}
        {snapshot.hostPlaylist && snapshot.hostPlaylist.length > 0 && (
          <section style={{ background: '#fff', border: '1.5px solid var(--border-color)', borderRadius: '16px', padding: '14px 16px', boxShadow: 'var(--shadow-sm)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <div style={{ fontWeight: 800, fontSize: '0.95rem', color: '#0f172a' }}>
                📋 {isSv ? `Spellista (${snapshot.hostPlaylist.filter((p) => p.played).length}/${snapshot.hostPlaylist.length} visade)` : `Playlist (${snapshot.hostPlaylist.length})`}
              </div>
              <button
                type="button"
                onClick={() => setShowPlaylist((v) => !v)}
                style={{ padding: '5px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: '#f8fafc', color: '#475569', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}
              >
                {showPlaylist ? (isSv ? 'Dölj' : 'Hide') : (isSv ? 'Visa / Hoppa till fråga' : 'Show / Jump')}
              </button>
            </div>
            {showPlaylist && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px', maxHeight: '300px', overflowY: 'auto' }}>
                {snapshot.hostPlaylist.map((entry) => {
                  const isCurrent = snapshot.currentItemId === entry.id && snapshot.phase !== 'lobby';
                  const label =
                    entry.kind === 'geo'
                      ? (() => {
                          const p = peopleById.get(entry.label);
                          return p ? loc(p.name, lang) : entry.label;
                        })()
                      : entry.label;
                  return (
                    <div
                      key={entry.id}
                      style={{
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '7px 10px',
                        borderRadius: '10px',
                        background: isCurrent
                          ? '#eff6ff'
                          : entry.isTest
                            ? '#fffbeb'
                            : entry.kind === 'intro'
                              ? '#f8fafc'
                              : '#fff',
                        border: `1px solid ${isCurrent ? '#60a5fa' : entry.isTest ? '#f59e0b' : '#e2e8f0'}`,
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {entry.isTest && (
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', background: '#fef3c7', border: '1px solid #f59e0b', color: '#92400e', flexShrink: 0 }}>
                              🧪 {isSv ? 'Test' : 'Test'}
                            </span>
                          )}
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {entry.played ? '✓ ' : ''}
                            {label}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 700 }}>
                          {getQuizItemKindLabel(entry.kind, lang)}
                        </div>
                      </div>
                      {entry.kind !== 'intro' && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => runAction({ action: 'toggle_test_round', itemIndex: entry.index })}
                          title={isSv ? 'Växla testfråga (0 p)' : 'Toggle test question (0 pts)'}
                          style={{
                            padding: '5px 8px',
                            borderRadius: '8px',
                            border: `1px solid ${entry.isTest ? '#f59e0b' : '#cbd5e1'}`,
                            background: entry.isTest ? '#fef3c7' : '#fff',
                            color: entry.isTest ? '#92400e' : '#64748b',
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          🧪
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => runAction({ action: 'start_item', itemIndex: entry.index })}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '8px',
                          border: isCurrent ? '1px solid #93c5fd' : 'none',
                          background: isCurrent ? '#fff' : '#1e3a8a',
                          color: isCurrent ? '#1e3a8a' : '#fff',
                          fontSize: '0.74rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        {isCurrent ? (isSv ? 'Aktiv' : 'Active') : (isSv ? 'Starta' : 'Start')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Live-utrop */}
        <section style={{ background: '#fff', border: '1px solid var(--border-color)', borderRadius: '14px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!announceText.trim()) return;
              void runAction({ action: 'announce', text: announceText.trim() }).then(() => setAnnounceText(''));
            }}
            style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}
          >
            <input
              type="text"
              value={announceText}
              onChange={(e) => setAnnounceText(e.target.value)}
              placeholder={isSv ? 'Skicka live-utrop till storskärm & mobiler...' : 'Send announcement to screen & phones...'}
              maxLength={180}
              style={{ flex: 1, minWidth: '180px', padding: '8px 11px', borderRadius: '9px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
            />
            <button
              type="submit"
              disabled={actionBusy || !announceText.trim()}
              style={{ padding: '8px 14px', borderRadius: '9px', border: 'none', background: '#0f172a', color: '#fff', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
            >
              📣 {isSv ? 'Skicka' : 'Send'}
            </button>
            {snapshot.announcement && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => runAction({ action: 'clear_announcement' })}
                style={{ padding: '8px 12px', borderRadius: '9px', border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}
              >
                {isSv ? 'Rensa utrop' : 'Clear'}
              </button>
            )}
          </form>
        </section>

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
                          {snapshot.phase === 'lobby' || snapshot.phase === 'intro' || snapshot.phase === 'leaderboard' || snapshot.phase === 'finished'
                            ? ''
                            : snapshot.phase === 'true_false' && snapshot.activeTrueFalseRound
                              ? (() => {
                                  const res = snapshot.activeTrueFalseRound.results?.find((r) => r.teamId === t.teamId);
                                  if (snapshot.activeTrueFalseRound.status === 'revealed') {
                                    return res ? (res.correct ? `✅ +${res.points}p` : '❌ 0p') : '—';
                                  }
                                  return snapshot.activeTrueFalseRound.answeredTeamIds.includes(t.teamId) ? '✅' : '🤔';
                                })()
                              : snapshot.phase === 'confidence' && snapshot.activeConfidenceRound
                                ? (() => {
                                    const res = snapshot.activeConfidenceRound.results?.find((r) => r.teamId === t.teamId);
                                    if (snapshot.activeConfidenceRound.status === 'revealed') {
                                      return res ? (res.hit ? `✅ +${res.points}p` : '❌ 0p') : '—';
                                    }
                                    return snapshot.activeConfidenceRound.answeredTeamIds.includes(t.teamId) ? '✅' : '🤔';
                                  })()
                                : snapshot.phase === 'portrait' && snapshot.activePortraitRound
                                  ? (() => {
                                      const res = snapshot.activePortraitRound.results?.find((r) => r.teamId === t.teamId);
                                      if (snapshot.activePortraitRound.status === 'revealed') {
                                        return res ? (res.correct ? `✅ +${res.points}p` : '❌ 0p') : '—';
                                      }
                                      return snapshot.activePortraitRound.answeredTeams.some((a) => a.teamId === t.teamId) ? '✅' : '🤔';
                                    })()
                                  : snapshot.phase === 'match' && snapshot.activeMatchRound
                                    ? (() => {
                                        const res = snapshot.activeMatchRound.results?.find((r) => r.teamId === t.teamId);
                                        if (snapshot.activeMatchRound.status === 'revealed') {
                                          return res ? `${res.correctCount}/${res.totalPairs} (+${res.points}p)` : '—';
                                        }
                                        return snapshot.activeMatchRound.answeredTeamIds.includes(t.teamId) ? '✅' : '🤔';
                                      })()
                                    : snapshot.mode === 'music' || snapshot.currentItemKind === 'music'
                                      ? (() => {
                                          const st = snapshot.musicTeamStatuses?.find((s) => s.teamId === t.teamId);
                                          const hasAny = st && (st.hasPart1Artist || st.hasPart1Title || st.hasPart2Artist || st.hasPart2Title);
                                          return hasAny ? '✅' : '—';
                                        })()
                                      : t.status === 'solved'
                                        ? `✅ +${t.roundScore}p${t.timeBonus > 0 ? ' ⚡' : ''}${t.solveMs !== null ? ` (${(t.solveMs / 1000).toFixed(1)}s)` : ''}`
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
                              🔍 {t.cluesUsed.map((c) => formatClueLabel(c, isSv)).join(', ')}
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

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => runAction({ action: 'adjust_score', teamId: t.teamId, delta: -1 })}
                        title={isSv ? '-1 poäng' : '-1 point'}
                        style={{ width: '26px', height: '26px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 900, cursor: 'pointer' }}
                      >
                        −
                      </button>
                      <span style={{ fontWeight: 900, fontSize: '0.96rem', minWidth: '48px', textAlign: 'center' }}>
                        {t.totalScore} p
                        {(t.scoreAdjustment ?? 0) !== 0 && (
                          <span style={{ display: 'block', fontSize: '0.66rem', color: '#64748b', fontWeight: 700 }}>
                            ({(t.scoreAdjustment ?? 0) > 0 ? `+${t.scoreAdjustment}` : t.scoreAdjustment} just.)
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => runAction({ action: 'adjust_score', teamId: t.teamId, delta: 1 })}
                        title={isSv ? '+1 poäng' : '+1 point'}
                        style={{ width: '26px', height: '26px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 900, cursor: 'pointer' }}
                      >
                        +
                      </button>
                      {adjustingTeamId === t.teamId ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const n = Number(adjustDelta);
                            if (!Number.isInteger(n) || n === 0) return;
                            void runAction({ action: 'adjust_score', teamId: t.teamId, delta: n }).then(() => {
                              setAdjustingTeamId(null);
                              setAdjustDelta('');
                            });
                          }}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                        >
                          <input
                            type="number"
                            value={adjustDelta}
                            onChange={(e) => setAdjustDelta(e.target.value)}
                            placeholder="±p"
                            style={{ width: '54px', padding: '3px 5px', borderRadius: '6px', border: '1px solid #93c5fd', fontSize: '0.76rem' }}
                          />
                          <button type="submit" disabled={actionBusy} style={{ padding: '4px 7px', borderRadius: '6px', border: 'none', background: '#1e3a8a', color: '#fff', fontWeight: 700, fontSize: '0.72rem', cursor: 'pointer' }}>
                            OK
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustingTeamId(t.teamId);
                            setAdjustDelta('');
                          }}
                          title={isSv ? 'Justera valfri poäng' : 'Adjust custom score'}
                          style={{ padding: '4px 7px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontWeight: 700, fontSize: '0.72rem', cursor: 'pointer' }}
                        >
                          ±p
                        </button>
                      )}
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
                else if (ev.type === 'clue') text = isSv ? `öppnade ledtråd (${formatClueLabel(ev.detail, true)})` : `unlocked clue (${formatClueLabel(ev.detail, false)})`;
                else if (ev.type === 'wrong_guess') {
                  const gp = ev.detail ? peopleById.get(ev.detail) : undefined;
                  const gName = gp ? loc(gp.name, lang) : ev.detail ?? '';
                  text = isSv ? `gissade fel: ${gName}` : `guessed wrong: ${gName}`;
                } else if (ev.type === 'solved') text = isSv ? `klarade frågan! (+${ev.detail} p)` : `solved it! (+${ev.detail} p)`;
                else if (ev.type === 'surrendered') text = isSv ? 'gav upp' : 'gave up';
                else if (ev.type === 'kicked') text = isSv ? 'togs bort' : 'was removed';
                else if (ev.type === 'score_adjusted') text = isSv ? `poäng justerad: ${ev.detail ?? ''}` : `score adjusted: ${ev.detail ?? ''}`;
                else if (ev.type === 'confidence_answered') text = isSv ? 'skickade in intervallgissning' : 'submitted confidence guess';
                else if (ev.type === 'portrait_answered') text = isSv ? `svarade på Vem är det? (${ev.detail ?? ''})` : `answered Who is it? (${ev.detail ?? ''})`;
                else if (ev.type === 'match_answered') text = isSv ? 'skickade in ihopparning' : 'submitted match pairs';
                else if (ev.type === 'true_false_answered') text = isSv ? 'svarade på Sant eller falskt' : 'answered True or False';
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
