import React, { useMemo } from 'react';
import { Check, Image as ImageIcon, Lock, Sparkles, X } from 'lucide-react';
import {
  PORTRAIT_STEPS,
  getPortraitStepPoints,
  type NewYearPortraitRoundView,
  type NewYearTeam,
} from '../../../shared/newYearQuiz.ts';

interface PortraitTvBoardProps {
  round: NewYearPortraitRoundView;
  teams: NewYearTeam[];
}

export const PortraitTvBoard: React.FC<PortraitTvBoardProps> = ({ round, teams }) => {
  const stepConfig =
    PORTRAIT_STEPS.find((s) => s.step === round.step) ?? PORTRAIT_STEPS[0]!;
  const isRevealed = round.status === 'revealed';

  const lockedMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of round.lockedTeams) {
      map.set(entry.teamId, entry.lockedStep);
    }
    return map;
  }, [round.lockedTeams]);

  const resultMap = useMemo(() => {
    const map = new Map<string, NonNullable<NewYearPortraitRoundView['results']>[number]>();
    for (const r of round.results ?? []) {
      map.set(r.teamId, r);
    }
    return map;
  }, [round.results]);

  return (
    <div className="nyar-card nyar-card--hero" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <span className="nyar-pill nyar-pill--gold">
            <ImageIcon size={15} />
            Porträtt-klarnaren · In Memoriam 2026
          </span>
          {isRevealed && (
            <span className="nyar-pill nyar-pill--gold">
              <Sparkles size={14} />
              Facit avslöjat
            </span>
          )}
        </div>

        {/* 3-stegs poängindikator */}
        <div className="nyar-portrait-stepper">
          {PORTRAIT_STEPS.map((s) => {
            const active = !isRevealed && s.step === round.step;
            const passed = isRevealed || s.step < round.step;
            return (
              <div
                key={s.step}
                className={[
                  'nyar-portrait-step-pill',
                  active ? 'nyar-portrait-step-pill--active' : '',
                  passed ? 'nyar-portrait-step-pill--passed' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <span>{s.label}</span>
                <strong>{s.points} p</strong>
              </div>
            );
          })}
        </div>
      </div>

      {/* Huvudlayout: stort porträtt till vänster + ledtrådar & facit till höger */}
      <div className="nyar-portrait-tv-grid">
        <div className={`nyar-portrait-frame nyar-portrait-frame--lg ${isRevealed ? 'nyar-portrait-frame--revealed' : ''}`}>
          <img
            src={round.imageUrl}
            alt={isRevealed && round.answerName ? round.answerName : 'Hemligt porträtt'}
            className="nyar-portrait-img"
            style={{
              filter: isRevealed ? 'blur(0px)' : `blur(${stepConfig.blurPx}px)`,
              transform: isRevealed ? 'scale(1)' : `scale(${stepConfig.scale})`,
            }}
          />
          {!isRevealed && (
            <div className="nyar-portrait-step-overlay">
              {stepConfig.points} p
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', justifyContent: 'center' }}>
          {isRevealed ? (
            <div className="nyar-conf-result-box" style={{ padding: '1.15rem 1.25rem' }}>
              <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--nyar-gold-soft)', letterSpacing: '0.06em' }}>
                IN MEMORIAM · {round.lifespan}
              </div>
              <h2 style={{ margin: '0.2rem 0 0', fontSize: 'clamp(1.7rem, 3.2vw, 2.4rem)', color: '#ffffff' }}>
                {round.answerName}
              </h2>
              {round.summary && (
                <p className="nyar-subtitle" style={{ margin: '0.45rem 0 0', fontSize: '1rem', color: '#e2e8f0' }}>
                  {round.summary}
                </p>
              )}
            </div>
          ) : (
            <h2 style={{ margin: 0, fontSize: 'clamp(1.45rem, 2.6vw, 2rem)', color: '#ffffff' }}>
              Vem är profilen som lämnade oss 2026?
            </h2>
          )}

          <div className="nyar-portrait-clues nyar-portrait-clues--tv">
            {PORTRAIT_STEPS.map((s, idx) => {
              const clue = round.visibleClues[idx];
              return (
                <div
                  key={s.step}
                  className={`nyar-portrait-clue-item nyar-portrait-clue-item--tv ${clue ? 'nyar-portrait-clue-item--visible' : ''}`}
                >
                  <span className="nyar-portrait-clue-badge">{s.points} p</span>
                  <span>{clue ?? 'Låses upp i nästa steg...'}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Lagstatus / resultat */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
        <div style={{ fontSize: '0.9rem', color: 'var(--nyar-text-muted)' }}>
          {isRevealed
            ? 'Resultat för lagen:'
            : `${round.lockedTeams.length} av ${teams.length} lag har låst in sitt svar`}
        </div>

        <div className="nyar-portrait-teams-grid">
          {teams.map((team) => {
            const lockedStep = lockedMap.get(team.id);
            const res = resultMap.get(team.id);

            if (isRevealed) {
              return (
                <div
                  key={team.id}
                  className="nyar-team-row"
                  style={{
                    borderColor: res?.correct
                      ? '#10e89b'
                      : res
                        ? 'rgba(255, 77, 121, 0.45)'
                        : undefined,
                    background: res?.correct
                      ? 'rgba(16, 232, 155, 0.16)'
                      : 'rgba(15, 23, 42, 0.65)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                    <span className="nyar-team-swatch" style={{ background: team.color }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '1rem' }}>{team.name}</div>
                      <div style={{ fontSize: '0.84rem', color: '#cbd5e1' }}>
                        {res ? `“${res.guess}” (Steg ${res.lockedStep})` : 'Inget svar'}
                      </div>
                    </div>
                  </div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      fontWeight: 800,
                      fontSize: '1.05rem',
                      color: res?.correct ? '#10e89b' : '#94a3b8',
                    }}
                  >
                    {res?.correct ? <Check size={17} /> : res ? <X size={16} /> : null}
                    {res?.correct ? `+${res.points} p` : '0 p'}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={team.id}
                className="nyar-pill"
                style={{
                  padding: '0.55rem 0.9rem',
                  fontSize: '0.96rem',
                  borderColor: lockedStep ? 'rgba(251, 191, 36, 0.75)' : undefined,
                  background: lockedStep ? 'rgba(251, 191, 36, 0.14)' : undefined,
                }}
              >
                <span className="nyar-team-swatch" style={{ background: team.color }} />
                <span style={{ fontWeight: 700 }}>{team.name}</span>
                {lockedStep ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: 'var(--nyar-gold-soft)', fontSize: '0.84rem' }}>
                    <Lock size={13} />
                    Steg {lockedStep} ({getPortraitStepPoints(lockedStep as 1 | 2 | 3)} p)
                  </span>
                ) : (
                  <span style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>tittar...</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
