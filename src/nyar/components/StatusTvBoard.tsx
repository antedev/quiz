import React, { useMemo } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Crown,
  Flame,
  Sparkles,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import {
  computeNewYearStatusSummary,
  type NewYearPhase,
  type NewYearRoundHistoryEntry,
  type NewYearRoundKind,
  type NewYearTeam,
} from '../../../shared/newYearQuiz.ts';

interface StatusTvBoardProps {
  title: string;
  phase: NewYearPhase;
  teams: NewYearTeam[];
  roundHistory: NewYearRoundHistoryEntry[];
}

const KIND_LABELS: Record<NewYearRoundKind, string> = {
  confidence: 'Intervallgissning',
  portrait: 'Porträtt-klarnaren',
  match: 'Para ihop',
};

const TONE_ACCENT: Record<string, string> = {
  gold: '#fbbf24',
  emerald: '#34d399',
  cyan: '#38bdf8',
  rose: '#fb7185',
  violet: '#c084fc',
};

export const StatusTvBoard: React.FC<StatusTvBoardProps> = ({
  title,
  phase,
  teams,
  roundHistory,
}) => {
  const summary = useMemo(
    () => computeNewYearStatusSummary(teams, roundHistory),
    [teams, roundHistory]
  );

  const isFinished = phase === 'finished';
  const isPaused = phase === 'paused';
  const roundsPlayed = summary.roundsPlayed;
  const leader = summary.standings[0]?.team ?? null;
  const topScore = Math.max(1, leader?.score ?? 1);

  const eyebrow = isFinished
    ? roundsPlayed > 0
      ? `SLUTRESULTAT · ${roundsPlayed} ${roundsPlayed === 1 ? 'FRÅGA' : 'FRÅGOR'} SPELADE`
      : 'SLUTRESULTAT · NYÅRSQUIZ 2026'
    : isPaused
      ? roundsPlayed > 0
        ? `PAUS · EFTER FRÅGA ${roundsPlayed}`
        : 'PAUS · AKTUELL STÄLLNING'
      : roundsPlayed > 0
        ? `STATUSSKÄRM · EFTER FRÅGA ${roundsPlayed}`
        : 'AKTUELL STÄLLNING';

  const headingText = isFinished
    ? summary.isTiedForLead
      ? 'Delad seger!'
      : leader
        ? `${leader.name} vinner!`
        : 'Slutresultat'
    : roundsPlayed > 0 && summary.leadChangedLastRound && !summary.isTiedForLead && leader
      ? `Ny ledare: ${leader.name}!`
      : roundsPlayed > 0 && summary.isTiedForLead
        ? 'Delad ledning i toppen!'
        : roundsPlayed > 0
          ? 'Ställningen just nu'
          : title;

  // SVG-koordinater för poängkurvan (visas när minst 2 frågor spelats)
  const chartGeom = useMemo(() => {
    const { roundNumbers, series, maxPoints } = summary.progression;
    if (roundNumbers.length < 3 || series.length === 0) return null;
    const width = 480;
    const height = 185;
    const padL = 34;
    const padR = 18;
    const padT = 16;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const niceMax = Math.max(5, Math.ceil(maxPoints / 5) * 5);
    const xCount = roundNumbers.length - 1;

    const toX = (idx: number) => padL + (idx / Math.max(1, xCount)) * plotW;
    const toY = (val: number) => padT + plotH - (val / niceMax) * plotH;

    const yTicks = [0, Math.round(niceMax / 2), niceMax];
    const lines = series.map((s) => {
      const coords = s.points.map((pt, idx) => ({ x: toX(idx), y: toY(pt), val: pt }));
      const d = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
      return {
        ...s,
        d,
        last: coords[coords.length - 1]!,
      };
    });

    return { width, height, padL, padR, padT, padB, plotH, roundNumbers, toX, toY, yTicks, lines };
  }, [summary.progression]);

  const showInsightsColumn = roundsPlayed > 0 && summary.standings.length > 0;

  return (
    <div className="nyar-status-shell">
      <header className="nyar-status-header">
        <div style={{ minWidth: 0 }}>
          <div className="nyar-tv-eyebrow">{eyebrow}</div>
          <h1
            className="nyar-title"
            style={{
              fontSize: 'clamp(1.85rem, 3.3vw, 2.85rem)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.6rem',
            }}
          >
            {isFinished ? (
              <Trophy size={34} style={{ color: 'var(--nyar-gold)', flexShrink: 0 }} />
            ) : summary.leadChangedLastRound && !summary.isTiedForLead ? (
              <Crown size={32} style={{ color: 'var(--nyar-gold)', flexShrink: 0 }} />
            ) : null}
            {headingText}
          </h1>
        </div>

        {summary.lastRound && (
          <div className="nyar-status-last-pill">
            <span className="nyar-status-last-kicker">
              Senast · Fråga #{summary.lastRound.roundNumber} · {KIND_LABELS[summary.lastRound.kind]}
            </span>
            <span className="nyar-status-last-answer">
              {summary.lastRound.answerSummary}
            </span>
          </div>
        )}
      </header>

      <div className={showInsightsColumn ? 'nyar-status-grid' : 'nyar-tv-standings'}>
        {/* VÄNSTER: Ställningen mellan lagen */}
        <section className="nyar-status-standings-col" aria-label="Ställning">
          {summary.standings.length === 0 ? (
            <div className="nyar-tv-empty">Inga lag anslutna ännu.</div>
          ) : (
            summary.standings.map((row, idx) => {
              const { team, rank, rankDelta, lastRoundPoints, gapToLeader, currentStreak, roundDots } = row;
              const pct = team.score > 0 ? Math.max(10, Math.round((team.score / topScore) * 100)) : 4;
              const isLeader = rank === 1 && team.score > 0;
              const rankColor =
                rank === 1 ? '#fbbf24' : rank === 2 ? '#e2e8f0' : rank === 3 ? '#fdba74' : '#94a3b8';
              const recentDots = roundDots.slice(-10);

              return (
                <div
                  key={team.id}
                  className={`nyar-tv-standing-row nyar-status-row-enter ${isLeader ? 'nyar-tv-standing-row--leader' : ''}`}
                  style={{ animationDelay: `${idx * 55}ms` }}
                >
                  <div
                    className="nyar-tv-standing-fill"
                    style={{
                      width: `${pct}%`,
                      background: `${team.color}38`,
                    }}
                  />
                  <div className="nyar-tv-standing-content">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', minWidth: 0, flex: 1 }}>
                      <div className="nyar-status-rank-wrap">
                        <span className="nyar-tv-standing-rank" style={{ color: rankColor }}>
                          #{rank}
                        </span>
                        {rankDelta !== 0 && (
                          <span
                            className={`nyar-status-rank-delta ${rankDelta > 0 ? 'nyar-status-rank-delta--up' : 'nyar-status-rank-delta--down'}`}
                            title={
                              rankDelta > 0
                                ? `Klättrade ${rankDelta} placering${rankDelta === 1 ? '' : 'ar'}`
                                : `Tappade ${Math.abs(rankDelta)} placering${Math.abs(rankDelta) === 1 ? '' : 'ar'}`
                            }
                          >
                            {rankDelta > 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                            {Math.abs(rankDelta)}
                          </span>
                        )}
                      </div>

                      <span
                        className="nyar-team-swatch"
                        style={{
                          width: 16,
                          height: 16,
                          background: team.color,
                          boxShadow: `0 0 12px ${team.color}aa`,
                        }}
                      />

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.24rem', minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
                          <span className="nyar-tv-standing-name">{team.name}</span>
                          {currentStreak >= 2 && (
                            <span className="nyar-status-streak-chip" title={`Poäng i ${currentStreak} frågor i rad`}>
                              <Flame size={12} />
                              {currentStreak}
                            </span>
                          )}
                        </div>

                        {recentDots.length > 0 && (
                          <div className="nyar-status-dots" aria-label="Resultat per fråga">
                            {recentDots.map((dot) => (
                              <span
                                key={dot.roundNumber}
                                className={[
                                  'nyar-status-dot',
                                  dot.highlight
                                    ? 'nyar-status-dot--gold'
                                    : dot.points > 0
                                      ? 'nyar-status-dot--hit'
                                      : 'nyar-status-dot--miss',
                                ].join(' ')}
                                title={`Fråga #${dot.roundNumber}: +${dot.points} p`}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexShrink: 0 }}>
                      {!isFinished && lastRoundPoints !== null && (
                        <span
                          className={`nyar-status-last-pts ${lastRoundPoints > 0 ? 'nyar-status-last-pts--pos' : ''}`}
                          title="Poäng i senaste frågan"
                        >
                          +{lastRoundPoints} p
                        </span>
                      )}
                      {rank > 1 && gapToLeader > 0 && (
                        <span className="nyar-tv-standing-gap" title="Poäng upp till ledaren">
                          {gapToLeader} p efter
                        </span>
                      )}
                      <span className="nyar-tv-standing-score">{team.score} p</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {roundsPlayed > 0 && summary.standings.length > 0 && (
            <div className="nyar-status-legend">
              <span className="nyar-status-legend-item">
                <span className="nyar-status-dot nyar-status-dot--gold" />
                Toppträff (exakt / Steg 1 / full pott)
              </span>
              <span className="nyar-status-legend-item">
                <span className="nyar-status-dot nyar-status-dot--hit" />
                Poäng
              </span>
              <span className="nyar-status-legend-item">
                <span className="nyar-status-dot nyar-status-dot--miss" />
                0 p
              </span>
            </div>
          )}
        </section>

        {/* HÖGER: Statistik & poängutveckling */}
        {showInsightsColumn && (
          <aside className="nyar-status-insights-col" aria-label="Statistik hittills">
            <div className="nyar-card nyar-status-panel">
              <div className="nyar-status-panel-head">
                <span className="nyar-status-panel-title">
                  <Sparkles size={15} style={{ color: 'var(--nyar-gold)' }} />
                  Statistik hittills
                </span>
                <span className="nyar-status-panel-meta">
                  {summary.totalPointsAwarded} p utdelade
                  {summary.overallHitRatePct !== null ? ` · ${summary.overallHitRatePct}% träff` : ''}
                </span>
              </div>

              {summary.stats.length > 0 ? (
                <div className="nyar-status-stats-grid">
                  {summary.stats.map((stat) => {
                    const accent = stat.teamColor ?? TONE_ACCENT[stat.tone] ?? '#fbbf24';
                    return (
                      <div
                        key={stat.id}
                        className="nyar-stat-card"
                        style={{ borderColor: `${accent}44` }}
                      >
                        <div className="nyar-stat-label">
                          <span>{stat.icon}</span>
                          <span>{stat.label}</span>
                        </div>
                        <div className="nyar-stat-headline">
                          {stat.teamColor && (
                            <span
                              className="nyar-team-swatch"
                              style={{ width: 10, height: 10, background: stat.teamColor }}
                            />
                          )}
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {stat.headline}
                          </span>
                        </div>
                        <div className="nyar-stat-detail">{stat.detail}</div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ fontSize: '0.9rem', color: 'var(--nyar-text-muted)' }}>
                  Inga poäng utdelade ännu — nu vänder det på nästa fråga!
                </div>
              )}
            </div>

            {chartGeom ? (
              <div className="nyar-card nyar-status-panel">
                <div className="nyar-status-panel-head">
                  <span className="nyar-status-panel-title">
                    <TrendingUp size={15} style={{ color: '#38bdf8' }} />
                    Poängutveckling
                  </span>
                  <span className="nyar-status-panel-meta">
                    Start → Fråga #{roundsPlayed}
                  </span>
                </div>

                <svg
                  viewBox={`0 0 ${chartGeom.width} ${chartGeom.height}`}
                  className="nyar-status-chart-svg"
                  role="img"
                  aria-label="Poängutveckling över spelade frågor"
                >
                  {/* Horisontella stödlinjer */}
                  {chartGeom.yTicks.map((tick) => {
                    const y = chartGeom.toY(tick);
                    return (
                      <g key={tick}>
                        <line
                          x1={chartGeom.padL}
                          x2={chartGeom.width - chartGeom.padR}
                          y1={y}
                          y2={y}
                          stroke="rgba(148, 163, 184, 0.16)"
                          strokeDasharray={tick === 0 ? undefined : '4 4'}
                        />
                        <text
                          x={chartGeom.padL - 8}
                          y={y + 4}
                          textAnchor="end"
                          fill="#94a3b8"
                          fontSize="11"
                          fontWeight="700"
                        >
                          {tick}
                        </text>
                      </g>
                    );
                  })}

                  {/* X-axel etiketter */}
                  {chartGeom.roundNumbers.map((rn, idx) => {
                    // Visa inte varenda tick om det blir väldigt många rundor
                    const step = chartGeom.roundNumbers.length > 10 ? 2 : 1;
                    if (idx !== 0 && idx !== chartGeom.roundNumbers.length - 1 && idx % step !== 0) {
                      return null;
                    }
                    const x = chartGeom.toX(idx);
                    return (
                      <text
                        key={rn}
                        x={x}
                        y={chartGeom.height - 6}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize="11"
                        fontWeight="700"
                      >
                        {rn === 0 ? 'Start' : `#${rn}`}
                      </text>
                    );
                  })}

                  {/* Lagkurvor (rita ledaren sist så den ligger överst) */}
                  {[...chartGeom.lines].reverse().map((line) => (
                    <g key={line.teamId}>
                      <path
                        d={line.d}
                        fill="none"
                        stroke={line.teamColor}
                        strokeWidth="3.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.92"
                      />
                      <circle
                        cx={line.last.x}
                        cy={line.last.y}
                        r="5.5"
                        fill={line.teamColor}
                        stroke="#080d1e"
                        strokeWidth="2"
                      />
                    </g>
                  ))}
                </svg>
              </div>
            ) : summary.lastRound ? (
              <div className="nyar-card nyar-status-panel">
                <div className="nyar-status-panel-head">
                  <span className="nyar-status-panel-title">
                    <TrendingUp size={15} style={{ color: '#38bdf8' }} />
                    Första frågan i hamn!
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '0.94rem', color: '#cbd5e1', lineHeight: 1.45 }}>
                  <strong style={{ color: '#ffffff' }}>{summary.lastRound.title}</strong> — Facit:{' '}
                  <strong style={{ color: 'var(--nyar-gold-soft)' }}>{summary.lastRound.answerSummary}</strong>.
                  Poängkurvan över hela kvällen dyker upp så fort fråga #2 är avklarad!
                </p>
              </div>
            ) : null}
          </aside>
        )}
      </div>
    </div>
  );
};
