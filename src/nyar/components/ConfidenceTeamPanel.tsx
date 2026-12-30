import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Lock, Minus, Monitor, Plus, Send, Sparkles, Target } from 'lucide-react';
import {
  CONFIDENCE_MARGIN_TIERS,
  computeConfidenceInterval,
  formatNyarNumber,
  type ConfidenceMarginPct,
  type NewYearConfidenceRoundView,
} from '../../../shared/newYearQuiz.ts';
import { submitConfidenceAnswer, type StoredNyarTeamSession } from '../nyarClient.ts';

interface ConfidenceTeamPanelProps {
  code: string;
  round: NewYearConfidenceRoundView;
  session: StoredNyarTeamSession;
  teamColor: string;
}

export const ConfidenceTeamPanel: React.FC<ConfidenceTeamPanelProps> = ({
  code,
  round,
  session,
  teamColor,
}) => {
  const [rawValue, setRawValue] = useState<string>(() =>
    round.mySubmission ? String(round.mySubmission.value) : ''
  );
  const [marginPct, setMarginPct] = useState<ConfidenceMarginPct>(
    () => round.mySubmission?.marginPct ?? 10
  );
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [dragging, setDragging] = useState(false);
  const meterRef = useRef<HTMLDivElement | null>(null);

  // Återställ formuläret när en ny fråga startar
  useEffect(() => {
    if (round.mySubmission) {
      setRawValue(String(round.mySubmission.value));
      setMarginPct(round.mySubmission.marginPct);
    } else {
      setRawValue('');
      setMarginPct(10);
    }
    setFeedback(null);
    setError(null);
  }, [round.questionId, round.startedAt]);

  // Tickar för både nedräkning och fördröjd reveal (väntar på TV:n)
  useEffect(() => {
    const needsTimerTick = Boolean(round.endsAt && round.status === 'answering');
    const needsRevealWait = Boolean(
      round.status === 'revealed' && round.revealAnswerAt && Date.now() < round.revealAnswerAt
    );
    if (!needsTimerTick && !needsRevealWait) return;

    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [round.endsAt, round.status, round.revealAnswerAt, round.revealNonce]);

  const remainingSec = round.endsAt ? Math.max(0, Math.ceil((round.endsAt - now) / 1000)) : null;
  const timerExpired = remainingSec !== null && remainingSec <= 0;
  const hasSubmitted = Boolean(round.mySubmission);
  const isLockedForTeam =
    round.status !== 'answering' || (timerExpired && hasSubmitted);

  // Mobilen väntar både under 'guesses_revealed' (paus före facit) och tills TV:n avslöjat facit
  const isWaitingForTvReveal =
    round.status === 'guesses_revealed' ||
    (round.status === 'revealed' &&
      round.revealAnswerAt !== null &&
      now < round.revealAnswerAt);
  const canShowMobileResult = round.status === 'revealed' && !isWaitingForTvReveal;

  const parsedValue = useMemo(() => {
    const cleaned = rawValue.replace(/\s+/g, '').replace(',', '.');
    if (!cleaned || cleaned === '-') return null;
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return null;
    if (!round.allowNegative && n < 0) return null;
    return Math.round(n);
  }, [rawValue, round.allowNegative]);

  const interval = useMemo(() => {
    if (parsedValue === null) return null;
    return computeConfidenceInterval(parsedValue, marginPct, {
      allowNegative: round.allowNegative,
    });
  }, [parsedValue, marginPct, round.allowNegative]);

  const myResult = useMemo(() => {
    if (!canShowMobileResult || !round.results) return null;
    return round.results.find((r) => r.teamId === session.teamId) ?? null;
  }, [canShowMobileResult, round.results, session.teamId]);

  const tierIndex = CONFIDENCE_MARGIN_TIERS.findIndex((t) => t.marginPct === marginPct);
  const currentTier = CONFIDENCE_MARGIN_TIERS[tierIndex] ?? CONFIDENCE_MARGIN_TIERS[0]!;

  const stepMargin = (dir: -1 | 1) => {
    const nextIdx = Math.max(0, Math.min(CONFIDENCE_MARGIN_TIERS.length - 1, tierIndex + dir));
    setMarginPct(CONFIDENCE_MARGIN_TIERS[nextIdx]!.marginPct);
  };

  // Dra i stapeln: avstånd från mitten mappar smidigt till de 7 stegen (0..6)
  const updateMarginFromPointer = (clientX: number) => {
    const el = meterRef.current;
    if (!el || isLockedForTeam) return;
    const rect = el.getBoundingClientRect();
    const halfWidth = Math.max(1, rect.width / 2);
    const center = rect.left + halfWidth;
    const ratio = Math.min(1, Math.abs(clientX - center) / halfWidth);
    const idx = Math.min(
      CONFIDENCE_MARGIN_TIERS.length - 1,
      Math.max(0, Math.round(ratio * (CONFIDENCE_MARGIN_TIERS.length - 1)))
    );
    setMarginPct(CONFIDENCE_MARGIN_TIERS[idx]!.marginPct);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isLockedForTeam) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateMarginFromPointer(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || isLockedForTeam) return;
    updateMarginFromPointer(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedValue === null || isLockedForTeam) return;
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await submitConfidenceAnswer(code, session.teamToken, {
        teamId: session.teamId,
        value: parsedValue,
        marginPct,
      });
      setFeedback('Svar sparat!');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Kunde inte skicka svar');
    } finally {
      setSubmitting(false);
    }
  };

  const barWidthPct =
    tierIndex <= 0
      ? 4
      : Math.round((tierIndex / (CONFIDENCE_MARGIN_TIERS.length - 1)) * 96);

  return (
    <div className="nyar-card nyar-card--hero nyar-conf-mobile-card">
      <div className="nyar-conf-toprow">
        <span className="nyar-pill nyar-pill--gold" style={{ padding: '0.2rem 0.6rem', fontSize: '0.76rem' }}>
          <Target size={13} />
          Intervallgissning
        </span>
        {remainingSec !== null && round.status === 'answering' && (
          <span
            className="nyar-pill"
            style={{
              padding: '0.2rem 0.6rem',
              fontSize: '0.78rem',
              borderColor: remainingSec <= 10 ? 'rgba(255, 77, 121, 0.8)' : undefined,
              color: remainingSec <= 10 ? '#ffd6e0' : 'var(--nyar-gold-soft)',
            }}
          >
            <Clock size={13} />
            {timerExpired ? 'Tiden ute!' : `${remainingSec} s`}
          </span>
        )}
        {round.status === 'locked' && (
          <span className="nyar-pill" style={{ padding: '0.2rem 0.6rem', fontSize: '0.76rem' }}>
            <Lock size={13} />
            Låst — titta på TV:n!
          </span>
        )}
        {isWaitingForTvReveal && (
          <span className="nyar-pill nyar-pill--gold" style={{ padding: '0.2rem 0.6rem', fontSize: '0.76rem' }}>
            <Monitor size={13} />
            Titta på TV:n!
          </span>
        )}
        {canShowMobileResult && (
          <span className="nyar-pill nyar-pill--gold" style={{ padding: '0.2rem 0.6rem', fontSize: '0.76rem' }}>
            <Sparkles size={13} />
            Facit avslöjat
          </span>
        )}
      </div>

      <div>
        <h2 className="nyar-conf-prompt">{round.prompt}</h2>
        {round.hint && <p className="nyar-conf-hint">{round.hint}</p>}
      </div>

      {isWaitingForTvReveal ? (
        <div className="nyar-tv-watch-card">
          <Monitor size={30} style={{ color: 'var(--nyar-gold)' }} />
          <div style={{ fontWeight: 800, fontSize: '1.1rem', color: '#fffaf0' }}>
            Titta på storskärmen!
          </div>
          <div style={{ fontSize: '0.88rem', color: 'var(--nyar-text-muted)' }}>
            {round.status === 'guesses_revealed'
              ? 'Lagens gissningar och staplar visas nu — invänta facit på TV:n.'
              : 'Facit avslöjas på storskärmen just nu!'}
          </div>
          {round.mySubmission && (
            <div className="nyar-pill" style={{ marginTop: '0.25rem' }}>
              Ert svar: <strong style={{ color: '#fff' }}>{formatNyarNumber(round.mySubmission.value)}</strong> (
              {CONFIDENCE_MARGIN_TIERS.find((t) => t.marginPct === round.mySubmission?.marginPct)?.points ?? 0} p)
            </div>
          )}
        </div>
      ) : canShowMobileResult ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          <div className="nyar-conf-result-box">
            <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--nyar-gold-soft)' }}>
              Rätt svar
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#fffaf0' }}>
              {round.answer !== undefined ? formatNyarNumber(round.answer) : '–'} {round.unit}
            </div>
            {round.explanation && (
              <p className="nyar-subtitle" style={{ margin: '0.25rem 0 0', fontSize: '0.86rem' }}>
                {round.explanation}
              </p>
            )}
          </div>

          {myResult ? (
            <div
              className="nyar-team-row"
              style={{
                borderColor: myResult.hit ? 'rgba(16, 232, 155, 0.75)' : 'rgba(255, 77, 121, 0.5)',
                background: myResult.hit ? 'rgba(16, 232, 155, 0.16)' : 'rgba(255, 77, 121, 0.1)',
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                  {myResult.exactHit
                    ? '🎯 Mitt i prick! (+1p exaktbonus)'
                    : myResult.hit
                      ? 'Mitt i spannet! Träff!'
                      : 'Utanför spannet denna gång'}
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>
                  {formatNyarNumber(myResult.value)} → {formatNyarNumber(myResult.low)} –{' '}
                  {formatNyarNumber(myResult.high)} {round.unit}
                </div>
              </div>
              <span className="nyar-pill nyar-pill--gold" style={{ fontSize: '0.98rem' }}>
                +{myResult.points} p
              </span>
            </div>
          ) : (
            <div className="nyar-subtitle" style={{ fontSize: '0.88rem' }}>
              Ert lag hann inte skicka in ett svar på den här frågan.
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="nyar-conf-form">
          {timerExpired && !hasSubmitted && round.status === 'answering' && (
            <div className="nyar-announcement" style={{ padding: '0.6rem 0.8rem', fontSize: '0.82rem' }}>
              Tiden är ute — skicka in snabbt innan frågan låses!
            </div>
          )}

          {/* Kompakt tal-inmatning */}
          <div className="nyar-conf-input-row">
            <input
              className="nyar-input nyar-conf-number-input"
              type="text"
              inputMode="numeric"
              placeholder="Skriv ert tal..."
              value={rawValue}
              onChange={(e) => setRawValue(e.target.value)}
              disabled={isLockedForTeam}
            />
            <span className="nyar-conf-unit-tag">{round.unit}</span>
          </div>

          {/* Dragbar intervall-kontroll utan % -brus */}
          <div className="nyar-conf-control">
            <div className="nyar-conf-control-head">
              <div className="nyar-conf-range-inline">
                {interval ? (
                  marginPct === 0 ? (
                    <>
                      Exakt <strong>{formatNyarNumber(interval.low)}</strong> {round.unit}
                    </>
                  ) : (
                    <>
                      <strong>{formatNyarNumber(interval.low)}</strong> –{' '}
                      <strong>{formatNyarNumber(interval.high)}</strong> {round.unit}
                    </>
                  )
                ) : (
                  <span style={{ color: 'var(--nyar-text-muted)', fontSize: '0.86rem' }}>
                    Ange tal och dra i stapeln
                  </span>
                )}
              </div>
              <span className="nyar-conf-pts-badge">{currentTier.points} p</span>
            </div>

            {/* Dragbar stapel med - / + på sidorna */}
            <div className="nyar-conf-line-wrap">
              <button
                type="button"
                className="nyar-step-btn"
                disabled={isLockedForTeam || tierIndex <= 0}
                onClick={() => stepMargin(-1)}
                aria-label="Smalare spann (fler poäng)"
              >
                <Minus size={15} />
              </button>

              <div className="nyar-conf-meter-col">
                <div
                  ref={meterRef}
                  className={`nyar-conf-meter nyar-conf-meter--draggable ${dragging ? 'nyar-conf-meter--dragging' : ''}`}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  role="slider"
                  aria-label="Dra för att ändra bredd på svarsintervallet"
                  aria-valuemin={0}
                  aria-valuemax={CONFIDENCE_MARGIN_TIERS.length - 1}
                  aria-valuenow={tierIndex}
                  tabIndex={isLockedForTeam ? -1 : 0}
                >
                  <div className="nyar-conf-meter-track" />
                  <div
                    className="nyar-conf-meter-fill"
                    style={{
                      width: `${barWidthPct}%`,
                      background: teamColor,
                      boxShadow: `0 0 16px ${teamColor}88`,
                    }}
                  >
                    {tierIndex > 0 && (
                      <>
                        <span className="nyar-conf-drag-handle nyar-conf-drag-handle--left" />
                        <span className="nyar-conf-drag-handle nyar-conf-drag-handle--right" />
                      </>
                    )}
                  </div>
                  <div className="nyar-conf-meter-center" />
                </div>
                {interval ? (
                  <div className="nyar-conf-meter-labels">
                    <span>{formatNyarNumber(interval.low)}</span>
                    <span className="nyar-conf-meter-mid">
                      {parsedValue !== null ? formatNyarNumber(parsedValue) : ''}
                    </span>
                    <span>{formatNyarNumber(interval.high)}</span>
                  </div>
                ) : (
                  <div className="nyar-conf-meter-labels" style={{ justifyContent: 'center' }}>
                    <span>Dra utåt för bredare spann</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="nyar-step-btn"
                disabled={isLockedForTeam || tierIndex >= CONFIDENCE_MARGIN_TIERS.length - 1}
                onClick={() => stepMargin(1)}
                aria-label="Bredare spann (färre poäng)"
              >
                <Plus size={15} />
              </button>
            </div>

            {/* 7 rena poäng-segment utan ±XX% brus */}
            <div className="nyar-margin-strip" role="radiogroup" aria-label="Poängnivå">
              {CONFIDENCE_MARGIN_TIERS.map((tier) => {
                const active = tier.marginPct === marginPct;
                return (
                  <button
                    key={tier.marginPct}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={isLockedForTeam}
                    className={`nyar-margin-seg ${active ? 'nyar-margin-seg--active' : ''}`}
                    onClick={() => setMarginPct(tier.marginPct)}
                  >
                    <span className="nyar-margin-seg-pct">{tier.points}p</span>
                  </button>
                );
              })}
            </div>
          </div>

          {error && <div className="nyar-error" style={{ padding: '0.5rem 0.75rem', fontSize: '0.84rem' }}>{error}</div>}

          <div className="nyar-conf-submit-row">
            <button
              className="nyar-btn nyar-btn--primary"
              type="submit"
              disabled={isLockedForTeam || submitting || parsedValue === null}
              style={{ width: '100%', padding: '0.78rem 1rem', fontSize: '0.98rem' }}
            >
              {feedback && !submitting ? <Check size={16} /> : <Send size={16} />}
              {isLockedForTeam
                ? 'Svaret är låst'
                : submitting
                  ? 'Sparar...'
                  : hasSubmitted
                    ? 'Uppdatera svar'
                    : 'Skicka svar'}
            </button>
            {feedback && (
              <div className="nyar-conf-saved-note">
                <Check size={14} />
                <span>{feedback} Du kan ändra tills tiden går ut eller frågan låses.</span>
              </div>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
