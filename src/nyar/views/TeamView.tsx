import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Flame, Sparkles, LogOut, Megaphone, Trophy, Users } from 'lucide-react';
import {
  MAX_NYAR_TEAM_NAME_LENGTH,
  NEW_YEAR_TEAM_COLORS,
  computeNewYearStatusSummary,
  type NewYearPhase,
} from '../../../shared/newYearQuiz.ts';
import {
  joinNyarTeam,
  loadTeamSession,
  rememberRecentGame,
  saveTeamSession,
  useNewYearSession,
  type StoredNyarTeamSession,
} from '../nyarClient.ts';
import { ConfidenceTeamPanel } from '../components/ConfidenceTeamPanel.tsx';
import { PortraitTeamPanel } from '../components/PortraitTeamPanel.tsx';
import { MatchTeamPanel } from '../components/MatchTeamPanel.tsx';

const PHASE_LABELS: Record<NewYearPhase, string> = {
  lobby: 'Väntar i lobbyn',
  active: 'Quizet är igång!',
  paused: 'Paus',
  finished: 'Final & resultat',
};

interface TeamViewProps {
  code: string;
  onNavigate: (path: string) => void;
}

export const TeamView: React.FC<TeamViewProps> = ({ code, onNavigate }) => {
  const [session, setSession] = useState<StoredNyarTeamSession | null>(() => loadTeamSession(code));
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(NEW_YEAR_TEAM_COLORS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setSession(loadTeamSession(code));
  }, [code]);

  const { snapshot, connected, error } = useNewYearSession(code, 'team', { teamId: session?.teamId });

  useEffect(() => {
    if (snapshot) {
      rememberRecentGame({ code: snapshot.code, title: snapshot.title, role: 'team' });
    }
  }, [snapshot?.code, snapshot?.title]);

  const myTeam = useMemo(() => {
    if (!session || !snapshot) return null;
    return snapshot.teams.find((t) => t.id === session.teamId) ?? null;
  }, [session, snapshot]);

  const statusSummary = useMemo(() => {
    if (!snapshot) return null;
    return computeNewYearStatusSummary(snapshot.teams, snapshot.roundHistory ?? []);
  }, [snapshot]);

  const myStanding = useMemo(() => {
    if (!session || !statusSummary) return null;
    return statusSummary.standings.find((s) => s.team.id === session.teamId) ?? null;
  }, [session, statusSummary]);

  // Om quizmaster rensat eller tagit bort laget, släpp gammal lokal session
  const sessionRemoved = Boolean(session && snapshot && !myTeam);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await joinNyarTeam(code, { name, color });
      const nextSession: StoredNyarTeamSession = {
        teamId: res.team.id,
        teamName: res.team.name,
        teamToken: res.teamToken,
        color: res.team.color,
      };
      saveTeamSession(code, nextSession);
      setSession(nextSession);
      setName('');
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Kunde inte gå med');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLeaveLocal = () => {
    saveTeamSession(code, null);
    setSession(null);
  };

  const hasActiveQuestion = Boolean(
    session &&
      !sessionRemoved &&
      (snapshot?.activeConfidenceRound ||
        snapshot?.activePortraitRound ||
        snapshot?.activeMatchRound)
  );

  return (
    <div className={`nyar-main nyar-main--narrow ${hasActiveQuestion ? 'nyar-main--compact' : ''}`}>
      {!hasActiveQuestion && (
        <div className="nyar-card nyar-card--hero">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.6rem' }}>
            <span className="nyar-pill nyar-pill--gold">
              <Sparkles size={14} />
              {snapshot ? PHASE_LABELS[snapshot.phase] : 'Ansluter...'}
            </span>
            <span className="nyar-pill">
              <span className={`nyar-dot ${connected ? 'nyar-dot--online' : ''}`} />
              {connected ? 'Live' : 'Återansluter'}
            </span>
          </div>
          <h1 className="nyar-title">{snapshot?.title ?? 'Nyårsquiz 2026'}</h1>
          {snapshot?.subtitle && <p className="nyar-subtitle">{snapshot.subtitle}</p>}
        </div>
      )}

      {snapshot?.announcement && (
        <div className="nyar-announcement">
          <Megaphone size={18} style={{ flexShrink: 0, color: 'var(--nyar-gold)' }} />
          <span>{snapshot.announcement.text}</span>
        </div>
      )}

      {error && (
        <div className="nyar-error" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <span>{error}</span>
          {!snapshot && (
            <button
              type="button"
              className="nyar-btn"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => onNavigate('/nyar')}
            >
              Tillbaka till startsidan
            </button>
          )}
        </div>
      )}

      {!session || sessionRemoved ? (
        <form className="nyar-card" onSubmit={handleJoin} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Skapa ert lag</h2>
            <p className="nyar-subtitle" style={{ fontSize: '0.88rem' }}>
              En mobil per lag räcker. Välj ett lagnamn och en färg.
            </p>
          </div>

          {sessionRemoved && (
            <div className="nyar-error">
              Ert tidigare lag nollställdes av quizmaster — skriv in lagnamnet igen för att gå med.
            </div>
          )}

          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.9rem' }}>
            <span>Lagnamn</span>
            <input
              className="nyar-input"
              type="text"
              maxLength={MAX_NYAR_TEAM_NAME_LENGTH}
              placeholder="t.ex. Champagnekorkarna"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
          </label>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', fontSize: '0.9rem' }}>
            <span>Lagfärg</span>
            <div className="nyar-swatches">
              {NEW_YEAR_TEAM_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Välj färg ${swatch}`}
                  className={`nyar-swatch-btn ${color === swatch ? 'nyar-swatch-btn--active' : ''}`}
                  style={{ background: swatch }}
                  onClick={() => setColor(swatch)}
                />
              ))}
            </div>
          </div>

          {formError && <div className="nyar-error">{formError}</div>}

          <button className="nyar-btn nyar-btn--primary" type="submit" disabled={submitting || !name.trim()}>
            {submitting ? 'Ansluter...' : 'Gå med i Nyårsquizet'}
          </button>
        </form>
      ) : (
        <>
          {snapshot?.activeConfidenceRound || snapshot?.activePortraitRound || snapshot?.activeMatchRound ? (
            <>
              {snapshot.activeConfidenceRound && (
                <ConfidenceTeamPanel
                  code={code}
                  round={snapshot.activeConfidenceRound}
                  session={session}
                  teamColor={myTeam?.color ?? session.color}
                />
              )}
              {snapshot.activePortraitRound && (
                <PortraitTeamPanel
                  code={code}
                  round={snapshot.activePortraitRound}
                  session={session}
                />
              )}
              {snapshot.activeMatchRound && (
                <MatchTeamPanel
                  code={code}
                  round={snapshot.activeMatchRound}
                  session={session}
                />
              )}
            </>
          ) : (
            <div className="nyar-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
                  <span className="nyar-team-swatch" style={{ background: myTeam?.color ?? session.color }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '1.1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {myTeam?.name ?? session.teamName}
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {myStanding && (statusSummary?.roundsPlayed ?? 0) > 0 ? (
                        <>
                          <span>Plats #{myStanding.rank} av {statusSummary?.standings.length ?? 0}</span>
                          {myStanding.rankDelta !== 0 && (
                            <span
                              className={`nyar-status-rank-delta ${myStanding.rankDelta > 0 ? 'nyar-status-rank-delta--up' : 'nyar-status-rank-delta--down'}`}
                            >
                              {myStanding.rankDelta > 0 ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                              {Math.abs(myStanding.rankDelta)}
                            </span>
                          )}
                          {myStanding.currentStreak >= 2 && (
                            <span className="nyar-status-streak-chip">
                              <Flame size={11} />
                              {myStanding.currentStreak}
                            </span>
                          )}
                        </>
                      ) : (
                        <span>Ert lag är anslutet</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="nyar-pill nyar-pill--gold" style={{ fontSize: '0.95rem', flexShrink: 0 }}>
                  <Trophy size={15} />
                  {myTeam?.score ?? 0} p
                </div>
              </div>

              {statusSummary && statusSummary.roundsPlayed > 0 && snapshot?.phase !== 'lobby' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {myStanding && myStanding.lastRoundPoints !== null && (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '0.65rem 0.85rem',
                        borderRadius: '12px',
                        background: 'rgba(8, 13, 30, 0.6)',
                        border: '1px solid var(--nyar-border)',
                        fontSize: '0.88rem',
                      }}
                    >
                      <span style={{ color: 'var(--nyar-text-muted)' }}>
                        Senaste frågan (#{statusSummary.roundsPlayed})
                      </span>
                      <strong style={{ color: myStanding.lastRoundPoints > 0 ? '#34d399' : '#94a3b8' }}>
                        +{myStanding.lastRoundPoints} p
                      </strong>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <div style={{ fontSize: '0.74rem', fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--nyar-gold-soft)' }}>
                      Ställning efter {statusSummary.roundsPlayed} {statusSummary.roundsPlayed === 1 ? 'fråga' : 'frågor'}
                    </div>
                    {statusSummary.standings.map((row) => {
                      const isMe = row.team.id === session.teamId;
                      return (
                        <div
                          key={row.team.id}
                          className="nyar-team-row"
                          style={{
                            padding: '0.5rem 0.7rem',
                            borderColor: isMe ? 'var(--nyar-gold)' : undefined,
                            background: isMe ? 'rgba(251, 191, 36, 0.12)' : undefined,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                            <span style={{ fontWeight: 800, width: '1.8rem', color: row.rank === 1 ? '#fbbf24' : '#94a3b8' }}>
                              #{row.rank}
                            </span>
                            <span className="nyar-team-swatch" style={{ width: 10, height: 10, background: row.team.color }} />
                            <span style={{ fontWeight: isMe ? 800 : 600, fontSize: '0.92rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {row.team.name}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0 }}>
                            {row.lastRoundPoints !== null && row.lastRoundPoints > 0 && (
                              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#34d399' }}>
                                +{row.lastRoundPoints}
                              </span>
                            )}
                            <strong style={{ fontSize: '0.95rem' }}>{row.team.score} p</strong>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {statusSummary.stats[0] && (
                    <div className="nyar-stat-card" style={{ borderColor: 'var(--nyar-border)' }}>
                      <div className="nyar-stat-label">
                        <span>{statusSummary.stats[0].icon}</span>
                        <span>{statusSummary.stats[0].label}</span>
                      </div>
                      <div className="nyar-stat-headline" style={{ fontSize: '0.94rem' }}>
                        {statusSummary.stats[0].headline}
                      </div>
                      <div className="nyar-stat-detail">{statusSummary.stats[0].detail}</div>
                    </div>
                  )}
                </div>
              ) : (
                <div
                  style={{
                    padding: '1rem',
                    borderRadius: '12px',
                    background: 'rgba(8, 13, 30, 0.55)',
                    border: '1px dashed var(--nyar-border)',
                    color: 'var(--nyar-text-muted)',
                    fontSize: '0.92rem',
                    lineHeight: 1.5,
                  }}
                >
                  {snapshot?.phase === 'lobby' && 'Snyggt! Ni är med i lobbyn. Titta på storskärmen medan övriga lag ansluter.'}
                  {snapshot?.phase === 'active' && 'Quizet är igång — väntar på att quizmaster startar nästa fråga.'}
                  {snapshot?.phase === 'paused' && 'Paus just nu. Fyll på glasen så kör vi snart vidare!'}
                  {snapshot?.phase === 'finished' && 'Tack för ikväll! Se slutresultatet på storskärmen.'}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', color: 'var(--nyar-text-muted)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Users size={15} />
                  {snapshot?.teams.length ?? 0} lag i rummet
                </span>
                <button type="button" className="nyar-btn nyar-btn--ghost" onClick={handleLeaveLocal}>
                  <LogOut size={15} />
                  Byt lag
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
