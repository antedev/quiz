import React, { useEffect, useMemo, useState } from 'react';
import { Check, Image as ImageIcon, Lock, Send, Sparkles } from 'lucide-react';
import {
  PORTRAIT_STEPS,
  getPortraitStepPoints,
  type NewYearPortraitRoundView,
} from '../../../shared/newYearQuiz.ts';
import { submitPortraitAnswer, type StoredNyarTeamSession } from '../nyarClient.ts';

interface PortraitTeamPanelProps {
  round: NewYearPortraitRoundView;
  session: StoredNyarTeamSession;
}

export const PortraitTeamPanel: React.FC<PortraitTeamPanelProps> = ({ round, session }) => {
  const [guess, setGuess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setGuess('');
    setError(null);
  }, [round.questionId, round.startedAt]);

  const stepConfig =
    PORTRAIT_STEPS.find((s) => s.step === round.step) ?? PORTRAIT_STEPS[0]!;
  const isRevealed = round.status === 'revealed';
  const mySub = round.mySubmission ?? null;

  const myResult = useMemo(() => {
    if (!isRevealed || !round.results) return null;
    return round.results.find((r) => r.teamId === session.teamId) ?? null;
  }, [isRevealed, round.results, session.teamId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guess.trim() || mySub || isRevealed) return;
    setError(null);
    setSubmitting(true);
    try {
      await submitPortraitAnswer(session.teamToken, {
        teamId: session.teamId,
        guess,
      });
      setGuess('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Kunde inte skicka svar');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="nyar-card nyar-card--hero nyar-conf-mobile-card">
      <div className="nyar-conf-toprow">
        <span className="nyar-pill nyar-pill--gold" style={{ padding: '0.2rem 0.6rem', fontSize: '0.76rem' }}>
          <ImageIcon size={13} />
          Porträtt-klarnaren
        </span>
        {isRevealed ? (
          <span className="nyar-pill nyar-pill--gold" style={{ padding: '0.2rem 0.6rem', fontSize: '0.76rem' }}>
            <Sparkles size={13} />
            Facit avslöjat
          </span>
        ) : (
          <span className="nyar-pill" style={{ padding: '0.2rem 0.6rem', fontSize: '0.76rem' }}>
            Steg {round.step}/3 · <strong style={{ color: 'var(--nyar-gold-soft)' }}>{stepConfig.points} p</strong>
          </span>
        )}
      </div>

      {/* Porträtt + ledtrådar */}
      <div className="nyar-portrait-mobile-row">
        <div className={`nyar-portrait-frame nyar-portrait-frame--sm ${isRevealed ? 'nyar-portrait-frame--revealed' : ''}`}>
          <img
            src={round.imageUrl}
            alt={isRevealed && round.answerName ? round.answerName : 'Hemligt porträtt'}
            className="nyar-portrait-img"
            style={{
              filter: isRevealed ? 'blur(0px)' : `blur(${stepConfig.blurPx}px)`,
              transform: isRevealed ? 'scale(1)' : `scale(${stepConfig.scale})`,
            }}
          />
        </div>

        <div className="nyar-portrait-clues">
          {round.visibleClues.map((clue, idx) => (
            <div key={idx} className="nyar-portrait-clue-item">
              <span className="nyar-portrait-clue-badge">{PORTRAIT_STEPS[idx]!.points}p</span>
              <span>{clue}</span>
            </div>
          ))}
        </div>
      </div>

      {isRevealed ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <div className="nyar-conf-result-box">
            <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--nyar-gold-soft)' }}>
              In Memoriam · {round.lifespan}
            </div>
            <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#fffaf0' }}>
              {round.answerName}
            </div>
            {round.summary && (
              <p className="nyar-subtitle" style={{ margin: '0.2rem 0 0', fontSize: '0.84rem' }}>
                {round.summary}
              </p>
            )}
          </div>

          {myResult ? (
            <div
              className="nyar-team-row"
              style={{
                borderColor: myResult.correct ? 'rgba(16, 232, 155, 0.75)' : 'rgba(255, 77, 121, 0.5)',
                background: myResult.correct ? 'rgba(16, 232, 155, 0.16)' : 'rgba(255, 77, 121, 0.1)',
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>
                  {myResult.correct ? 'Rätt person!' : 'Inte rätt denna gång'}
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>
                  Er gissning: “{myResult.guess}” (Steg {myResult.lockedStep})
                </div>
              </div>
              <span className="nyar-pill nyar-pill--gold" style={{ fontSize: '0.98rem' }}>
                +{myResult.points} p
              </span>
            </div>
          ) : (
            <div className="nyar-subtitle" style={{ fontSize: '0.86rem' }}>
              Ert lag låste inte in något svar på den här personen.
            </div>
          )}
        </div>
      ) : mySub ? (
        <div className="nyar-tv-watch-card" style={{ padding: '1rem' }}>
          <Lock size={22} style={{ color: 'var(--nyar-gold)' }} />
          <div style={{ fontWeight: 800, fontSize: '1.02rem', color: '#fffaf0' }}>
            Inlåst på Steg {mySub.lockedStep} ({getPortraitStepPoints(mySub.lockedStep)} p)!
          </div>
          <div className="nyar-pill">
            Ert svar: <strong style={{ color: '#fff' }}>{mySub.guess}</strong>
          </div>
          <div style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>
            Följ storskärmen medan bilden klarnar för övriga lag!
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="nyar-conf-form">
          <input
            className="nyar-input"
            type="text"
            placeholder="Vem är det på bilden? (t.ex. för- & efternamn)"
            value={guess}
            onChange={(e) => setGuess(e.target.value)}
            autoComplete="off"
          />
          {error && <div className="nyar-error" style={{ padding: '0.45rem 0.7rem', fontSize: '0.84rem' }}>{error}</div>}
          <button
            className="nyar-btn nyar-btn--primary"
            type="submit"
            disabled={submitting || !guess.trim()}
            style={{ width: '100%', padding: '0.78rem 1rem', fontSize: '0.98rem' }}
          >
            {submitting ? <Check size={16} /> : <Send size={16} />}
            {submitting ? 'Låser in...' : `Lås in svar (${stepConfig.points} p)`}
          </button>
          <div style={{ textAlign: 'center', fontSize: '0.76rem', color: 'var(--nyar-text-muted)' }}>
            Du får ett försök per porträtt — vänta in nästa steg om du vill ha tydligare bild!
          </div>
        </form>
      )}
    </div>
  );
};
