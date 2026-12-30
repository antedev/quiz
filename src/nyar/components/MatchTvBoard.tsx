import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock } from 'lucide-react';
import type { NewYearMatchRoundView, NewYearTeam } from '../../../shared/newYearQuiz.ts';

interface MatchTvBoardProps {
  round: NewYearMatchRoundView;
  teams: NewYearTeam[];
}

export const MatchTvBoard: React.FC<MatchTvBoardProps> = ({ round, teams }) => {
  const [now, setNow] = useState(() => Date.now());
  const [revealedCount, setRevealedCount] = useState(0);
  const [showSummary, setShowSummary] = useState(false);

  const pairs = round.solutionPairs ?? [];
  const results = round.results ?? [];

  useEffect(() => {
    if (!round.endsAt || round.status !== 'answering') return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [round.endsAt, round.status]);

  // Stegvis reveal på TV:n (synkad med getMatchRevealDurationMs: 450ms + 1450ms/par + 650ms)
  useEffect(() => {
    if (round.status !== 'revealed') {
      setRevealedCount(0);
      setShowSummary(false);
      return;
    }

    const timers: number[] = [];
    setRevealedCount(0);
    setShowSummary(false);

    for (let i = 0; i < pairs.length; i++) {
      timers.push(window.setTimeout(() => setRevealedCount(i + 1), 450 + i * 1450));
    }
    timers.push(
      window.setTimeout(() => setShowSummary(true), 450 + pairs.length * 1450 + 450)
    );

    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [round.status, round.revealNonce, pairs.length]);

  const answeredSet = useMemo(() => new Set(round.answeredTeamIds), [round.answeredTeamIds]);
  const remainingSec = round.endsAt ? Math.max(0, Math.ceil((round.endsAt - now) / 1000)) : null;
  const distractorCount = Math.max(0, round.workCount - round.pairCount);

  if (round.status === 'intro') {
    return (
      <div className="nyar-card nyar-card--hero nyar-tv-board" style={{ justifyContent: 'center', alignItems: 'center', textAlign: 'center', gap: '1.5rem' }}>
        <div className="nyar-tv-eyebrow" style={{ fontSize: '0.95rem' }}>
          PARA IHOP · 2026
        </div>
        <h2 style={{ margin: 0, fontSize: 'clamp(2rem, 4vw, 3.2rem)', color: '#ffffff', lineHeight: 1.18 }}>
          {round.title}
        </h2>
        <p
          style={{
            margin: 0,
            maxWidth: '760px',
            fontSize: 'clamp(1.25rem, 2.2vw, 1.7rem)',
            lineHeight: 1.55,
            color: '#e2e8f0',
          }}
        >
          Följande personer lämnade oss under 2026. Kan du para ihop rätt person med rätt verk? Det är{' '}
          <strong style={{ color: '#fbbf24' }}>{round.pairCount} personer</strong> och{' '}
          <strong style={{ color: '#fbbf24' }}>{round.workCount} olika verk</strong>
          {distractorCount > 0 ? (
            <>
              , så <strong style={{ color: '#fbbf24' }}>{distractorCount} är villospår</strong>
            </>
          ) : null}
          . Varje rätt svar ger <strong style={{ color: '#10e89b' }}>2 p</strong> (och +2 p bonus vid full pott).
        </p>
        <div style={{ fontSize: '1.05rem', color: 'var(--nyar-gold-soft)', fontWeight: 700, marginTop: '0.4rem' }}>
          Gör er redo på mobilen — snart drar vi igång!
        </div>
      </div>
    );
  }

  return (
    <div className="nyar-card nyar-card--hero nyar-tv-board">
      <div className="nyar-tv-board-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <span className="nyar-tv-eyebrow">PARA IHOP · 2 P/PAR (+2 P FULL POTT)</span>
          {round.status === 'locked' && (
            <span className="nyar-tv-status-text">Svaren är låsta</span>
          )}
          {round.status === 'revealed' && (
            <span className="nyar-tv-status-text" style={{ color: 'var(--nyar-gold-soft)' }}>
              {showSummary ? 'Alla par avslöjade' : `Par ${Math.min(revealedCount + 1, pairs.length)} av ${pairs.length}`}
            </span>
          )}
        </div>

        {remainingSec !== null && round.status === 'answering' && (
          <div
            className="nyar-tv-timer"
            style={{
              borderColor: remainingSec <= 10 ? 'rgba(255, 77, 121, 0.8)' : undefined,
              color: remainingSec <= 10 ? '#ffd6e0' : 'var(--nyar-gold-soft)',
            }}
          >
            <Clock size={18} />
            {remainingSec <= 0 ? 'Tiden ute!' : `${remainingSec} s`}
          </div>
        )}
      </div>

      <div>
        <h2 className="nyar-tv-question-title">{round.title}</h2>
        {round.subtitle && (
          <p className="nyar-subtitle" style={{ marginTop: '0.2rem', fontSize: '0.96rem' }}>{round.subtitle}</p>
        )}
      </div>

      {round.status !== 'revealed' ? (
        <>
          <div className="nyar-match-tv-split">
            <div className={`nyar-match-tv-portraits ${round.portraits.length > 4 ? 'nyar-match-tv-portraits--4col' : ''}`}>
              {round.portraits.map((p, idx) => (
                <div key={p.id} className="nyar-match-tv-portrait-card">
                  <img
                    src={p.imageUrl}
                    alt={`Porträtt ${idx + 1}`}
                    className="nyar-match-portrait-thumb"
                  />
                  <span className="nyar-match-num-tag" style={{ fontSize: '0.95rem', padding: '0.18rem 0.55rem' }}>
                    {idx + 1}
                  </span>
                </div>
              ))}
            </div>

            <div className="nyar-match-tv-works">
              {round.works.map((w, idx) => (
                <div key={w.workId} className="nyar-team-row" style={{ padding: '0.65rem 0.85rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                    <span className="nyar-pill nyar-pill--gold" style={{ fontWeight: 800 }}>
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span style={{ fontWeight: 700, fontSize: '1.05rem', color: '#ffffff' }}>
                      {w.workLabel}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <div style={{ fontSize: '0.9rem', color: 'var(--nyar-text-muted)' }}>
              {round.answeredTeamIds.length} av {teams.length} lag har skickat in
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
              {teams.map((team) => {
                const answered = answeredSet.has(team.id);
                return (
                  <div
                    key={team.id}
                    className="nyar-pill"
                    style={{
                      padding: '0.5rem 0.9rem',
                      fontSize: '0.96rem',
                      borderColor: answered ? 'rgba(16, 232, 155, 0.8)' : undefined,
                      background: answered ? 'rgba(16, 232, 155, 0.18)' : undefined,
                    }}
                  >
                    <span className="nyar-team-swatch" style={{ background: team.color }} />
                    <span>{team.name}</span>
                    {answered ? (
                      <Check size={16} style={{ color: 'var(--nyar-success)' }} />
                    ) : (
                      <span style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>pusslar...</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
          <div className={`nyar-match-reveal-grid ${pairs.length === 4 ? 'nyar-match-reveal-grid--2x2' : ''}`}>
            {pairs.map((pair, idx) => {
              const visible = idx < revealedCount;
              const hitTeams = results.filter((r) => r.correctPairIds.includes(pair.id));

              return (
                <div
                  key={pair.id}
                  className={`nyar-match-reveal-card ${visible ? 'nyar-match-reveal-card--visible' : ''}`}
                >
                  <img
                    src={pair.imageUrl}
                    alt={visible ? pair.name : `Porträtt ${idx + 1}`}
                    className="nyar-match-reveal-img"
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: '0.76rem', color: 'var(--nyar-gold-soft)', fontWeight: 700 }}>
                      {visible ? pair.lifespan : `Par #${idx + 1}`}
                    </div>
                    <div style={{ fontWeight: 800, fontSize: '1.08rem', color: '#ffffff' }}>
                      {visible ? pair.name : '???'}
                    </div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#fbbf24' }}>
                      {visible ? pair.workLabel : 'Avslöjas...'}
                    </div>
                    {visible && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.2rem' }}>
                        {hitTeams.length > 0 ? (
                          hitTeams.map((t) => (
                            <span
                              key={t.teamId}
                              className="nyar-pill"
                              style={{
                                padding: '0.12rem 0.5rem',
                                fontSize: '0.74rem',
                                borderColor: t.teamColor,
                                background: `${t.teamColor}22`,
                              }}
                            >
                              <span className="nyar-team-swatch" style={{ background: t.teamColor, width: 8, height: 8 }} />
                              {t.teamName}
                            </span>
                          ))
                        ) : (
                          <span style={{ fontSize: '0.76rem', color: 'var(--nyar-text-muted)' }}>
                            Inget lag satte detta par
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
            <div style={{ fontSize: '0.88rem', color: 'var(--nyar-text-muted)' }}>
              <strong>Villospår som inte hörde till någon:</strong> {round.distractorLabels.join(' · ')}
            </div>
          )}

          {showSummary && results.length > 0 && (
            <div className="nyar-conf-result-box" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--nyar-gold-soft)' }}>
                Omgångens poäng
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
                {results.map((r) => (
                  <div
                    key={r.teamId}
                    className="nyar-pill"
                    style={{
                      padding: '0.45rem 0.85rem',
                      fontSize: '0.96rem',
                      borderColor: r.fullSweep ? '#10e89b' : r.teamColor,
                      background: r.fullSweep ? 'rgba(16, 232, 155, 0.18)' : 'rgba(15, 23, 42, 0.8)',
                    }}
                  >
                    <span className="nyar-team-swatch" style={{ background: r.teamColor }} />
                    <strong>{r.teamName}</strong>
                    <span style={{ color: '#cbd5e1', fontSize: '0.86rem' }}>
                      ({r.correctCount}/{r.totalPairs})
                    </span>
                    <strong style={{ color: '#10e89b' }}>+{r.points} p</strong>
                    {r.fullSweep && (
                      <span style={{ color: '#fef08a', fontSize: '0.82rem', fontWeight: 800 }}>★ Full pott!</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
