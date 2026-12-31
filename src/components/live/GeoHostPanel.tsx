import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Flag,
  ListChecks,
  Music,
  Pause,
  Play,
  Plus,
  Shuffle,
  SkipForward,
  Trophy,
  Zap,
} from 'lucide-react';
import { loc, QUIZ_CATEGORIES, type Lang, type Person } from '../../types/person.ts';
import {
  FIRST_SOLVE_BONUS,
  getLiveBasePoints,
  type HostActionRequest,
  type LiveRoomSnapshot,
} from '../../../shared/liveRoom.ts';
import type { MusicTrack } from '../../../shared/musicQuiz.ts';
import { fetchDefaultMusicTracks } from '../../engine/liveClient.ts';
import { haversineKm } from '../../engine/guessFeedback.ts';
import { useLiveCountdown } from '../../hooks/useLiveRoom.ts';
import { useDragReorder } from '../../hooks/useDragReorder.tsx';

type SelectableMusicTrack = MusicTrack & { enabled: boolean };

interface GeoHostPanelProps {
  snapshot: LiveRoomSnapshot;
  peopleById: Map<string, Person>;
  lang: Lang;
  isSv: boolean;
  actionBusy: boolean;
  musicSwitchBusy: boolean;
  clockOffsetMs: number;
  onAction: (action: HostActionRequest) => Promise<void>;
  onSwitchToMusic: (resetScores: boolean, selectedTracks?: MusicTrack[]) => Promise<void>;
  onCreateNew: () => void;
}

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function formatTierLabel(tier: string, isSv: boolean): string {
  switch (tier) {
    case 'easy':
      return isSv ? '🌱 Lätt' : '🌱 Easy';
    case 'very_hard':
      return isSv ? '⚡ Mycket svår' : '⚡ Very hard';
    case 'hard':
    case 'medium':
      return isSv ? '🔥 Svår' : '🔥 Hard';
    default:
      return '⭐ Standard';
  }
}

export const GeoHostPanel: React.FC<GeoHostPanelProps> = ({
  snapshot,
  peopleById,
  lang,
  isSv,
  actionBusy,
  musicSwitchBusy,
  clockOffsetMs,
  onAction,
  onSwitchToMusic,
  onCreateNew,
}) => {
  const {
    remainingSeconds,
    isPaused,
    autoEndSeconds,
    isReadyCountdown,
    readyCountdownSeconds,
  } = useLiveCountdown(snapshot, clockOffsetMs);

  const [showQueue, setShowQueue] = useState(false);
  const [confirmEndRound, setConfirmEndRound] = useState(false);
  const [confirmSkipRound, setConfirmSkipRound] = useState(false);
  const [confirmFinishEarly, setConfirmFinishEarly] = useState(false);
  const [resetScoresForMusic, setResetScoresForMusic] = useState(false);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [halftimeTracks, setHalftimeTracks] = useState<SelectableMusicTrack[] | null>(null);
  const [halftimeTracksLoading, setHalftimeTracksLoading] = useState(false);
  const [failedImgId, setFailedImgId] = useState<string | null>(null);

  const halftimeDrag = useDragReorder({
    items: halftimeTracks ?? [],
    onReorder: (next) => setHalftimeTracks(next),
    getLabel: (tr) => `${tr.title} — ${tr.artist}`,
    isSv,
  });

  useEffect(() => {
    if (!showMusicPicker || halftimeTracks !== null) return;
    let cancelled = false;
    setHalftimeTracksLoading(true);
    fetchDefaultMusicTracks()
      .then((defaultTracks) => {
        if (cancelled) return;
        const queued = snapshot.hostQueuedMusicTracks;
        if (queued && queued.length > 0) {
          const queuedIds = new Set(queued.map((t) => t.id));
          const merged: SelectableMusicTrack[] = [
            ...queued.map((t) => ({ ...t, enabled: true })),
            ...defaultTracks
              .filter((t) => !queuedIds.has(t.id))
              .map((t) => ({ ...t, enabled: false })),
          ];
          setHalftimeTracks(merged);
        } else {
          setHalftimeTracks(defaultTracks.map((t) => ({ ...t, enabled: true })));
        }
      })
      .catch(() => {
        if (cancelled) return;
        const queued = snapshot.hostQueuedMusicTracks ?? [];
        setHalftimeTracks(queued.map((t) => ({ ...t, enabled: true })));
      })
      .finally(() => {
        if (!cancelled) setHalftimeTracksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showMusicPicker, halftimeTracks, snapshot.hostQueuedMusicTracks]);

  const prevPhaseRef = useRef(snapshot.phase);
  const [forwardGuardActive, setForwardGuardActive] = useState(false);

  useEffect(() => {
    const order = ['lobby', 'question', 'reveal', 'leaderboard', 'finished'];
    const prevIdx = order.indexOf(prevPhaseRef.current);
    const nextIdx = order.indexOf(snapshot.phase);
    prevPhaseRef.current = snapshot.phase;
    setConfirmEndRound(false);
    setConfirmSkipRound(false);
    setConfirmFinishEarly(false);
    if (prevIdx !== -1 && nextIdx > prevIdx) {
      setForwardGuardActive(true);
      const timer = setTimeout(() => setForwardGuardActive(false), 1200);
      return () => clearTimeout(timer);
    }
    setForwardGuardActive(false);
  }, [snapshot.phase, snapshot.roundIndex]);

  const currentPerson = snapshot.currentPersonId
    ? peopleById.get(snapshot.currentPersonId) ?? null
    : null;
  const isLastRound =
    snapshot.hasMoreQuestions !== undefined
      ? !snapshot.hasMoreQuestions
      : snapshot.roundIndex + 1 >= snapshot.totalRounds;
  const qNum = snapshot.questionNumber || (snapshot.roundIndex + 1);
  const qTot = snapshot.totalQuestions ?? snapshot.totalRounds;
  const isUnified = Boolean(snapshot.hostPlaylist && snapshot.hostPlaylist.length > 0);
  const hostPersonIds = snapshot.hostPersonIds ?? [];

  const solvedCount = snapshot.teams.filter((t) => t.currentStatus === 'solved').length;
  const firstSolver = useMemo(() => {
    const solvedEv = [...(snapshot.activityFeed ?? [])]
      .reverse()
      .find((ev) => ev.type === 'solved');
    return solvedEv ? solvedEv.teamName : null;
  }, [snapshot.activityFeed]);

  const livingCount = useMemo(
    () =>
      hostPersonIds.filter((pid) => {
        const p = peopleById.get(pid);
        return p && !p.deathDate;
      }).length,
    [hostPersonIds, peopleById]
  );

  const steps = [
    { key: 'question' as const, label: isSv ? '1. Fråga' : '1. Question' },
    { key: 'reveal' as const, label: isSv ? '2. Facit' : '2. Reveal' },
    {
      key: 'leaderboard' as const,
      label: isLastRound
        ? isSv ? '3. Slutresultat' : '3. Final'
        : isSv ? '3. Ställning' : '3. Standings',
    },
  ];
  const activeStepIdx =
    snapshot.phase === 'finished' ? 2 : steps.findIndex((s) => s.key === snapshot.phase);

  const renderQueueList = (startIndex: number, allowSkip: boolean) => {
    const items = hostPersonIds
      .map((pid, idx) => ({ pid, idx, person: peopleById.get(pid) ?? null }))
      .filter((x) => x.idx >= startIndex);

    if (items.length === 0) {
      return (
        <div style={{ fontSize: '0.78rem', color: '#94a3b8', fontStyle: 'italic' }}>
          {isSv ? 'Inga fler frågor i kön efter denna.' : 'No more questions queued after this.'}
        </div>
      );
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '240px', overflowY: 'auto' }}>
        {items.map(({ pid, idx, person }) => {
          const pName = person ? loc(person.name, lang, pid) : pid;
          const lifespan = person
            ? `${person.birthDate.year}–${person.deathDate?.year ?? (isSv ? 'nu' : 'now')}`
            : '';
          const canSkipThis = allowSkip && (snapshot.phase !== 'lobby' || hostPersonIds.length > 1);
          const isTestRound = Boolean(snapshot.hostTestRoundIndices?.includes(idx));
          return (
            <div
              key={`${pid}-${idx}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '6px 10px',
                borderRadius: '9px',
                background: isTestRound ? '#fffbeb' : '#f8fafc',
                border: `1px solid ${isTestRound ? '#f59e0b' : '#e2e8f0'}`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <span style={{ fontSize: '0.74rem', fontWeight: 800, color: isTestRound ? '#b45309' : 'var(--accent-blue)', width: '24px', flexShrink: 0 }}>
                  {isTestRound ? '🧪' : `#${idx + 1}`}
                </span>
                {person?.image?.thumb ? (
                  <img
                    src={person.image.thumb}
                    alt={pName}
                    style={{ width: '26px', height: '26px', borderRadius: '50%', objectFit: 'cover', objectPosition: 'center 20%', flexShrink: 0 }}
                  />
                ) : (
                  <div style={{ width: '26px', height: '26px', borderRadius: '50%', background: '#e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem', flexShrink: 0 }}>
                    👤
                  </div>
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {pName}
                  </div>
                  {person && (
                    <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600 }}>
                      {lifespan} · {formatTierLabel(person.tier, isSv)}
                    </div>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                {allowSkip && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void onAction({ action: 'toggle_test_round', roundIndex: idx })}
                    title={isSv ? 'Växla testfråga (0 p)' : 'Toggle test round (0 pts)'}
                    style={{
                      padding: '3px 7px',
                      borderRadius: '6px',
                      border: `1px solid ${isTestRound ? '#f59e0b' : '#cbd5e1'}`,
                      background: isTestRound ? '#fef3c7' : '#fff',
                      color: isTestRound ? '#92400e' : '#64748b',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      cursor: actionBusy ? 'not-allowed' : 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    🧪
                  </button>
                )}
                {canSkipThis && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void onAction({ action: 'skip_geo_round', roundIndex: idx })}
                    style={{
                      padding: '3px 9px',
                      borderRadius: '6px',
                      border: '1px solid #fca5a5',
                      background: '#fef2f2',
                      color: '#b91c1c',
                      fontSize: '0.74rem',
                      fontWeight: 800,
                      cursor: actionBusy ? 'not-allowed' : 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {isSv ? 'Hoppa över' : 'Skip'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <section
        style={{
          background: '#fff',
          border: '1.5px solid var(--border-color)',
          borderRadius: '16px',
          padding: '16px',
          boxShadow: 'var(--shadow-sm)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        {/* 3-stegs förloppsbar under aktivt spel */}
        {snapshot.phase !== 'lobby' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' }}>
            {steps.map((st, idx) => {
              const isDone = activeStepIdx > idx;
              const isActive = activeStepIdx === idx;
              return (
                <div
                  key={st.key}
                  style={{
                    padding: '7px 8px',
                    borderRadius: '9px',
                    textAlign: 'center',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    background: isActive ? '#1e3a8a' : isDone ? '#dcfce7' : '#f1f5f9',
                    color: isActive ? '#fff' : isDone ? '#166534' : '#64748b',
                    border: isActive
                      ? '1.5px solid #1e40af'
                      : isDone
                        ? '1px solid #86efac'
                        : '1px solid #e2e8f0',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {isDone ? `✓ ${st.label.replace(/^\d+\.\s*/, '')}` : st.label}
                </div>
              );
            })}
          </div>
        )}

        {/* LOBBY */}
        {snapshot.phase === 'lobby' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', fontSize: '0.76rem', fontWeight: 800 }}>
                🧭 {snapshot.totalRounds} {isSv ? 'frågor' : 'rounds'}
              </span>
              <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#faf6ed', border: '1px solid var(--border-color)', color: '#334155', fontSize: '0.76rem', fontWeight: 800 }}>
                ⏱️ {formatTime(snapshot.roundDurationSeconds)} / {isSv ? 'fråga' : 'round'}
              </span>
              <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#fef3c7', border: '1px solid #fcd34d', color: '#92400e', fontSize: '0.76rem', fontWeight: 800 }}>
                ⚡ +{FIRST_SOLVE_BONUS} p {isSv ? 'först rätt' : 'fastest'}
              </span>
              {livingCount > 0 && (
                <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#fdf2f8', border: '1px solid #fbcfe8', color: '#be185d', fontSize: '0.76rem', fontWeight: 800 }}>
                  🌟 {livingCount} {isSv ? 'nu levande' : 'living'}
                </span>
              )}
              {snapshot.hostQueuedMusicTracks && snapshot.hostQueuedMusicTracks.length > 0 && (
                <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#f5f3ff', border: '1px solid #ddd6fe', color: '#6d28d9', fontSize: '0.76rem', fontWeight: 800 }}>
                  🎵 +{snapshot.hostQueuedMusicTracks.length} {isSv ? 'förvalda låtar' : 'queued tracks'}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                {snapshot.teams.length === 0
                  ? isSv ? 'Väntar på att lag ska ansluta...' : 'Waiting for teams to join...'
                  : isSv ? `${snapshot.teams.length} lag redo att starta!` : `${snapshot.teams.length} team(s) ready!`}
              </div>
              <button
                type="button"
                disabled={actionBusy || snapshot.teams.length === 0}
                onClick={() => void onAction({ action: 'start' })}
                style={{
                  padding: '11px 22px',
                  borderRadius: '11px',
                  border: 'none',
                  background:
                    snapshot.teams.length === 0
                      ? '#cbd5e1'
                      : 'linear-gradient(135deg, #16a34a, #15803d)',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: '0.95rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  opacity: actionBusy ? 0.65 : 1,
                  cursor: actionBusy || snapshot.teams.length === 0 ? 'not-allowed' : 'pointer',
                }}
              >
                <Play size={16} />
                {actionBusy
                  ? isSv ? 'Startar...' : 'Starting...'
                  : isSv ? 'Starta spelet' : 'Start Game'}
              </button>
            </div>

            {hostPersonIds.length > 0 && (
              <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
                <button
                  type="button"
                  onClick={() => setShowQueue((v) => !v)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#475569',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    padding: '2px 0',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <ListChecks size={14} style={{ color: 'var(--accent-blue)' }} />
                  <span>
                    {isSv
                      ? `Förhandsgranska frågor (${hostPersonIds.length} st)`
                      : `Preview questions (${hostPersonIds.length})`}
                  </span>
                  {showQueue ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                {showQueue && <div style={{ marginTop: '8px' }}>{renderQueueList(0, true)}</div>}
              </div>
            )}
          </div>
        )}

        {/* AKTIVT SPEL: 2-KOLUMNS SCENKORT */}
        {snapshot.phase !== 'lobby' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {snapshot.phase === 'finished' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ fontWeight: 900, fontSize: '1.05rem', color: '#166534' }}>
                  🏆 {isSv ? 'Spelet är avslutat! Slutresultatet visas på storskärmen.' : 'Game finished! Final podium is shown on the big screen.'}
                </div>

                <div style={{ padding: '12px 14px', borderRadius: '12px', background: '#f5f3ff', border: '1px solid #ddd6fe', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#4c1d95', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <Music size={15} />
                      <span>
                        {halftimeTracks !== null
                          ? isSv
                            ? `${halftimeTracks.filter((t) => t.enabled).length} av ${halftimeTracks.length} låtar valda`
                            : `${halftimeTracks.filter((t) => t.enabled).length} of ${halftimeTracks.length} tracks selected`
                          : snapshot.hostQueuedMusicTracks && snapshot.hostQueuedMusicTracks.length > 0
                            ? isSv
                              ? `${snapshot.hostQueuedMusicTracks.length} förvalda låtar redo`
                              : `${snapshot.hostQueuedMusicTracks.length} pre-selected tracks ready`
                            : isSv
                              ? 'Musikquiz · Standardlåtar (alla)'
                              : 'Music Quiz · Default tracks (all)'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowMusicPicker((v) => !v)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '8px',
                        border: '1px solid #c4b5fd',
                        background: '#fff',
                        color: '#5b21b6',
                        fontWeight: 800,
                        fontSize: '0.76rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <span>{showMusicPicker ? (isSv ? 'Dölj låtlista' : 'Hide tracks') : isSv ? 'Välj / ändra låtar' : 'Pick / edit tracks'}</span>
                      {showMusicPicker ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>
                  </div>

                  {showMusicPicker && (
                    <div style={{ background: '#fff', border: '1px solid #ddd6fe', borderRadius: '10px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {halftimeTracksLoading || halftimeTracks === null ? (
                        <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                          {isSv ? 'Laddar låtbibliotek...' : 'Loading track library...'}
                        </div>
                      ) : (
                        <>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={() => setHalftimeTracks((prev) => prev ? prev.map((t) => ({ ...t, enabled: true })) : prev)}
                              style={{ padding: '3px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontWeight: 700, fontSize: '0.72rem', cursor: 'pointer' }}
                            >
                              {isSv ? 'Välj alla' : 'Select all'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setHalftimeTracks((prev) => prev ? prev.map((t) => ({ ...t, enabled: false })) : prev)}
                              style={{ padding: '3px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', color: '#64748b', fontWeight: 700, fontSize: '0.72rem', cursor: 'pointer' }}
                            >
                              {isSv ? 'Avmarkera' : 'Clear'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setHalftimeTracks((prev) => {
                                  if (!prev) return prev;
                                  const copy = [...prev];
                                  for (let i = copy.length - 1; i > 0; i--) {
                                    const j = Math.floor(Math.random() * (i + 1));
                                    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
                                  }
                                  return copy;
                                })
                              }
                              style={{ padding: '3px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontWeight: 700, fontSize: '0.72rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                            >
                              <Shuffle size={11} />
                              {isSv ? 'Slumpa' : 'Shuffle'}
                            </button>
                          </div>
                          <div
                            ref={halftimeDrag.setContainerEl}
                            style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '220px', overflowY: 'auto' }}
                          >
                            {halftimeTracks.map((tr, idx) => (
                              <div
                                key={tr.id}
                                data-reorder-idx={idx}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '8px',
                                  padding: '5px 8px',
                                  borderRadius: '8px',
                                  background: tr.enabled ? '#faf5ff' : '#f8fafc',
                                  border: `1px solid ${tr.enabled ? '#ddd6fe' : '#e2e8f0'}`,
                                  opacity: tr.enabled ? 1 : 0.65,
                                  ...halftimeDrag.getRowStyle(idx, halftimeTracks.length),
                                }}
                              >
                                {halftimeDrag.renderHandle(idx)}
                                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1, cursor: 'pointer' }}>
                                  <input
                                    type="checkbox"
                                    checked={tr.enabled}
                                    onChange={(e) =>
                                      setHalftimeTracks((prev) =>
                                        prev ? prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x)) : prev
                                      )
                                    }
                                    style={{ width: '15px', height: '15px', accentColor: '#7c3aed', flexShrink: 0, cursor: 'pointer' }}
                                  />
                                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: tr.enabled && tr.isTest ? '#b45309' : '#7c3aed', width: '20px', flexShrink: 0 }}>
                                    {tr.enabled && tr.isTest ? '🧪' : `#${idx + 1}`}
                                  </span>
                                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {tr.title}{' '}
                                    <span style={{ fontWeight: 500, color: '#64748b' }}>— {tr.artist}</span>
                                  </span>
                                </label>
                                <div style={{ display: 'flex', gap: '2px', flexShrink: 0 }}>
                                  <button
                                    type="button"
                                    disabled={!tr.enabled}
                                    onClick={() =>
                                      setHalftimeTracks((prev) =>
                                        prev
                                          ? prev.map((x, i) =>
                                              i === idx ? { ...x, isTest: x.isTest ? undefined : true } : x
                                            )
                                          : prev
                                      )
                                    }
                                    title={isSv ? 'Markera som testlåt (0 riktiga poäng)' : 'Mark as test track (0 real points)'}
                                    style={{
                                      padding: '2px 5px',
                                      borderRadius: '5px',
                                      border: `1px solid ${tr.isTest && tr.enabled ? '#f59e0b' : '#e2e8f0'}`,
                                      background: tr.isTest && tr.enabled ? '#fef3c7' : '#fff',
                                      color: tr.isTest && tr.enabled ? '#92400e' : '#64748b',
                                      fontSize: '0.68rem',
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
                                      setHalftimeTracks((prev) => {
                                        if (!prev || idx === 0) return prev;
                                        const copy = [...prev];
                                        [copy[idx - 1], copy[idx]] = [copy[idx]!, copy[idx - 1]!];
                                        return copy;
                                      })
                                    }
                                    style={{ padding: '2px 4px', borderRadius: '5px', border: '1px solid #e2e8f0', background: '#fff', color: '#475569', opacity: idx === 0 ? 0.35 : 1, cursor: idx === 0 ? 'not-allowed' : 'pointer' }}
                                  >
                                    <ArrowUp size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === halftimeTracks.length - 1}
                                    onClick={() =>
                                      setHalftimeTracks((prev) => {
                                        if (!prev || idx === prev.length - 1) return prev;
                                        const copy = [...prev];
                                        [copy[idx], copy[idx + 1]] = [copy[idx + 1]!, copy[idx]!];
                                        return copy;
                                      })
                                    }
                                    style={{ padding: '2px 4px', borderRadius: '5px', border: '1px solid #e2e8f0', background: '#fff', color: '#475569', opacity: idx === halftimeTracks.length - 1 ? 0.35 : 1, cursor: idx === halftimeTracks.length - 1 ? 'not-allowed' : 'pointer' }}
                                  >
                                    <ArrowDown size={12} />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.84rem', fontWeight: 700, color: '#4c1d95' }}>
                    <input
                      type="checkbox"
                      checked={resetScoresForMusic}
                      onChange={(e) => setResetScoresForMusic(e.target.checked)}
                      style={{ width: '16px', height: '16px', accentColor: '#7c3aed', cursor: 'pointer' }}
                    />
                    <span>
                      {isSv
                        ? 'Nollställ poäng inför Musikquiz'
                        : 'Reset scores before Music Quiz'}
                    </span>
                  </label>
                  <div style={{ fontSize: '0.75rem', color: '#6d28d9' }}>
                    {isSv
                      ? 'Livslinjen ger 16–30 p/fråga (oftast ~20 p), i nivå med Musikquizets max 20 p/låt.'
                      : 'Livslinjen awards 16–30 pts/round (typically ~20), matching Music Quiz (max 20 pts/track).'}
                  </div>
                  {(() => {
                    const selectedFromPicker: MusicTrack[] | undefined =
                      halftimeTracks !== null
                        ? halftimeTracks
                            .filter((t) => t.enabled)
                            .map(({ enabled: _enabled, ...rest }) => rest)
                        : snapshot.hostQueuedMusicTracks;
                    const noTracksSelected = halftimeTracks !== null && (selectedFromPicker?.length ?? 0) === 0;
                    return (
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          disabled={actionBusy || musicSwitchBusy || noTracksSelected}
                          onClick={() => void onSwitchToMusic(resetScoresForMusic, selectedFromPicker)}
                          style={{
                            padding: '10px 18px',
                            borderRadius: '10px',
                            border: 'none',
                            background: noTracksSelected
                              ? '#cbd5e1'
                              : 'linear-gradient(135deg, #7c3aed, #5b21b6)',
                            color: '#fff',
                            fontWeight: 800,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            opacity: actionBusy || musicSwitchBusy || noTracksSelected ? 0.65 : 1,
                            cursor: actionBusy || musicSwitchBusy || noTracksSelected ? 'not-allowed' : 'pointer',
                          }}
                        >
                          <Music size={16} />
                          {musicSwitchBusy
                            ? isSv ? 'Laddar låtar...' : 'Loading tracks...'
                            : noTracksSelected
                              ? isSv ? 'Välj minst 1 låt' : 'Select at least 1 track'
                              : resetScoresForMusic
                                ? isSv ? 'Fortsätt till Musikquiz (ny poängstart)' : 'Continue to Music Quiz (fresh scores)'
                                : isSv ? 'Fortsätt till Musikquiz (behåll poäng)' : 'Continue to Music Quiz (keep scores)'}
                        </button>
                        <button
                          type="button"
                          onClick={onCreateNew}
                          style={{ padding: '10px 18px', borderRadius: '10px', border: 'none', background: 'var(--accent-blue)', color: '#fff', fontWeight: 800, cursor: 'pointer' }}
                        >
                          {isSv ? 'Skapa nytt spel' : 'Host New Game'}
                        </button>
                      </div>
                    );
                  })()}
                </div>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px', alignItems: 'stretch' }}>
                {/* VÄNSTER KORT: Status & sekundära kontroller */}
                <div
                  style={{
                    background: '#f8fafc',
                    border: '1.5px solid #cbd5e1',
                    borderRadius: '12px',
                    padding: '14px',
                    minHeight: '132px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '10px',
                  }}
                >
                  {snapshot.phase === 'question' && (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          {isReadyCountdown ? (
                            <span style={{ padding: '4px 10px', borderRadius: '9px', background: '#fef3c7', border: '1px solid #f59e0b', color: '#b45309', fontWeight: 900, fontSize: '0.92rem' }}>
                              {isSv ? `Gör er redo: ${readyCountdownSeconds}…` : `Get ready: ${readyCountdownSeconds}…`}
                            </span>
                          ) : (
                            <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontVariantNumeric: 'tabular-nums', fontSize: '1.55rem', fontWeight: 900, color: remainingSeconds <= 15 ? '#dc2626' : '#0f172a', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                              <Clock size={18} />
                              {formatTime(remainingSeconds)}
                            </span>
                          )}
                          {isPaused && (
                            <span style={{ padding: '2px 8px', borderRadius: '999px', background: '#fee2e2', color: '#991b1b', fontWeight: 800, fontSize: '0.74rem' }}>
                              {isSv ? 'PAUSAD' : 'PAUSED'}
                            </span>
                          )}
                          {autoEndSeconds !== null && (
                            <span style={{ padding: '2px 8px', borderRadius: '999px', background: '#dcfce7', color: '#166534', fontWeight: 800, fontSize: '0.74rem' }}>
                              {isSv ? `Alla klara (${autoEndSeconds}s)` : `All done (${autoEndSeconds}s)`}
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#166534' }}>
                          {solvedCount}/{snapshot.teams.length} {isSv ? 'klara' : 'solved'}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '3px 9px',
                            borderRadius: '999px',
                            background: firstSolver ? '#dcfce7' : '#fef3c7',
                            color: firstSolver ? '#166534' : '#92400e',
                            fontWeight: 800,
                            fontSize: '0.76rem',
                          }}
                        >
                          <Zap size={12} />
                          {firstSolver
                            ? isSv ? `+${FIRST_SOLVE_BONUS} p → ${firstSolver}` : `+${FIRST_SOLVE_BONUS} p → ${firstSolver}`
                            : isSv ? `+${FIRST_SOLVE_BONUS} p kvar till först rätt` : `+${FIRST_SOLVE_BONUS} p fastest left`}
                        </span>

                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            disabled={actionBusy || isReadyCountdown}
                            onClick={() => void onAction({ action: isPaused ? 'resume' : 'pause' })}
                            style={{ padding: '7px 11px', borderRadius: '9px', border: '1px solid var(--border-color)', background: '#fff', fontWeight: 800, fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '5px', opacity: actionBusy || isReadyCountdown ? 0.55 : 1, cursor: actionBusy || isReadyCountdown ? 'not-allowed' : 'pointer' }}
                          >
                            {isPaused ? <Play size={13} /> : <Pause size={13} />}
                            {isPaused ? (isSv ? 'Återuppta' : 'Resume') : isSv ? 'Pausa' : 'Pause'}
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void onAction({ action: 'add_time', seconds: 30 })}
                            style={{ padding: '7px 11px', borderRadius: '9px', border: '1px solid var(--border-color)', background: '#fff', fontWeight: 800, fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '4px', opacity: actionBusy ? 0.55 : 1, cursor: actionBusy ? 'not-allowed' : 'pointer' }}
                          >
                            <Plus size={13} />
                            30s
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {snapshot.phase === 'reveal' && (
                    <>
                      <div style={{ fontSize: '0.74rem', fontWeight: 900, color: '#a16207', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                        {isSv ? 'Facit visas' : 'Reveal Shown'}
                      </div>
                      <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#334155' }}>
                        {isSv
                          ? 'Facit, kända verk och alla lags felgissningar visas på storskärmen.'
                          : 'Answer, notable works, and team guesses are shown on the big screen.'}
                      </div>
                      {!isLastRound && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void onAction({ action: 'next_round' })}
                          style={{
                            alignSelf: 'flex-start',
                            border: 'none',
                            background: 'transparent',
                            color: '#64748b',
                            fontWeight: 700,
                            fontSize: '0.78rem',
                            textDecoration: 'underline',
                            cursor: actionBusy ? 'not-allowed' : 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: 0,
                          }}
                        >
                          <SkipForward size={13} />
                          {isSv ? 'Hoppa direkt till nästa fråga' : 'Skip directly to next round'}
                        </button>
                      )}
                    </>
                  )}

                  {snapshot.phase === 'leaderboard' && (
                    <>
                      <div style={{ fontSize: '0.74rem', fontWeight: 900, color: '#15803d', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                        {isSv ? 'Ställning' : 'Standings'}
                      </div>
                      <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#334155' }}>
                        {isSv
                          ? isUnified
                            ? `Totalställningen visas på storskärmen (${qNum}/${qTot} spelade).`
                            : `Totalställningen visas på storskärmen. Redo för fråga ${qNum + 1} av ${qTot}?`
                          : isUnified
                            ? `Standings shown (${qNum}/${qTot} played).`
                            : `Standings shown. Ready for round ${qNum + 1} of ${qTot}?`}
                      </div>
                    </>
                  )}
                </div>

                {/* HÖGER KORT: Fast primärknapp */}
                <div
                  style={{
                    background:
                      snapshot.phase === 'question'
                        ? '#fef2f2'
                        : snapshot.phase === 'reveal'
                          ? '#fefce8'
                          : '#f0fdf4',
                    border: `1.5px solid ${
                      snapshot.phase === 'question'
                        ? '#fca5a5'
                        : snapshot.phase === 'reveal'
                          ? '#fde047'
                          : '#86efac'
                    }`,
                    borderRadius: '12px',
                    padding: '14px',
                    minHeight: '132px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '10px',
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 900,
                        color:
                          snapshot.phase === 'question'
                            ? '#b91c1c'
                            : snapshot.phase === 'reveal'
                              ? '#a16207'
                              : '#15803d',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                      }}
                    >
                      {snapshot.phase === 'question'
                        ? isSv ? 'Nästa steg · Avsluta fråga' : 'Next · End round'
                        : snapshot.phase === 'reveal'
                          ? isSv ? 'Nästa steg · Poängtabell' : 'Next · Standings'
                          : isSv ? 'Nästa steg · Ny fråga' : 'Next · Next round'}
                    </div>
                    <div style={{ fontSize: '0.82rem', color: '#334155', marginTop: '4px' }}>
                      {snapshot.phase === 'question'
                        ? isSv
                          ? 'Avslutar rundan för alla lag och visar Facit på storskärmen.'
                          : 'Ends the round for all teams and shows Reveal on the big screen.'
                        : snapshot.phase === 'reveal'
                          ? isLastRound
                            ? isSv ? 'Gå vidare till slutresultatet och prispallen.' : 'Proceed to final standings and podium.'
                            : isSv ? 'Visar aktuell totalställning och höjdpunkter.' : 'Shows overall standings and highlights.'
                          : isSv
                            ? `Startar fråga ${snapshot.roundIndex + 2} med 3 sekunders nedräkning.`
                            : `Starts round ${snapshot.roundIndex + 2} with a 3-second countdown.`}
                    </div>
                  </div>

                  {snapshot.phase === 'question' &&
                    (confirmEndRound ? (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#991b1b' }}>
                          {isSv ? 'Avsluta för alla lag nu?' : 'End for all teams now?'}
                        </span>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => {
                              setConfirmEndRound(false);
                              void onAction({ action: 'end_round' });
                            }}
                            style={{ padding: '8px 13px', borderRadius: '8px', border: 'none', background: '#dc2626', color: '#fff', fontWeight: 800, fontSize: '0.82rem', cursor: actionBusy ? 'not-allowed' : 'pointer', opacity: actionBusy ? 0.65 : 1 }}
                          >
                            {isSv ? 'Ja, avsluta' : 'Yes, end'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmEndRound(false)}
                            style={{ padding: '8px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}
                          >
                            {isSv ? 'Avbryt' : 'Cancel'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={actionBusy || forwardGuardActive}
                        onClick={() => setConfirmEndRound(true)}
                        style={{
                          width: '100%',
                          padding: '11px 16px',
                          borderRadius: '10px',
                          border: 'none',
                          background: '#dc2626',
                          color: '#fff',
                          fontWeight: 900,
                          fontSize: '0.94rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '7px',
                          opacity: actionBusy || forwardGuardActive ? 0.6 : 1,
                          cursor: actionBusy || forwardGuardActive ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <SkipForward size={16} />
                        <span>{actionBusy ? (isSv ? 'Avslutar...' : 'Ending...') : isSv ? 'Avsluta fråga nu' : 'End Round Now'}</span>
                      </button>
                    ))}

                  {snapshot.phase === 'reveal' && (
                    <button
                      type="button"
                      disabled={actionBusy || forwardGuardActive}
                      onClick={() => void onAction({ action: 'show_leaderboard' })}
                      style={{
                        width: '100%',
                        padding: '11px 16px',
                        borderRadius: '10px',
                        border: 'none',
                        background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                        color: '#fff',
                        fontWeight: 900,
                        fontSize: '0.94rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '7px',
                        opacity: actionBusy || forwardGuardActive ? 0.6 : 1,
                        cursor: actionBusy || forwardGuardActive ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <Trophy size={16} />
                      <span>
                        {actionBusy
                          ? isSv ? 'Laddar...' : 'Loading...'
                          : isLastRound
                            ? isSv ? 'Visa slutresultat →' : 'Show Final Results →'
                            : isSv ? 'Visa ställning →' : 'Show Standings →'}
                      </span>
                    </button>
                  )}

                  {snapshot.phase === 'leaderboard' && (
                    <button
                      type="button"
                      disabled={actionBusy || forwardGuardActive}
                      onClick={() => void onAction({ action: 'next_round' })}
                      style={{
                        width: '100%',
                        padding: '11px 16px',
                        borderRadius: '10px',
                        border: 'none',
                        background: 'linear-gradient(135deg, #c59b27, #9a7618)',
                        color: '#fff',
                        fontWeight: 900,
                        fontSize: '0.94rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '7px',
                        opacity: actionBusy || forwardGuardActive ? 0.6 : 1,
                        cursor: actionBusy || forwardGuardActive ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <span>
                        {actionBusy
                          ? isSv ? 'Startar...' : 'Starting...'
                          : isUnified
                            ? isSv ? 'Nästa punkt i batteriet' : 'Next item'
                            : isSv ? `Gå till Fråga ${qNum + 1}` : `Go to Round ${qNum + 1}`}
                      </span>
                      <ArrowRight size={16} />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Sekundärkontrollrad: Hoppa över / Avsluta i förtid */}
            {snapshot.phase !== 'finished' && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                {snapshot.phase === 'question' &&
                  (snapshot.totalQuestions ?? snapshot.totalRounds) > 1 &&
                  (confirmSkipRound ? (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 10px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#991b1b' }}>
                        {isSv ? 'Hoppa över denna fråga?' : 'Skip this question?'}
                      </span>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => {
                          setConfirmSkipRound(false);
                          void onAction({ action: 'skip_geo_round' });
                        }}
                        style={{ border: 'none', background: '#dc2626', color: '#fff', borderRadius: '6px', padding: '4px 10px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer' }}
                      >
                        {isSv ? 'Ja, hoppa över' : 'Yes, skip'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmSkipRound(false)}
                        style={{ border: '1px solid #cbd5e1', background: '#fff', color: '#475569', borderRadius: '6px', padding: '4px 9px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                      >
                        {isSv ? 'Avbryt' : 'Cancel'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => setConfirmSkipRound(true)}
                      style={{
                        border: '1px solid #cbd5e1',
                        background: '#f8fafc',
                        color: '#475569',
                        borderRadius: '8px',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        cursor: actionBusy ? 'not-allowed' : 'pointer',
                        padding: '5px 11px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      <SkipForward size={13} />
                      {isSv ? 'Hoppa över denna fråga' : 'Skip this question'}
                    </button>
                  ))}

                {(snapshot.phase === 'reveal' || snapshot.phase === 'leaderboard' || qNum > 1) &&
                  !isLastRound &&
                  (confirmFinishEarly ? (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 10px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a', flexWrap: 'wrap', marginLeft: 'auto' }}>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#92400e' }}>
                        {isSv ? 'Avsluta efter spelade frågor och visa slutresultat?' : 'End quiz now and show final results?'}
                      </span>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => {
                          setConfirmFinishEarly(false);
                          void onAction({ action: 'finish_geo_quiz' });
                        }}
                        style={{ border: 'none', background: '#b45309', color: '#fff', borderRadius: '6px', padding: '4px 10px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer' }}
                      >
                        {isSv ? 'Ja, visa slutresultat' : 'Yes, finish now'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmFinishEarly(false)}
                        style={{ border: '1px solid #cbd5e1', background: '#fff', color: '#475569', borderRadius: '6px', padding: '4px 9px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                      >
                        {isSv ? 'Avbryt' : 'Cancel'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => setConfirmFinishEarly(true)}
                      style={{
                        border: '1px solid #fde68a',
                        background: '#fffbeb',
                        color: '#92400e',
                        borderRadius: '8px',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        cursor: actionBusy ? 'not-allowed' : 'pointer',
                        padding: '5px 11px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        marginLeft: 'auto',
                      }}
                    >
                      <Flag size={13} />
                      {isSv ? 'Avsluta quiz nu (Slutresultat)' : 'End quiz early (Final Results)'}
                    </button>
                  ))}
              </div>
            )}

            {/* Kommande frågor i kön */}
            {hostPersonIds.length > 0 && snapshot.phase !== 'finished' && (() => {
              const queueCount = Math.max(0, hostPersonIds.length - (snapshot.roundIndex + 1));
              return (
                <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowQueue((v) => !v)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: '#475569',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      padding: '2px 0',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <ListChecks size={14} style={{ color: 'var(--accent-blue)' }} />
                    <span>
                      {isSv
                        ? `Kommande frågor (${queueCount} kvar i kön)`
                        : `Upcoming questions (${queueCount} remaining)`}
                    </span>
                    {showQueue ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                  {showQueue && <div style={{ marginTop: '8px' }}>{renderQueueList(snapshot.roundIndex + 1, true)}</div>}
                </div>
              );
            })()}
          </div>
        )}
      </section>

      {/* Rikare Quizmaster-facit / Kommentatorkort */}
      {currentPerson && (snapshot.phase === 'question' || snapshot.phase === 'reveal') && (() => {
        const pName = loc(currentPerson.name, lang);
        const birthPlace = currentPerson.birthPlace ? loc(currentPerson.birthPlace.name, lang) : '';
        const deathPlace = currentPerson.deathPlace ? loc(currentPerson.deathPlace.name, lang) : '';
        const distKm =
          currentPerson.birthPlace?.coord && currentPerson.deathPlace?.coord
            ? haversineKm(currentPerson.birthPlace.coord, currentPerson.deathPlace.coord)
            : null;
        const works = currentPerson.notableWorks
          .map((w) => loc(w.name, lang))
          .filter(Boolean)
          .slice(0, 5);
        const basePts = getLiveBasePoints(currentPerson.tier);

        return (
          <section
            style={{
              background: '#fffbeb',
              border: '1.5px solid #fcd34d',
              borderRadius: '16px',
              padding: '16px',
              display: 'flex',
              gap: '14px',
              alignItems: 'flex-start',
            }}
          >
            {currentPerson.image?.thumb && failedImgId !== currentPerson.id ? (
              <img
                src={currentPerson.image.thumb}
                alt={pName}
                onError={() => setFailedImgId(currentPerson.id)}
                style={{ width: '72px', height: '72px', borderRadius: '50%', objectFit: 'cover', objectPosition: 'center 20%', border: '2.5px solid #f59e0b', flexShrink: 0 }}
              />
            ) : (
              <div style={{ width: '72px', height: '72px', borderRadius: '50%', background: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.8rem', flexShrink: 0 }}>
                👤
              </div>
            )}
            <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', fontWeight: 800, color: '#b45309', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <Eye size={13} />
                  <span>{isSv ? 'Quizmaster-facit (hemligt för lagen)' : 'Quizmaster Answer (hidden from teams)'}</span>
                </div>
                <span style={{ padding: '2px 8px', borderRadius: '999px', background: '#fef3c7', border: '1px solid #f59e0b', color: '#92400e', fontSize: '0.72rem', fontWeight: 800 }}>
                  {formatTierLabel(currentPerson.tier, isSv)} · {basePts} p
                </span>
              </div>

              <div style={{ fontSize: '1.28rem', fontWeight: 900, color: '#0f172a', lineHeight: 1.2 }}>
                {pName}{' '}
                <span style={{ fontFamily: 'inherit', fontSize: '0.9rem', fontWeight: 700, color: '#475569' }}>
                  ({currentPerson.birthDate.year}–{currentPerson.deathDate?.year ?? (isSv ? 'nu' : 'now')})
                </span>
              </div>

              {(birthPlace || deathPlace) && (
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#1e3a8a' }}>
                  {birthPlace && <span>🐣 {birthPlace}</span>}
                  {birthPlace && deathPlace && <span> → </span>}
                  {deathPlace && <span>🪦 {deathPlace}</span>}
                  {distKm !== null && distKm > 0 && (
                    <span style={{ color: '#64748b', fontWeight: 600 }}> ({distKm.toLocaleString('sv-SE')} km)</span>
                  )}
                </div>
              )}

              <div style={{ fontSize: '0.82rem', color: '#475569' }}>
                {loc(currentPerson.description, lang)}
                {currentPerson.categories?.[0] && (
                  <> · {QUIZ_CATEGORIES[currentPerson.categories[0]]?.[lang] ?? ''}</>
                )}
              </div>

              {works.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '2px' }}>
                  {works.map((w, i) => (
                    <span
                      key={i}
                      style={{
                        padding: '2px 8px',
                        borderRadius: '6px',
                        background: '#ffffff',
                        border: '1px solid #fde68a',
                        color: '#92400e',
                        fontSize: '0.73rem',
                        fontWeight: 700,
                      }}
                    >
                      {w}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>
        );
      })()}
      {halftimeDrag.dragOverlay}
    </div>
  );
};
