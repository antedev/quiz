import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock } from 'lucide-react';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import { TestQuestionBanner } from './TestQuestionBanner.tsx';
import { MATCH_POINTS_PER_PAIR } from '../../../shared/partyMechanics.ts';

interface MatchBigScreenPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  clockOffsetMs: number;
  utilityBar: React.ReactNode;
}

export const MatchBigScreenPanel: React.FC<MatchBigScreenPanelProps> = ({
  snapshot,
  isSv,
  clockOffsetMs,
  utilityBar,
}) => {
  const round = snapshot.activeMatchRound;
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);
  const [revealedCount, setRevealedCount] = useState(0);
  const [showSummary, setShowSummary] = useState(false);

  const pairs = round?.solutionPairs ?? [];
  const results = round?.results ?? [];

  useEffect(() => {
    if (!round?.endsAt || round.status !== 'answering') return;
    setNow(Date.now() + clockOffsetMs);
    const id = window.setInterval(() => setNow(Date.now() + clockOffsetMs), 200);
    return () => window.clearInterval(id);
  }, [round?.endsAt, round?.status, clockOffsetMs]);

  useEffect(() => {
    if (!round || round.status !== 'revealed') {
      setRevealedCount(0);
      setShowSummary(false);
      return;
    }
    const timers: number[] = [];
    setRevealedCount(0);
    setShowSummary(false);
    for (let i = 0; i < pairs.length; i++) {
      timers.push(window.setTimeout(() => setRevealedCount(i + 1), 300 + i * 950));
    }
    timers.push(window.setTimeout(() => setShowSummary(true), 300 + pairs.length * 950 + 300));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [round?.status, round?.revealNonce, pairs.length]);

  const answeredSet = useMemo(() => new Set(round?.answeredTeamIds ?? []), [round?.answeredTeamIds]);
  if (!round) return null;

  const isRevealed = round.status === 'revealed';
  const isPaused = round.pausedRemainingMs !== null && round.pausedRemainingMs !== undefined;
  const remainingSec = isPaused
    ? Math.max(0, Math.ceil((round.pausedRemainingMs ?? 0) / 1000))
    : round.endsAt
      ? Math.max(0, Math.ceil((round.endsAt - now) / 1000))
      : null;

  const portraitCount = round.portraits.length;
  const portraitGridCols =
    portraitCount <= 2
      ? 2
      : portraitCount === 3
        ? 3
        : portraitCount === 4
          ? 4
          : portraitCount <= 6
            ? 3
            : portraitCount <= 8
              ? 4
              : 5;
  const portraitGridMaxWidth =
    portraitCount <= 2
      ? '660px'
      : portraitCount === 3
        ? '960px'
        : portraitCount === 4
          ? '100%'
          : portraitCount <= 6
            ? 'min(100%, max(660px, calc((100dvh - 270px) * 1.12)))'
            : portraitCount <= 8
              ? 'min(100%, max(820px, calc((100dvh - 270px) * 1.48)))'
              : 'min(100%, max(920px, calc((100dvh - 270px) * 1.84)))';

  const revealGridCols =
    pairs.length <= 4
      ? 'repeat(2, minmax(0, 1fr))'
      : pairs.length <= 6
        ? 'repeat(3, minmax(0, 1fr))'
        : 'repeat(4, minmax(0, 1fr))';
  const revealImgWidth = pairs.length <= 4 ? '124px' : pairs.length <= 6 ? '112px' : '96px';
  const revealImgHeight = pairs.length <= 4 ? '160px' : pairs.length <= 6 ? '146px' : '126px';

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
        color: '#fff',
        padding: '20px 32px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <span
            style={{
              padding: '6px 14px',
              borderRadius: '10px',
              background: isRevealed ? '#c59b27' : '#2563eb',
              color: '#fff',
              fontWeight: 900,
              fontSize: '0.94rem',
            }}
          >
            🔗 {isSv ? `PARA IHOP · ${MATCH_POINTS_PER_PAIR} P/PAR` : `MATCH UP · ${MATCH_POINTS_PER_PAIR} PTS/PAIR`}
            {snapshot.currentRoundIsTest
              ? isSv ? ' · 🧪 TESTFRÅGA (0 P)' : ' · 🧪 TEST (0 PTS)'
              : snapshot.totalQuestions
                ? ` · ${snapshot.questionNumber}/${snapshot.totalQuestions}`
                : ''}
          </span>
          {snapshot.currentRoundIsTest && <TestQuestionBanner variant="tv" isSv={isSv} />}
          {round.status === 'answering' && remainingSec !== null && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '999px',
                background: isPaused ? '#f59e0b' : remainingSec <= 10 ? '#dc2626' : 'rgba(255,255,255,0.12)',
                color: isPaused ? '#0f172a' : '#fff',
                fontFamily: 'ui-monospace, monospace',
                fontWeight: 900,
                fontSize: '1.05rem',
              }}
            >
              <Clock size={16} />
              {isPaused
                ? isSv ? `PAUS (${remainingSec} s)` : `PAUSED (${remainingSec} s)`
                : remainingSec <= 0
                  ? (isSv ? 'Tiden ute!' : 'Time up!')
                  : `${remainingSec} s`}
            </span>
          )}
        </div>
        {utilityBar}
      </header>

      <div style={{ maxWidth: '1540px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '14px', flex: 1 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 'clamp(1.7rem, 3vw, 2.3rem)', fontWeight: 900, letterSpacing: '-0.02em' }}>{round.title}</h1>
          {round.subtitle && <p style={{ margin: '4px 0 0', color: '#93c5fd', fontSize: '1rem' }}>{round.subtitle}</p>}
        </div>

        {!isRevealed ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(270px, 370px)', gap: '24px', alignItems: 'start' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${portraitGridCols}, minmax(0, 1fr))`,
                gap: '14px',
                maxWidth: portraitGridMaxWidth,
                width: '100%',
              }}
            >
              {round.portraits.map((p, idx) => (
                <div
                  key={p.id}
                  style={{
                    position: 'relative',
                    aspectRatio: '3 / 4',
                    borderRadius: '16px',
                    overflow: 'hidden',
                    border: '2px solid rgba(96,165,250,0.4)',
                    background: '#0f172a',
                  }}
                >
                  <img
                    src={p.imageUrl}
                    alt={`Porträtt ${idx + 1}`}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 20%' }}
                  />
                  <span
                    style={{
                      position: 'absolute',
                      top: '8px',
                      left: '8px',
                      width: '32px',
                      height: '32px',
                      borderRadius: '999px',
                      background: '#2563eb',
                      color: '#fff',
                      fontWeight: 900,
                      fontSize: '0.98rem',
                      boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {idx + 1}
                  </span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', background: 'rgba(15,23,42,0.72)', borderRadius: '18px', padding: '18px', border: '1px solid rgba(255,255,255,0.14)' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#fbbf24', letterSpacing: '0.07em', textTransform: 'uppercase' }}>
                {isSv ? 'Verk att välja mellan' : 'Works to match'}
              </div>
              {round.works.map((w, idx) => (
                <div
                  key={w.workId}
                  style={{
                    padding: '10px 14px',
                    borderRadius: '12px',
                    background: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.14)',
                    fontWeight: 700,
                    fontSize: '1.02rem',
                  }}
                >
                  <span style={{ color: '#93c5fd', marginRight: '8px' }}>
                    {String.fromCharCode(65 + idx)}.
                  </span>
                  {w.workLabel}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: revealGridCols, gap: '14px' }}>
              {pairs.map((p, idx) => {
                const visible = idx < revealedCount;
                const hitTeams = results.filter((r) => r.correctPairIds.includes(p.id));
                return (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '16px',
                      padding: pairs.length >= 7 ? '13px' : '16px',
                      borderRadius: '18px',
                      background: visible ? 'rgba(22, 163, 74, 0.16)' : 'rgba(255,255,255,0.04)',
                      border: `1.5px solid ${visible ? '#4ade80' : 'rgba(255,255,255,0.1)'}`,
                      opacity: visible ? 1 : 0.25,
                      transform: visible ? 'translateY(0)' : 'translateY(6px)',
                      transition: 'opacity 360ms ease, transform 360ms ease, background 360ms ease',
                    }}
                  >
                    <img
                      src={p.imageUrl}
                      alt={visible ? p.name : `Porträtt ${idx + 1}`}
                      style={{ width: revealImgWidth, height: revealImgHeight, borderRadius: '14px', objectFit: 'cover', objectPosition: 'center 20%', flexShrink: 0 }}
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#fde68a' }}>
                        {visible ? p.lifespan : isSv ? `Par #${idx + 1}` : `Pair #${idx + 1}`}
                      </div>
                      <div style={{ fontSize: '1.22rem', fontWeight: 800, color: '#fff', lineHeight: 1.2 }}>
                        {visible ? p.name : '???'}
                      </div>
                      <div style={{ fontSize: '0.96rem', fontWeight: 700, color: '#86efac' }}>
                        → {visible ? p.workLabel : isSv ? 'Avslöjas...' : 'Revealing...'}
                      </div>
                      {visible && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '5px' }}>
                          {hitTeams.length > 0 ? (
                            hitTeams.map((t) => (
                              <span
                                key={t.teamId}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '2px 8px',
                                  borderRadius: '999px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  color: '#f8fafc',
                                  border: `1px solid ${t.teamColor}`,
                                  background: `${t.teamColor}28`,
                                }}
                              >
                                <span style={{ width: '7px', height: '7px', borderRadius: '999px', background: t.teamColor, flexShrink: 0 }} />
                                {t.teamName}
                              </span>
                            ))
                          ) : (
                            <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: 600 }}>
                              {isSv ? 'Inget lag satte detta par' : 'No team got this pair'}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {showSummary && round.distractorLabels && round.distractorLabels.length > 0 && (
              <div style={{ fontSize: '0.88rem', color: '#94a3b8' }}>
                <strong style={{ color: '#cbd5e1' }}>
                  {isSv ? 'Villospår som inte hörde till någon:' : 'Distractors:'}
                </strong>{' '}
                {round.distractorLabels.join(' · ')}
              </div>
            )}
          </div>
        )}

        <div style={{ marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ fontSize: '0.88rem', color: '#94a3b8', fontWeight: 700 }}>
            {isRevealed
              ? isSv ? 'Resultat för lagen:' : 'Team results:'
              : `${round.answeredTeamIds.length} / ${snapshot.teams.length} ${isSv ? 'lag har skickat in' : 'teams submitted'}`}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {snapshot.teams.map((t) => {
              if (isRevealed && showSummary) {
                const res = results.find((r) => r.teamId === t.id);
                return (
                  <div
                    key={t.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '9px',
                      padding: '9px 14px',
                      borderRadius: '12px',
                      background: (res?.points ?? 0) > 0 ? 'rgba(22,163,74,0.22)' : 'rgba(255,255,255,0.06)',
                      border: `1.5px solid ${(res?.points ?? 0) > 0 ? '#4ade80' : 'rgba(255,255,255,0.14)'}`,
                      fontWeight: 800,
                    }}
                  >
                    <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: t.color }} />
                    <span>{t.name}</span>
                    <span style={{ color: '#cbd5e1', fontSize: '0.84rem' }}>
                      {res ? `${res.correctCount}/${res.totalPairs}` : '0'}
                    </span>
                    <span style={{ color: (res?.points ?? 0) > 0 ? '#86efac' : '#94a3b8' }}>
                      +{res?.points ?? 0} p
                    </span>
                  </div>
                );
              }
              const answered = answeredSet.has(t.id);
              return (
                <div
                  key={t.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 14px',
                    borderRadius: '999px',
                    background: answered ? 'rgba(37,99,235,0.26)' : 'rgba(255,255,255,0.06)',
                    border: `1.5px solid ${answered ? '#60a5fa' : 'rgba(255,255,255,0.14)'}`,
                    fontWeight: 700,
                    fontSize: '0.9rem',
                  }}
                >
                  <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: t.color }} />
                  <span>{t.name}</span>
                  {answered ? <Check size={14} style={{ color: '#86efac' }} /> : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
