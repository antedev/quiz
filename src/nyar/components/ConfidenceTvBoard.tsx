import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Lock, RotateCcw, Sparkles, Target } from 'lucide-react';
import {
  formatNyarNumber,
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

/**
 * Smart autoskalning av tallinjen med outlier-skydd:
 * Klämmer extrema avvikare snyggt vid kanten med pil så att rimliga gissningar får full upplösning.
 */
function computeSmartScale(answer: number, results: ConfidenceTeamResult[]): ScaleBounds {
  const distances = results.map((r) => Math.abs(r.value - answer)).sort((a, b) => a - b);
  const medianDist = distances.length > 0 ? distances[Math.floor(distances.length / 2)]! : 0;
  const baseRadius = Math.max(Math.abs(answer) * 0.35, medianDist * 2.2, 10);
  const outlierCutoff = baseRadius * 3.5;

  const corePoints: number[] = [answer];
  for (const r of results) {
    if (Math.abs(r.value - answer) <= outlierCutoff) {
      corePoints.push(r.value, r.low, r.high);
    }
  }

  let min = Math.min(...corePoints);
  let max = Math.max(...corePoints);
  if (min === max) {
    const pad = Math.max(Math.abs(answer) * 0.25, 10);
    min -= pad;
    max += pad;
  } else {
    const pad = (max - min) * 0.14;
    min -= pad;
    max += pad;
  }
  if (answer >= 0 && results.every((r) => r.low >= 0) && min < 0) {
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

type RevealStage = 'idle' | 'dots' | 'expanding' | 'answer' | 'scored';

export const ConfidenceTvBoard: React.FC<ConfidenceTvBoardProps> = ({ round, teams }) => {
  const [now, setNow] = useState(() => Date.now());
  const [replayCount, setReplayCount] = useState(0);
  const [visibleDots, setVisibleDots] = useState(0);
  const [stage, setStage] = useState<RevealStage>('idle');

  const results = round.results ?? [];

  useEffect(() => {
    if (!round.endsAt || round.status !== 'answering') return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [round.endsAt, round.status]);

  // Koreografi (synkad med getConfidenceRevealTimings så mobilen väntar exakt lika länge):
  // 1. Alla lags exakta gissningar dyker upp en efter en
  // 2. Paus -> ALLA lags konfidensintervall växer ut samtidigt (1.5 s)
  // 3. Spänningspaus -> Dramatisk guld-facitlinje skär ner genom alla rader
  // 4. Träffar exploderar i grönt + poäng tänds
  useEffect(() => {
    if (round.status !== 'revealed') {
      setVisibleDots(0);
      setStage('idle');
      return;
    }

    const timings = getConfidenceRevealTimings(results.length);
    const timers: number[] = [];
    setVisibleDots(0);
    setStage('dots');

    for (let i = 0; i < results.length; i++) {
      const at = timings.firstDotMs + i * timings.dotStepMs;
      timers.push(window.setTimeout(() => setVisibleDots(i + 1), at));
    }

    timers.push(window.setTimeout(() => setStage('expanding'), timings.expandAllMs));
    timers.push(window.setTimeout(() => setStage('answer'), timings.answerLineMs));
    timers.push(window.setTimeout(() => setStage('scored'), timings.scorePopMs));

    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [round.status, round.revealNonce, results.length, replayCount]);

  const answeredSet = useMemo(() => new Set(round.answeredTeamIds), [round.answeredTeamIds]);
  const remainingSec = round.endsAt ? Math.max(0, Math.ceil((round.endsAt - now) / 1000)) : null;

  const scale = useMemo(() => {
    if (round.status !== 'revealed' || round.answer === undefined) return null;
    return computeSmartScale(round.answer, results);
  }, [round.status, round.answer, results]);

  const barsExpanded = stage === 'expanding' || stage === 'answer' || stage === 'scored';
  const showAnswerLine = stage === 'answer' || stage === 'scored';
  const showScoreState = stage === 'scored';

  const stageLabel =
    stage === 'dots'
      ? 'Lagens exakta gissningar...'
      : stage === 'expanding'
        ? 'Säkerhetsmarginalerna växer fram...'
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
          {round.status === 'revealed' && (
            <span className="nyar-pill nyar-pill--gold">
              <Sparkles size={14} />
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
          {round.status === 'revealed' && (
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
        <h2 style={{ margin: 0, fontSize: 'clamp(1.4rem, 2.8vw, 2.15rem)', lineHeight: 1.25 }}>
          {round.prompt}
        </h2>
        {round.hint && (
          <p className="nyar-subtitle" style={{ fontSize: '1rem', marginTop: '0.35rem' }}>
            {round.hint}
          </p>
        )}
      </div>

      {round.status !== 'revealed' ? (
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
            scale &&
            round.answer !== undefined && (
              <div className={`nyar-axis-board ${showAnswerLine ? 'nyar-axis-board--revealed' : ''}`}>
                {/* Dramatisk facit-linje som skär vertikalt genom alla lag */}
                <div
                  className={`nyar-answer-line ${showAnswerLine ? 'nyar-answer-line--visible' : ''}`}
                  style={{ left: `${toPct(round.answer, scale)}%` }}
                >
                  <div className="nyar-answer-badge">
                    ★ FACIT: {formatNyarNumber(round.answer)} {round.unit}
                  </div>
                </div>

                {/* En rad per lag */}
                <div className="nyar-axis-rows">
                  {results.map((r, idx) => {
                    const dotVisible = idx < visibleDots;
                    const isOutlierLow = r.value < scale.min;
                    const isOutlierHigh = r.value > scale.max;
                    const isOutlier = isOutlierLow || isOutlierHigh;

                    const dotPct = toPct(r.value, scale);
                    const lowPct = toPct(r.low, scale);
                    const highPct = toPct(r.high, scale);
                    const barLeft = barsExpanded ? lowPct : dotPct;
                    const barWidth = barsExpanded ? Math.max(1.2, highPct - lowPct) : 0;

                    return (
                      <div
                        key={r.teamId}
                        className={[
                          'nyar-axis-row',
                          dotVisible ? 'nyar-axis-row--visible' : '',
                          showScoreState && r.hit ? 'nyar-axis-row--hit' : '',
                          showScoreState && !r.hit ? 'nyar-axis-row--miss' : '',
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
                            {barsExpanded && (
                              <span
                                className="nyar-pill"
                                style={{
                                  padding: '0.18rem 0.6rem',
                                  fontSize: '0.8rem',
                                  borderColor: r.teamColor,
                                  background: `${r.teamColor}26`,
                                  color: '#ffffff',
                                }}
                              >
                                {r.marginPct === 0
                                  ? 'Exakt (15 p)'
                                  : `±${r.marginPct}% · ${formatNyarNumber(r.low)} – ${formatNyarNumber(r.high)}`}
                              </span>
                            )}
                          </div>

                          <div
                            className={`nyar-score-pop ${showScoreState ? 'nyar-score-pop--visible' : ''}`}
                            style={{
                              color: r.hit ? '#10e89b' : '#94a3b8',
                            }}
                          >
                            {r.hit ? `+${r.points} p!` : '0 p'}
                          </div>
                        </div>

                        <div className="nyar-axis-track">
                          {/* Utsträckt, starkt lysande konfidensintervall */}
                          {!isOutlier && (
                            <div
                              className="nyar-axis-bar"
                              style={{
                                left: `${barLeft}%`,
                                width: `${barWidth}%`,
                                background: r.teamColor,
                                boxShadow: barsExpanded ? `0 0 18px ${r.teamColor}aa` : 'none',
                                opacity: barsExpanded ? 0.9 : 0,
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
                                ? `← ${formatNyarNumber(r.value)} (${formatNyarNumber(r.low)}–${formatNyarNumber(r.high)})`
                                : `${formatNyarNumber(r.value)} (${formatNyarNumber(r.low)}–${formatNyarNumber(r.high)}) →`}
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
