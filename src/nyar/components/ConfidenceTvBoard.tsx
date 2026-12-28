import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Lock, Pause, RotateCcw, Sparkles, Target } from 'lucide-react';
import {
  CONFIDENCE_MARGIN_TIERS,
  computeConfidenceInterval,
  formatNyarNumber,
  getConfidenceMarginPoints,
  getConfidenceRevealTimings,
  type ConfidenceTeamResult,
  type NewYearConfidenceRoundView,
  type NewYearTeam,
} from '../../../shared/newYearQuiz.ts';

interface ConfidenceTvBoardProps {
  round: NewYearConfidenceRoundView;
  teams: NewYearTeam[];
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
  const steps = 4;
  for (let i = 0; i <= steps; i++) {
    ticks.push(Math.round(min + ((max - min) * i) / steps));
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

export const ConfidenceTvBoard: React.FC<ConfidenceTvBoardProps> = ({ round, teams }) => {
  const [now, setNow] = useState(() => Date.now());
  const [replayCount, setReplayCount] = useState(0);
  const [visibleDots, setVisibleDots] = useState(0);
  const [growthTierIndex, setGrowthTierIndex] = useState(-1);
  const [stage, setStage] = useState<RevealStage>('idle');
  const prevStatusRef = useRef(round.status);

  const results = round.results ?? [];
  const maxTierIndex = useMemo(
    () => results.reduce((m, r) => Math.max(m, getTierIndex(r.marginPct)), 0),
    [results]
  );

  useEffect(() => {
    if (!round.endsAt || round.status !== 'answering') return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [round.endsAt, round.status]);

  // Stegvis synkroniserad reveal-koreografi:
  // - Vid 'guesses_revealed': prickar -> 0% -> 5% -> 10% -> ... -> stannar i 'paused_for_answer'!
  // - Vid 'revealed':
  //     * Om vi just kom från 'guesses_revealed' (utan replay): behåll alla staplar och släpp ner facitlinjen direkt!
  //     * Annars (direkt reveal eller "Spela upp igen"): kör hela stegvisa sekvensen -> facitlinje -> poäng.
  useEffect(() => {
    const prevStatus = prevStatusRef.current;
    prevStatusRef.current = round.status;

    if (round.status !== 'guesses_revealed' && round.status !== 'revealed') {
      setVisibleDots(0);
      setGrowthTierIndex(-1);
      setStage('idle');
      return;
    }

    const timers: number[] = [];

    if (round.status === 'revealed' && prevStatus === 'guesses_revealed' && replayCount === 0) {
      // Gissningarna & staplarna syns redan — gå direkt till dramatisk facitlinje!
      setVisibleDots(results.length);
      setGrowthTierIndex(maxTierIndex);
      const timings = getConfidenceRevealTimings(results.length, maxTierIndex, true);
      timers.push(window.setTimeout(() => setStage('answer'), timings.answerLineMs));
      timers.push(window.setTimeout(() => setStage('scored'), timings.scorePopMs));
      return () => {
        for (const t of timers) window.clearTimeout(t);
      };
    }

    const timings = getConfidenceRevealTimings(results.length, maxTierIndex, false);
    setVisibleDots(0);
    setGrowthTierIndex(-1);
    setStage('dots');

    for (let i = 0; i < results.length; i++) {
      const at = timings.firstDotMs + i * timings.dotStepMs;
      timers.push(window.setTimeout(() => setVisibleDots(i + 1), at));
    }

    // Stega upp marginal-taket: 0% -> 5% -> 10% -> ... upp till högsta valda marginalen
    for (let tierIdx = 0; tierIdx <= maxTierIndex; tierIdx++) {
      const at = timings.firstGrowthMs + tierIdx * timings.growthStepMs;
      timers.push(
        window.setTimeout(() => {
          setStage('growing');
          setGrowthTierIndex(tierIdx);
        }, at)
      );
    }

    const afterGrowthMs = timings.firstGrowthMs + maxTierIndex * timings.growthStepMs + 850;
    if (round.status === 'guesses_revealed') {
      timers.push(window.setTimeout(() => setStage('paused_for_answer'), afterGrowthMs));
    } else {
      timers.push(window.setTimeout(() => setStage('answer'), timings.answerLineMs));
      timers.push(window.setTimeout(() => setStage('scored'), timings.scorePopMs));
    }

    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [round.status, round.revealNonce, results.length, maxTierIndex, replayCount]);

  // Nollställ replayCount när en ny runda / statusändring sker
  useEffect(() => {
    setReplayCount(0);
  }, [round.questionId, round.revealNonce]);

  const answeredSet = useMemo(() => new Set(round.answeredTeamIds), [round.answeredTeamIds]);
  const remainingSec = round.endsAt ? Math.max(0, Math.ceil((round.endsAt - now) / 1000)) : null;

  const isVisualStage = round.status === 'guesses_revealed' || round.status === 'revealed';
  const scale = useMemo(() => {
    if (!isVisualStage) return null;
    return computeSmartScale(round.status === 'revealed' ? round.answer : undefined, results);
  }, [isVisualStage, round.status, round.answer, results]);

  const showAnswerLine = round.status === 'revealed' && (stage === 'answer' || stage === 'scored');
  const showScoreState = round.status === 'revealed' && stage === 'scored';

  const currentTier =
    growthTierIndex >= 0 ? CONFIDENCE_MARGIN_TIERS[growthTierIndex] ?? null : null;

  const stageLabel =
    stage === 'dots'
      ? 'Lagens gissningar...'
      : stage === 'growing' && currentTier
        ? `Intervallen växer — nu vid ${currentTier.points} p`
        : stage === 'paused_for_answer'
          ? 'Paus före facit — vem ligger rätt?'
          : stage === 'answer' || stage === 'scored'
            ? 'Facit avslöjat!'
            : 'Resultat';

  return (
    <div className="nyar-card nyar-card--hero" style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <span className="nyar-pill nyar-pill--gold">
            <Target size={15} />
            Intervallgissning · {round.unit}
          </span>
          {round.status === 'locked' && (
            <span className="nyar-pill">
              <Lock size={14} />
              Svaren är låsta
            </span>
          )}
          {isVisualStage && (
            <span className="nyar-pill nyar-pill--gold">
              {stage === 'paused_for_answer' ? <Pause size={14} /> : <Sparkles size={14} />}
              {stageLabel}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          {remainingSec !== null && round.status === 'answering' && (
            <span
              className="nyar-pill"
              style={{
                fontSize: '1.05rem',
                padding: '0.4rem 0.9rem',
                borderColor: remainingSec <= 10 ? 'rgba(255, 77, 121, 0.8)' : undefined,
                color: remainingSec <= 10 ? '#ffd6e0' : 'var(--nyar-gold-soft)',
              }}
            >
              <Clock size={16} />
              {remainingSec <= 0 ? 'Tiden ute!' : `${remainingSec} s`}
            </span>
          )}
          {isVisualStage && (
            <button
              type="button"
              className="nyar-btn nyar-btn--ghost"
              style={{ fontSize: '0.82rem', padding: '0.35rem 0.65rem' }}
              onClick={() => setReplayCount((c) => c + 1)}
            >
              <RotateCcw size={14} />
              Spela upp igen
            </button>
          )}
        </div>
      </div>

      <div>
        <h2 style={{ margin: 0, fontSize: 'clamp(1.4rem, 2.8vw, 2.1rem)', lineHeight: 1.3 }}>
          {round.prompt}
        </h2>
        {round.hint && (
          <p className="nyar-subtitle" style={{ fontSize: '1rem', marginTop: '0.35rem' }}>
            {round.hint}
          </p>
        )}
      </div>

      {!isVisualStage ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ fontSize: '0.92rem', color: 'var(--nyar-text-muted)' }}>
            {round.answeredTeamIds.length} av {teams.length} lag har svarat
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
            {teams.map((team) => {
              const answered = answeredSet.has(team.id);
              return (
                <div
                  key={team.id}
                  className="nyar-pill"
                  style={{
                    padding: '0.55rem 0.95rem',
                    fontSize: '0.98rem',
                    borderColor: answered ? 'rgba(16, 232, 155, 0.8)' : undefined,
                    background: answered ? 'rgba(16, 232, 155, 0.18)' : undefined,
                  }}
                >
                  <span className="nyar-team-swatch" style={{ background: team.color }} />
                  <span>{team.name}</span>
                  {answered ? (
                    <Check size={16} style={{ color: 'var(--nyar-success)' }} />
                  ) : (
                    <span style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>tänker...</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="nyar-reveal-stage">
          {results.length === 0 ? (
            <div style={{ color: 'var(--nyar-text-muted)', padding: '1rem 0' }}>
              Inga lag skickade in svar på den här frågan.
            </div>
          ) : (
            scale && (
              <div className={`nyar-axis-board ${showAnswerLine ? 'nyar-axis-board--revealed' : ''}`}>
                {/* Dramatisk facit-linje som skär vertikalt genom alla lag */}
                {round.status === 'revealed' && round.answer !== undefined && (
                  <div
                    className={`nyar-answer-line ${showAnswerLine ? 'nyar-answer-line--visible' : ''}`}
                    style={{ left: `${toPct(round.answer, scale)}%` }}
                  >
                    <div className="nyar-answer-badge">
                      ★ FACIT: {formatNyarNumber(round.answer)} {round.unit}
                    </div>
                  </div>
                )}

                {/* En rad per lag */}
                <div className="nyar-axis-rows">
                  {results.map((r, idx) => {
                    const dotVisible = idx < visibleDots;
                    const teamTierIdx = getTierIndex(r.marginPct);
                    const hasLockedIn = growthTierIndex >= teamTierIdx;
                    const effectiveTierIdx =
                      growthTierIndex < 0 ? -1 : Math.min(teamTierIdx, growthTierIndex);
                    const effectiveMargin =
                      effectiveTierIdx >= 0
                        ? CONFIDENCE_MARGIN_TIERS[effectiveTierIdx]!.marginPct
                        : 0;
                    const liveInterval =
                      effectiveTierIdx >= 0
                        ? computeConfidenceInterval(r.value, effectiveMargin, {
                            allowNegative: round.allowNegative,
                          })
                        : { low: r.value, high: r.value, marginPct: 0 as const, points: 15 };

                    const isOutlierLow = r.value < scale.min;
                    const isOutlierHigh = r.value > scale.max;
                    const isOutlier = isOutlierLow || isOutlierHigh;

                    const dotPct = toPct(r.value, scale);
                    const lowPct = toPct(liveInterval.low, scale);
                    const highPct = toPct(liveInterval.high, scale);
                    const barActive = effectiveTierIdx >= 0 && effectiveMargin > 0;
                    const barLeft = barActive ? lowPct : dotPct;
                    const barWidth = barActive ? Math.max(1.2, highPct - lowPct) : 0;
                    const teamTargetPts = getConfidenceMarginPoints(r.marginPct);

                    return (
                      <div
                        key={r.teamId}
                        className={[
                          'nyar-axis-row',
                          dotVisible ? 'nyar-axis-row--visible' : '',
                          showScoreState && r.hit ? 'nyar-axis-row--hit' : '',
                          showScoreState && r.hit === false ? 'nyar-axis-row--miss' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <div className="nyar-axis-row-header">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                            <span
                              className="nyar-team-swatch"
                              style={{ background: r.teamColor, boxShadow: `0 0 10px ${r.teamColor}` }}
                            />
                            <span style={{ fontWeight: 800, fontSize: '1.08rem', color: '#ffffff' }}>
                              {r.teamName}
                            </span>
                            {dotVisible && (
                              <span style={{ fontSize: '0.94rem', color: '#cbd5e1' }}>
                                gissade <strong style={{ color: '#fff', fontSize: '1.04rem' }}>{formatNyarNumber(r.value)}</strong>
                              </span>
                            )}
                            {hasLockedIn && (
                              <span
                                className="nyar-pill"
                                style={{
                                  padding: '0.18rem 0.65rem',
                                  fontSize: '0.82rem',
                                  borderColor: r.teamColor,
                                  background: `${r.teamColor}28`,
                                  color: '#ffffff',
                                }}
                              >
                                <Lock size={12} />
                                {teamTargetPts} p
                                {r.marginPct > 0
                                  ? ` · ${formatNyarNumber(r.low)} – ${formatNyarNumber(r.high)}`
                                  : ' · Exakt'}
                              </span>
                            )}
                          </div>

                          <div
                            className={`nyar-score-pop ${showScoreState ? 'nyar-score-pop--visible' : ''}`}
                            style={{
                              color: r.hit ? '#10e89b' : '#94a3b8',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.45rem',
                            }}
                          >
                            {r.exactHit && (
                              <span
                                className="nyar-pill nyar-pill--gold"
                                style={{ padding: '0.14rem 0.55rem', fontSize: '0.76rem' }}
                              >
                                🎯 Exakt +1p
                              </span>
                            )}
                            <span>{r.hit ? `+${r.points} p!` : '0 p'}</span>
                          </div>
                        </div>

                        <div className="nyar-axis-track">
                          {/* Stegvis växande konfidensintervall */}
                          {!isOutlier && (
                            <div
                              className={`nyar-axis-bar ${hasLockedIn ? 'nyar-axis-bar--locked' : ''}`}
                              style={{
                                left: `${barLeft}%`,
                                width: `${barWidth}%`,
                                background: r.teamColor,
                                boxShadow: barActive ? `0 0 18px ${r.teamColor}aa` : 'none',
                                opacity: barActive ? 0.92 : 0,
                              }}
                            />
                          )}

                          {/* Tydlig mittpunkt */}
                          {dotVisible && (
                            <div
                              className="nyar-axis-dot"
                              style={{
                                left: `${dotPct}%`,
                                background: r.teamColor,
                                boxShadow: `0 0 14px ${r.teamColor}`,
                              }}
                              title={`${r.teamName}: ${formatNyarNumber(r.value)}`}
                            />
                          )}

                          {/* Outlier-pil om laget gissat långt utanför skalan */}
                          {dotVisible && isOutlier && (
                            <div
                              className={`nyar-outlier-tag ${isOutlierLow ? 'nyar-outlier-tag--left' : 'nyar-outlier-tag--right'}`}
                              style={{ borderColor: r.teamColor }}
                            >
                              {isOutlierLow
                                ? `← ${formatNyarNumber(r.value)}`
                                : `${formatNyarNumber(r.value)} →`}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Skala längst ner */}
                <div className="nyar-axis-ticks">
                  {scale.ticks.map((tick, idx) => (
                    <span key={`${tick}-${idx}`}>{formatNyarNumber(tick)}</span>
                  ))}
                </div>
              </div>
            )
          )}

          {showScoreState && round.explanation && (
            <div className="nyar-conf-result-box" style={{ marginTop: '0.25rem' }}>
              <strong style={{ color: 'var(--nyar-gold-soft)' }}>Visste ni? </strong>
              <span>{round.explanation}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
