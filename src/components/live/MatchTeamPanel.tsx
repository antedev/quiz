import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Lock, Monitor, Send, Sparkles } from 'lucide-react';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import { MATCH_POINTS_PER_PAIR } from '../../../shared/partyMechanics.ts';
import { formatLiveActionError, sendTeamMatchAnswer } from '../../engine/liveClient.ts';

interface MatchTeamPanelProps {
  snapshot: LiveRoomSnapshot;
  teamToken: string;
  isSv: boolean;
  clockOffsetMs: number;
  onSnapshotUpdate: (next: LiveRoomSnapshot) => void;
}

const PAIR_BADGE_COLORS = [
  '#2563eb',
  '#dc2626',
  '#16a34a',
  '#d97706',
  '#9333ea',
  '#0891b2',
  '#db2777',
  '#4f46e5',
] as const;

export const MatchTeamPanel: React.FC<MatchTeamPanelProps> = ({
  snapshot,
  teamToken,
  isSv,
  clockOffsetMs,
  onSnapshotUpdate,
}) => {
  const round = snapshot.activeMatchRound;
  const [mapping, setMapping] = useState<Record<string, string>>(
    () => round?.mySubmission?.mapping ?? {}
  );
  const [selectedPortraitId, setSelectedPortraitId] = useState<string | null>(null);
  const [selectedWorkId, setSelectedWorkId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);

  useEffect(() => {
    if (!round) return;
    setMapping(round.mySubmission?.mapping ?? {});
    setSelectedPortraitId(null);
    setSelectedWorkId(null);
    setFeedback(null);
    setError(null);
  }, [round?.setId, round?.startedAt]);

  useEffect(() => {
    if (!round) return;
    const needsTimer = Boolean(round.endsAt && round.status === 'answering');
    const needsWait = Boolean(
      round.status === 'revealed' && round.revealAnswerAt && Date.now() + clockOffsetMs < round.revealAnswerAt
    );
    if (!needsTimer && !needsWait) return;
    setNow(Date.now() + clockOffsetMs);
    const id = window.setInterval(() => setNow(Date.now() + clockOffsetMs), 200);
    return () => window.clearInterval(id);
  }, [round?.endsAt, round?.status, round?.revealAnswerAt, round?.revealNonce, clockOffsetMs]);

  const portraitByWork = useMemo(() => {
    const map = new Map<string, string>();
    for (const [pId, wId] of Object.entries(mapping)) {
      map.set(wId, pId);
    }
    return map;
  }, [mapping]);

  if (!round) return null;

  const isPaused = round.pausedRemainingMs !== null && round.pausedRemainingMs !== undefined;
  const remainingSec = isPaused
    ? Math.max(0, Math.ceil((round.pausedRemainingMs ?? 0) / 1000))
    : round.endsAt
      ? Math.max(0, Math.ceil((round.endsAt - now) / 1000))
      : null;
  const timerExpired = !isPaused && remainingSec !== null && remainingSec <= 0;
  const hasSubmitted = Boolean(round.mySubmission);
  const isLockedForTeam = round.status !== 'answering' || (timerExpired && hasSubmitted);
  const isWaitingForTv =
    round.status === 'revealed' && round.revealAnswerAt !== null && now < round.revealAnswerAt;
  const canShowResult = round.status === 'revealed' && !isWaitingForTv;

  const myResult = canShowResult && round.results && snapshot.selfTeam
    ? round.results.find((r) => r.teamId === snapshot.selfTeam!.id) ?? null
    : null;

  const linkPair = (pId: string, wId: string) => {
    setMapping((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(next)) {
        if (v === wId) delete next[k];
      }
      next[pId] = wId;
      return next;
    });
    setSelectedPortraitId(null);
    setSelectedWorkId(null);
    setFeedback(null);
  };

  const handlePortraitTap = (pId: string) => {
    if (isLockedForTeam) return;
    if (selectedWorkId) {
      linkPair(pId, selectedWorkId);
    } else if (selectedPortraitId === pId) {
      setSelectedPortraitId(null);
    } else {
      setSelectedPortraitId(pId);
    }
  };

  const handleWorkTap = (wId: string) => {
    if (isLockedForTeam) return;
    if (selectedPortraitId) {
      linkPair(selectedPortraitId, wId);
    } else if (selectedWorkId === wId) {
      setSelectedWorkId(null);
    } else {
      setSelectedWorkId(wId);
    }
  };

  const handleSubmit = async () => {
    if (isLockedForTeam || Object.keys(mapping).length === 0) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const next = await sendTeamMatchAnswer(snapshot.code, teamToken, mapping);
      onSnapshotUpdate(next);
      setFeedback(isSv ? 'Ihopparning sparad!' : 'Pairs saved!');
    } catch (err) {
      setError(formatLiveActionError(err, isSv));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main style={{ flex: 1, padding: '10px 8px', maxWidth: '640px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div
        style={{
          background: '#fff',
          border: '1.5px solid var(--border-color)',
          borderRadius: '18px',
          padding: '12px 10px',
          boxShadow: 'var(--shadow-md)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#eff6ff', color: '#1d4ed8', fontWeight: 800, fontSize: '0.75rem' }}>
            🔗 {isSv ? `Para ihop · ${MATCH_POINTS_PER_PAIR}p/par` : `Match Up · ${MATCH_POINTS_PER_PAIR}p/pair`}
          </span>
          {remainingSec !== null && round.status === 'answering' && (
            <span
              style={{
                padding: '3px 9px',
                borderRadius: '8px',
                background: isPaused ? '#fef3c7' : remainingSec <= 10 ? '#fef2f2' : '#0f172a',
                color: isPaused ? '#92400e' : remainingSec <= 10 ? '#b91c1c' : '#fff',
                fontFamily: 'ui-monospace, monospace',
                fontWeight: 900,
                fontSize: '0.82rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <Clock size={12} />
              {isPaused
                ? isSv ? `PAUS (${remainingSec}s)` : `PAUSED (${remainingSec}s)`
                : timerExpired
                  ? (isSv ? 'Tiden ute!' : 'Time up!')
                  : `${remainingSec} s`}
            </span>
          )}
          {round.status === 'locked' && (
            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#475569' }}>
              <Lock size={12} style={{ verticalAlign: '-1px', marginRight: '4px' }} />
              {isSv ? 'Låst' : 'Locked'}
            </span>
          )}
          {canShowResult && (
            <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#92400e', background: '#fef3c7', padding: '3px 9px', borderRadius: '999px' }}>
              <Sparkles size={12} style={{ verticalAlign: '-1px', marginRight: '3px' }} />
              {isSv ? 'Facit avslöjat' : 'Revealed'}
            </span>
          )}
        </div>

        <div style={{ fontWeight: 900, fontSize: '1rem', color: '#0f172a' }}>{round.title}</div>

        {isWaitingForTv ? (
          <div style={{ padding: '20px 14px', borderRadius: '14px', background: '#eff6ff', border: '1.5px solid #93c5fd', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
            <Monitor size={28} style={{ color: '#2563eb' }} />
            <div style={{ fontWeight: 900, fontSize: '1.05rem', color: '#0f172a' }}>
              {isSv ? 'Titta på storskärmen!' : 'Watch the big screen!'}
            </div>
            <div style={{ fontSize: '0.84rem', color: '#475569' }}>
              {isSv ? 'Svaren avslöjas ett par i taget...' : 'Pairs are being revealed...'}
            </div>
          </div>
        ) : canShowResult ? (
          <div
            style={{
              padding: '14px',
              borderRadius: '14px',
              background: (myResult?.points ?? 0) > 0 ? '#f0fdf4' : '#fef2f2',
              border: `1.5px solid ${(myResult?.points ?? 0) > 0 ? '#86efac' : '#fecaca'}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.96rem', color: (myResult?.points ?? 0) > 0 ? '#166534' : '#991b1b' }}>
                {myResult
                  ? `${myResult.correctCount} / ${myResult.totalPairs} ${isSv ? 'rätt ihopparade!' : 'matched correctly!'}`
                  : isSv ? 'Inget svar inskickat' : 'No answer submitted'}
              </div>
            </div>
            <span style={{ fontWeight: 900, fontSize: '1.15rem', color: (myResult?.points ?? 0) > 0 ? '#166534' : '#64748b' }}>
              +{myResult?.points ?? 0} p
            </span>
          </div>
        ) : (
          <>
            <div style={{ fontSize: '0.78rem', color: '#475569' }}>
              {isSv ? 'Tryck på ett ansikte och sedan ett verk för att para ihop dem.' : 'Tap a face, then tap a work to pair them.'}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.28fr) minmax(0, 0.9fr)', gap: '8px', alignItems: 'start' }}>
              {/* Porträtt */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '7px' }}>
                {round.portraits.map((p, idx) => {
                  const color = PAIR_BADGE_COLORS[idx % PAIR_BADGE_COLORS.length]!;
                  const isSel = selectedPortraitId === p.id;
                  const pairedWorkId = mapping[p.id];
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={isLockedForTeam}
                      onClick={() => handlePortraitTap(p.id)}
                      style={{
                        position: 'relative',
                        padding: 0,
                        aspectRatio: '3 / 4',
                        borderRadius: '11px',
                        overflow: 'hidden',
                        border: `2.5px solid ${isSel ? '#0f172a' : pairedWorkId ? color : '#cbd5e1'}`,
                        boxShadow: isSel ? '0 0 0 2px #fbbf24' : 'none',
                        background: '#0f172a',
                        cursor: isLockedForTeam ? 'default' : 'pointer',
                      }}
                    >
                      <img src={p.imageUrl} alt={`#${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 20%' }} />
                      <span
                        style={{
                          position: 'absolute',
                          top: '4px',
                          left: '4px',
                          width: '20px',
                          height: '20px',
                          borderRadius: '999px',
                          background: color,
                          color: '#fff',
                          fontWeight: 900,
                          fontSize: '0.72rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {idx + 1}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Verk */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {round.works.map((w) => {
                  const pairedPortraitId = portraitByWork.get(w.workId);
                  const pairedIdx = pairedPortraitId
                    ? round.portraits.findIndex((p) => p.id === pairedPortraitId)
                    : -1;
                  const badgeColor = pairedIdx >= 0 ? PAIR_BADGE_COLORS[pairedIdx % PAIR_BADGE_COLORS.length]! : undefined;
                  const isSel = selectedWorkId === w.workId;

                  return (
                    <button
                      key={w.workId}
                      type="button"
                      disabled={isLockedForTeam}
                      onClick={() => handleWorkTap(w.workId)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                        padding: '8px 8px',
                        borderRadius: '10px',
                        textAlign: 'left',
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        border: `2px solid ${isSel ? '#0f172a' : badgeColor ?? '#cbd5e1'}`,
                        background: isSel ? '#eff6ff' : pairedIdx >= 0 ? '#f8fafc' : '#fff',
                        color: '#0f172a',
                        cursor: isLockedForTeam ? 'default' : 'pointer',
                      }}
                    >
                      <span style={{ lineHeight: 1.2, overflowWrap: 'anywhere' }}>{w.workLabel}</span>
                      {pairedIdx >= 0 && (
                        <span
                          style={{
                            width: '20px',
                            height: '20px',
                            borderRadius: '999px',
                            background: badgeColor,
                            color: '#fff',
                            fontSize: '0.72rem',
                            fontWeight: 900,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {pairedIdx + 1}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div style={{ padding: '7px 10px', borderRadius: '9px', background: '#fef2f2', color: '#991b1b', fontSize: '0.8rem', fontWeight: 700 }}>
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={isLockedForTeam || submitting || Object.keys(mapping).length === 0}
              onClick={handleSubmit}
              style={{
                minHeight: '46px',
                borderRadius: '12px',
                border: 'none',
                background:
                  isLockedForTeam || Object.keys(mapping).length === 0
                    ? '#94a3b8'
                    : 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                color: '#fff',
                fontWeight: 800,
                fontSize: '0.96rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '7px',
                cursor: isLockedForTeam || Object.keys(mapping).length === 0 ? 'default' : 'pointer',
              }}
            >
              {feedback && !submitting ? <Check size={16} /> : <Send size={15} />}
              <span>
                {isLockedForTeam
                  ? isSv ? 'Svaren är låsta' : 'Locked'
                  : submitting
                    ? isSv ? 'Sparar...' : 'Saving...'
                    : `${isSv ? 'Skicka in' : 'Submit'} (${Object.keys(mapping).length}/${round.pairCount})`}
              </span>
            </button>

            {feedback && (
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#166534', textAlign: 'center' }}>
                ✓ {feedback}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
};
