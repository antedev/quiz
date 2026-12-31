import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Lock } from 'lucide-react';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import { TestQuestionBanner } from './TestQuestionBanner.tsx';
import {
  CONFIDENCE_EXACT_BONUS,
  CONFIDENCE_MARGIN_TIERS,
  computeConfidenceInterval,
  formatQuizNumber,
  getConfidenceMarginPoints,
  getConfidenceRevealTimings,
  type ConfidenceTeamResult,
} from '../../../shared/partyMechanics.ts';

interface ConfidenceBigScreenPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  clockOffsetMs: number;
  utilityBar: React.ReactNode;
}

interface ScaleBounds {
  min: number;
  max: number;
  ticks: number[];
}

function computeSmartScale(
  answer: number | undefined,
  results: ConfidenceTeamResult[]
): ScaleBounds {
  const values = results.map((r) => r.value).sort((a, b) => a - b);
  const anchor =
    answer !== undefined
      ? answer
      : values.length > 0
        ? values[Math.floor(values.length / 2)]!
        : 100;

  const distances = results.map((r) => Math.abs(r.value - anchor)).sort((a, b) => a - b);
  const medianDist = distances.length > 0 ? distances[Math.floor(distances.length / 2)]! : 0;
  const baseRadius = Math.max(Math.abs(anchor) * 0.35, medianDist * 2.2, 10);
  const outlierCutoff = baseRadius * 3.5;

  const corePoints: number[] = answer !== undefined ? [answer] : [];
  for (const r of results) {
    if (Math.abs(r.value - anchor) <= outlierCutoff) {
      corePoints.push(r.value, r.low, r.high);
    }
  }
  if (corePoints.length === 0) corePoints.push(anchor);

  let min = Math.min(...corePoints);
  let max = Math.max(...corePoints);
  if (min === max) {
    const pad = Math.max(Math.abs(anchor) * 0.25, 10);
    min -= pad;
    max += pad;
  } else {
    const pad = (max - min) * 0.14;
    min -= pad;
    max += pad;
  }
  if ((answer === undefined || answer >= 0) && results.every((r) => r.low >= 0) && min < 0) {
    min = 0;
  }

  const ticks: number[] = [];
  for (let i = 0; i <= 4; i++) {
    ticks.push(Math.round(min + ((max - min) * i) / 4));
  }
  return { min, max, ticks };
}

function toPct(value: number, bounds: ScaleBounds): number {
  const span = bounds.max - bounds.min || 1;
  return Math.max(0, Math.min(100, ((value - bounds.min) / span) * 100));
}

function getTierIndex(marginPct: number): number {
  const idx = CONFIDENCE_MARGIN_TIERS.findIndex((t) => t.marginPct === marginPct);
  return idx === -1 ? 0 : idx;
}

type RevealStage = 'idle' | 'dots' | 'growing' | 'paused_for_answer' | 'answer' | 'scored';

export const ConfidenceBigScreenPanel: React.FC<ConfidenceBigScreenPanelProps> = ({
  snapshot,
  isSv,
  clockOffsetMs,
  utilityBar,
}) => {
  const round = snapshot.activeConfidenceRound;
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);
  const [visibleDots, setVisibleDots] = useState(0);
  const [growthTierIndex, setGrowthTierIndex] = useState(-1);
  const [stage, setStage] = useState<RevealStage>('idle');
  const prevStatusRef = useRef(round?.status);
  const prevNonceRef = useRef(round?.revealNonce);

  const results = round?.results ?? [];
  const maxTierIndex = useMemo(
    () => results.reduce((m, r) => Math.max(m, getTierIndex(r.marginPct)), 0),
    [results]
  );

  useEffect(() => {
    if (!round?.endsAt || round.status !== 'answering') return;
    setNow(Date.now() + clockOffsetMs);
    const id = window.setInterval(() => setNow(Date.now() + clockOffsetMs), 200);
    return () => window.clearInterval(id);
  }, [round?.endsAt, round?.status, clockOffsetMs]);

  useEffect(() => {
    if (!round) return;
    const prevStatus = prevStatusRef.current;
    const prevNonce = prevNonceRef.current;
    prevStatusRef.current = round.status;
    prevNonceRef.current = round.revealNonce;

    if (round.status !== 'guesses_revealed' && round.status !== 'revealed') {
      setVisibleDots(0);
      setGrowthTierIndex(-1);
      setStage('idle');
      return;
    }

    const timers: number[] = [];
    if (round.status === 'revealed' && prevStatus === 'guesses_revealed' && round.revealNonce !== prevNonce) {
      setVisibleDots(results.length);
      setGrowthTierIndex(maxTierIndex);
      const timings = getConfidenceRevealTimings(results.length, maxTierIndex, true);
      timers.push(window.setTimeout(() => setStage('answer'), timings.answerLineMs));
      timers.push(window.setTimeout(() => setStage('scored'), timings.scorePopMs));
      return () => timers.forEach((t) => window.clearTimeout(t));
    }

    const timings = getConfidenceRevealTimings(results.length, maxTierIndex, false);
    setVisibleDots(0);
    setGrowthTierIndex(-1);
    setStage('dots');

    for (let i = 0; i < results.length; i++) {
      timers.push(window.setTimeout(() => setVisibleDots(i + 1), timings.firstDotMs + i * timings.dotStepMs));
    }
    for (let tierIdx = 0; tierIdx <= maxTierIndex; tierIdx++) {
      timers.push(
        window.setTimeout(() => {
          setStage('growing');
          setGrowthTierIndex(tierIdx);
        }, timings.firstGrowthMs + tierIdx * timings.growthStepMs)
      );
    }

    const afterGrowthMs = timings.firstGrowthMs + maxTierIndex * timings.growthStepMs + 500;
    if (round.status === 'guesses_revealed') {
      timers.push(window.setTimeout(() => setStage('paused_for_answer'), afterGrowthMs));
    } else {
      timers.push(window.setTimeout(() => setStage('answer'), timings.answerLineMs));
      timers.push(window.setTimeout(() => setStage('scored'), timings.scorePopMs));
    }

    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [round?.status, round?.revealNonce, results.length, maxTierIndex]);

  const answeredSet = useMemo(() => new Set(round?.answeredTeamIds ?? []), [round?.answeredTeamIds]);
  const isVisualStage = round?.status === 'guesses_revealed' || round?.status === 'revealed';
  const scale = useMemo(() => {
    if (!round || !isVisualStage) return null;
    return computeSmartScale(round.status === 'revealed' ? round.answer : undefined, results);
  }, [round, isVisualStage, results]);

  if (!round) return null;

  const langKey = isSv ? 'sv' : 'en';
  const isPaused = round.pausedRemainingMs !== null && round.pausedRemainingMs !== undefined;
  const remainingSec = isPaused
    ? Math.max(0, Math.ceil((round.pausedRemainingMs ?? 0) / 1000))
    : round.endsAt
      ? Math.max(0, Math.ceil((round.endsAt - now) / 1000))
      : null;
  const showAnswerLine = round.status === 'revealed' && (stage === 'answer' || stage === 'scored');
  const showScoreState = round.status === 'revealed' && stage === 'scored';
  const currentTier = growthTierIndex >= 0 ? CONFIDENCE_MARGIN_TIERS[growthTierIndex] ?? null : null;

  const stageLabel =
    stage === 'dots'
      ? isSv ? 'Lagens gissningar...' : 'Team guesses...'
      : stage === 'growing' && currentTier
        ? isSv
          ? `Intervallen växer — ${currentTier.label} (${currentTier.points} p)`
          : `Intervals growing — ${currentTier.label} (${currentTier.points} pts)`
        : stage === 'paused_for_answer'
          ? isSv ? 'Paus före facit — vem ligger rätt?' : 'Who got it?'
          : stage === 'answer' || stage === 'scored'
            ? isSv ? 'Facit avslöjat!' : 'Answer revealed!'
            : '';

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
        color: '#fff',
        padding: '24px 36px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <span
            style={{
              padding: '6px 14px',
              borderRadius: '10px',
              background: '#2563eb',
              color: '#fff',
              fontWeight: 900,
              fontSize: '0.94rem',
            }}
          >
            🎯 {isSv ? 'INTERVALLGISSNING' : 'CONFIDENCE'} · {round.unit.toUpperCase()}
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
          {isVisualStage && stageLabel && (
            <span style={{ color: '#fbbf24', fontWeight: 800, fontSize: '0.96rem' }}>{stageLabel}</span>
          )}
        </div>
        {utilityBar}
      </header>

      <main style={{ flex: 1, maxWidth: '1320px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <h1 style={{ margin: 0, fontSize: 'clamp(1.6rem, 3vw, 2.35rem)', fontWeight: 800, letterSpacing: '-0.015em', lineHeight: 1.22, color: '#fff' }}>
          {round.prompt}
        </h1>

        {!isVisualStage ? (
          <div style={{ background: 'rgba(15,23,42,0.7)', border: '1px solid rgba(255,255,255,0.14)', borderRadius: '20px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ fontSize: '0.96rem', color: '#94a3b8', fontWeight: 700 }}>
              {round.answeredTeamIds.length} / {snapshot.teams.length} {isSv ? 'lag har svarat' : 'teams answered'}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
              {snapshot.teams.map((t) => {
                const answered = answeredSet.has(t.id);
                return (
                  <div
                    key={t.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '10px 16px',
                      borderRadius: '999px',
                      background: answered ? 'rgba(22,163,74,0.22)' : 'rgba(255,255,255,0.06)',
                      border: `1.5px solid ${answered ? '#4ade80' : 'rgba(255,255,255,0.14)'}`,
                      fontSize: '1rem',
                      fontWeight: 700,
                    }}
                  >
                    <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: t.color }} />
                    <span>{t.name}</span>
                    {answered ? (
                      <Check size={16} style={{ color: '#4ade80' }} />
                    ) : (
                      <span style={{ fontSize: '0.84rem', color: '#94a3b8' }}>{isSv ? 'tänker...' : 'thinking...'}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          scale && (
            <div
              style={{
                background: 'rgba(5, 9, 22, 0.88)',
                border: `1.5px solid ${showAnswerLine ? 'rgba(251,191,36,0.75)' : 'rgba(96,165,250,0.35)'}`,
                borderRadius: '20px',
                padding: '20px 26px 18px',
                boxShadow: showAnswerLine ? '0 0 36px rgba(251,191,36,0.2)' : '0 18px 45px rgba(0,0,0,0.35)',
              }}
            >
              {/* Gemensam koordinatbredd (0% .. 100%) — pixel-exakt mellan facitlinje, staplar, mittprickar och axel! */}
              <div style={{ position: 'relative' }}>
                {/* Egen rubrikrad för FACIT-skylten ovanför rad 1 så den aldrig krockar med lag-brickor */}
                <div style={{ position: 'relative', height: '38px', marginBottom: '8px' }}>
                  {round.status === 'revealed' && round.answer !== undefined && showAnswerLine && (
                    <div
                      style={{
                        position: 'absolute',
                        left: `${toPct(round.answer, scale)}%`,
                        bottom: '2px',
                        transform: 'translateX(-50%)',
                        whiteSpace: 'nowrap',
                        padding: '5px 14px',
                        borderRadius: '999px',
                        background: 'linear-gradient(135deg, #fef08a, #fbbf24)',
                        color: '#0f172a',
                        fontWeight: 900,
                        fontSize: '0.95rem',
                        boxShadow: '0 4px 16px rgba(251,191,36,0.55)',
                        zIndex: 6,
                      }}
                    >
                      ★ {isSv ? 'FACIT' : 'ANSWER'}: {formatQuizNumber(round.answer, langKey)} {round.unit}
                    </div>
                  )}
                </div>

                {/* Själva spårytan: alla rader har 0px horisontell padding runt .track-inner! */}
                <div style={{ position: 'relative' }}>
                  {/* Vertikal facitlinje — exakt samma 0%..100% koordinatsystem som varje spår */}
                  {round.status === 'revealed' && round.answer !== undefined && (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: '-4px',
                        bottom: 0,
                        left: `${toPct(round.answer, scale)}%`,
                        width: '3px',
                        transform: `translateX(-50%) scaleY(${showAnswerLine ? 1 : 0})`,
                        transformOrigin: 'top center',
                        background: 'linear-gradient(180deg, #ffffff 0%, #fbbf24 45%, #f59e0b 100%)',
                        boxShadow: '0 0 18px rgba(251,191,36,0.9)',
                        transition: 'transform 450ms cubic-bezier(0.16, 1, 0.3, 1)',
                        zIndex: 5,
                        pointerEvents: 'none',
                      }}
                    />
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    {results.map((r, idx) => {
                      const dotVisible = idx < visibleDots;
                      const teamTierIdx = getTierIndex(r.marginPct);
                      const hasLockedIn = growthTierIndex >= teamTierIdx;
                      const effectiveTierIdx = growthTierIndex < 0 ? -1 : Math.min(teamTierIdx, growthTierIndex);
                      const effectiveMargin =
                        effectiveTierIdx >= 0 ? CONFIDENCE_MARGIN_TIERS[effectiveTierIdx]!.marginPct : 0;
                      const liveInterval =
                        effectiveTierIdx >= 0
                          ? computeConfidenceInterval(r.value, effectiveMargin, {
                              allowNegative: round.allowNegative,
                            })
                          : { low: r.value, high: r.value, marginPct: 0 as const, points: 30 };

                      const isOutlierLow = r.value < scale.min;
                      const isOutlierHigh = r.value > scale.max;
                      const isOutlier = isOutlierLow || isOutlierHigh;

                      const dotPct = toPct(r.value, scale);
                      const lowPct = toPct(liveInterval.low, scale);
                      const highPct = toPct(liveInterval.high, scale);
                      const barActive = effectiveTierIdx >= 0 && effectiveMargin > 0;
                      const barLeft = barActive ? lowPct : dotPct;
                      const barWidth = barActive ? Math.max(0.6, highPct - lowPct) : 0;
                      const teamTargetPts = getConfidenceMarginPoints(r.marginPct);

                      return (
                        <div
                          key={r.teamId}
                          style={{
                            opacity: dotVisible ? (showScoreState && r.hit === false ? 0.5 : 1) : 0,
                            transform: dotVisible ? 'translateY(0)' : 'translateY(8px)',
                            transition: 'opacity 240ms ease, transform 240ms ease',
                          }}
                        >
                          {/* Lagrubrik (ligger ovanför spåret med subtil mörk bakgrund) */}
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '10px',
                              marginBottom: '6px',
                              padding: '0 2px',
                              position: 'relative',
                              zIndex: 6,
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span style={{ width: '12px', height: '12px', borderRadius: '999px', background: r.teamColor, boxShadow: `0 0 10px ${r.teamColor}` }} />
                              <span style={{ fontWeight: 800, fontSize: '1.08rem', color: '#fff' }}>{r.teamName}</span>
                              {dotVisible && (
                                <span style={{ fontSize: '0.94rem', color: '#cbd5e1' }}>
                                  {isSv ? 'gissade' : 'guessed'}{' '}
                                  <strong style={{ color: '#fff' }}>{formatQuizNumber(r.value, langKey)}</strong>
                                </span>
                              )}
                              {hasLockedIn && (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '2px 9px',
                                    borderRadius: '999px',
                                    fontSize: '0.82rem',
                                    fontWeight: 700,
                                    border: `1.5px solid ${r.teamColor}`,
                                    background: 'rgba(15, 23, 42, 0.94)',
                                    color: '#fff',
                                  }}
                                >
                                  <Lock size={11} />
                                  {teamTargetPts} p
                                  {r.marginPct > 0
                                    ? ` · ${formatQuizNumber(r.low, langKey)} – ${formatQuizNumber(r.high, langKey)} (±${r.marginPct}%)`
                                    : ' · Exakt'}
                                </span>
                              )}
                            </div>

                            <div
                              style={{
                                opacity: showScoreState ? 1 : 0,
                                transition: 'opacity 300ms ease',
                                fontWeight: 900,
                                fontSize: '1.18rem',
                                color: r.hit ? '#4ade80' : '#94a3b8',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '8px',
                                background: 'rgba(5, 9, 22, 0.92)',
                                padding: '2px 8px',
                                borderRadius: '8px',
                              }}
                            >
                              {r.exactHit && (
                                <span style={{ fontSize: '0.76rem', color: '#fbbf24', border: '1px solid rgba(251,191,36,0.6)', padding: '1px 7px', borderRadius: '999px' }}>
                                  🎯 +{CONFIDENCE_EXACT_BONUS}p
                                </span>
                              )}
                              <span>{r.hit ? `+${r.points} p!` : '0 p'}</span>
                            </div>
                          </div>

                          {/* Spår (NO horizontal padding/border offset — 0%..100% matches facit-line exactly!) */}
                          <div
                            style={{
                              position: 'relative',
                              height: '36px',
                              borderRadius: '999px',
                              background: showScoreState && r.hit ? 'rgba(22, 163, 74, 0.22)' : 'rgba(148, 163, 184, 0.16)',
                              boxShadow: showScoreState && r.hit ? 'inset 0 0 0 2px #4ade80' : 'inset 0 0 0 1px rgba(148,163,184,0.22)',
                              transition: 'background 350ms ease, box-shadow 350ms ease',
                            }}
                          >
                            {!isOutlier && (
                              <div
                                style={{
                                  position: 'absolute',
                                  top: '4px',
                                  bottom: '4px',
                                  left: `${barLeft}%`,
                                  width: `${barWidth}%`,
                                  borderRadius: '999px',
                                  background: r.teamColor,
                                  boxShadow: barActive ? `0 0 16px ${r.teamColor}aa` : 'none',
                                  border: barActive ? '2px solid rgba(255,255,255,0.85)' : 'none',
                                  opacity: barActive ? 0.92 : 0,
                                  transition: 'left 460ms cubic-bezier(0.25, 0.1, 0.25, 1), width 460ms cubic-bezier(0.25, 0.1, 0.25, 1), opacity 200ms ease',
                                }}
                              />
                            )}
                            {dotVisible && (
                              <div
                                style={{
                                  position: 'absolute',
                                  top: '50%',
                                  left: `${dotPct}%`,
                                  width: '12px',
                                  height: '12px',
                                  borderRadius: '50%',
                                  background: r.teamColor,
                                  border: '2px solid #fff',
                                  transform: 'translate(-50%, -50%)',
                                  boxShadow: `0 0 10px ${r.teamColor}`,
                                  zIndex: 3,
                                }}
                              />
                            )}
                            {dotVisible && isOutlier && (
                              <div
                                style={{
                                  position: 'absolute',
                                  top: '50%',
                                  [isOutlierLow ? 'left' : 'right']: '8px',
                                  transform: 'translateY(-50%)',
                                  padding: '2px 9px',
                                  borderRadius: '999px',
                                  background: 'rgba(5,9,22,0.95)',
                                  border: `1.5px solid ${r.teamColor}`,
                                  fontSize: '0.8rem',
                                  fontWeight: 800,
                                }}
                              >
                                {isOutlierLow
                                  ? `← ${formatQuizNumber(r.value, langKey)}`
                                  : `${formatQuizNumber(r.value, langKey)} →`}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Skala längst ner — exakt samma 0%..100% bredd */}
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '10px', fontSize: '0.86rem', fontWeight: 700, color: '#94a3b8', fontVariantNumeric: 'tabular-nums' }}>
                  {scale.ticks.map((tick, idx) => (
                    <span key={`${tick}-${idx}`}>{formatQuizNumber(tick, langKey)}</span>
                  ))}
                </div>
              </div>

              {showScoreState && round.explanation && (
                <div
                  style={{
                    marginTop: '16px',
                    padding: '12px 16px',
                    borderRadius: '12px',
                    background: 'rgba(251,191,36,0.12)',
                    border: '1px solid rgba(251,191,36,0.4)',
                    fontSize: '0.98rem',
                    color: '#f8fafc',
                  }}
                >
                  <strong style={{ color: '#fbbf24' }}>{isSv ? 'Visste ni? ' : 'Did you know? '}</strong>
                  {round.explanation}
                </div>
              )}
            </div>
          )
        )}
      </main>
    </div>
  );
};
