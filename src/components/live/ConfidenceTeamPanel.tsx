import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Lock, Monitor, Send, Sparkles, Target } from 'lucide-react';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import {
  CONFIDENCE_EXACT_BONUS,
  CONFIDENCE_MARGIN_TIERS,
  computeConfidenceInterval,
  formatQuizNumber,
  type ConfidenceMarginPct,
} from '../../../shared/partyMechanics.ts';
import { formatLiveActionError, sendTeamConfidenceAnswer } from '../../engine/liveClient.ts';

interface ConfidenceTeamPanelProps {
  snapshot: LiveRoomSnapshot;
  teamToken: string;
  isSv: boolean;
  clockOffsetMs: number;
  onSnapshotUpdate: (next: LiveRoomSnapshot) => void;
}

export const ConfidenceTeamPanel: React.FC<ConfidenceTeamPanelProps> = ({
  snapshot,
  teamToken,
  isSv,
  clockOffsetMs,
  onSnapshotUpdate,
}) => {
  const round = snapshot.activeConfidenceRound;
  const teamColor = snapshot.selfTeam?.color ?? '#2563eb';
  const langKey = isSv ? 'sv' : 'en';

  const [rawValue, setRawValue] = useState<string>(() =>
    round?.mySubmission ? String(round.mySubmission.value) : ''
  );
  const [marginPct, setMarginPct] = useState<ConfidenceMarginPct>(
    () => round?.mySubmission?.marginPct ?? 10
  );
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);
  const [dragging, setDragging] = useState(false);
  const meterRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!round) return;
    if (round.mySubmission) {
      setRawValue(String(round.mySubmission.value));
      setMarginPct(round.mySubmission.marginPct);
    } else {
      setRawValue('');
      setMarginPct(10);
    }
    setFeedback(null);
    setError(null);
  }, [round?.questionId, round?.startedAt]);

  useEffect(() => {
    if (!round) return;
    const needsTimer = Boolean(round.endsAt && round.status === 'answering');
    const needsWait = Boolean(
      round.status === 'revealed' && round.revealAnswerAt && Date.now() + clockOffsetMs < round.revealAnswerAt
    );
    if (!needsTimer && !needsWait) return;
    setNow(Date.now() + clockOffsetMs);
    const id = window.setInterval(() => setNow(Date.now() + clockOffsetMs), 200);
    return () => window.clearInterval(id);
  }, [round?.endsAt, round?.status, round?.revealAnswerAt, round?.revealNonce, clockOffsetMs]);

  const parsedValue = useMemo(() => {
    if (!round) return null;
    const cleaned = rawValue.replace(/\s+/g, '').replace(',', '.');
    if (!cleaned || cleaned === '-') return null;
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return null;
    if (!round.allowNegative && n < 0) return null;
    return Math.round(n);
  }, [rawValue, round]);

  const interval = useMemo(() => {
    if (!round || parsedValue === null) return null;
    return computeConfidenceInterval(parsedValue, marginPct, {
      allowNegative: round.allowNegative,
    });
  }, [round, parsedValue, marginPct]);

  if (!round) return null;

  const isPaused = round.pausedRemainingMs !== null && round.pausedRemainingMs !== undefined;
  const remainingSec = isPaused
    ? Math.max(0, Math.ceil((round.pausedRemainingMs ?? 0) / 1000))
    : round.endsAt
      ? Math.max(0, Math.ceil((round.endsAt - now) / 1000))
      : null;
  const timerExpired = !isPaused && remainingSec !== null && remainingSec <= 0;
  const hasSubmitted = Boolean(round.mySubmission);
  const isLockedForTeam = round.status !== 'answering' || (timerExpired && hasSubmitted);
  const isStep2Disabled = isLockedForTeam || parsedValue === null;

  const isWaitingForTvReveal =
    round.status === 'guesses_revealed' ||
    (round.status === 'revealed' && round.revealAnswerAt !== null && now < round.revealAnswerAt);
  const canShowMobileResult = round.status === 'revealed' && !isWaitingForTvReveal;

  const myResult = canShowMobileResult && round.results && snapshot.selfTeam
    ? round.results.find((r) => r.teamId === snapshot.selfTeam!.id) ?? null
    : null;

  const tierIndex = CONFIDENCE_MARGIN_TIERS.findIndex((t) => t.marginPct === marginPct);
  const currentTier = CONFIDENCE_MARGIN_TIERS[tierIndex] ?? CONFIDENCE_MARGIN_TIERS[0]!;

  const updateMarginFromPointer = (clientX: number) => {
    const el = meterRef.current;
    if (!el || isStep2Disabled) return;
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedValue === null || isLockedForTeam) return;
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      const next = await sendTeamConfidenceAnswer(snapshot.code, teamToken, parsedValue, marginPct);
      onSnapshotUpdate(next);
      setFeedback(isSv ? 'Svar sparat!' : 'Answer saved!');
    } catch (err) {
      setError(formatLiveActionError(err, isSv));
    } finally {
      setSubmitting(false);
    }
  };

  const barWidthPct =
    tierIndex <= 0 ? 4 : Math.round((tierIndex / (CONFIDENCE_MARGIN_TIERS.length - 1)) * 96);

  return (
    <main style={{ flex: 1, padding: '14px', maxWidth: '520px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div
        style={{
          background: '#fff',
          border: '1.5px solid var(--border-color)',
          borderRadius: '18px',
          padding: '16px',
          boxShadow: 'var(--shadow-md)',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <span
            style={{
              padding: '4px 10px',
              borderRadius: '999px',
              background: '#eff6ff',
              color: '#1d4ed8',
              fontWeight: 800,
              fontSize: '0.76rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Target size={13} />
            {isSv ? 'Intervallgissning' : 'Confidence Interval'}
          </span>

          {remainingSec !== null && round.status === 'answering' && (
            <span
              style={{
                padding: '3px 9px',
                borderRadius: '8px',
                background: isPaused ? '#fef3c7' : remainingSec <= 10 ? '#fef2f2' : '#0f172a',
                color: isPaused ? '#92400e' : remainingSec <= 10 ? '#b91c1c' : '#fff',
                fontFamily: 'ui-monospace, monospace',
                fontWeight: 900,
                fontSize: '0.82rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <Clock size={12} />
              {isPaused
                ? isSv ? `PAUS (${remainingSec}s)` : `PAUSED (${remainingSec}s)`
                : timerExpired
                  ? (isSv ? 'Tiden ute!' : 'Time up!')
                  : `${remainingSec} s`}
            </span>
          )}
          {round.status === 'locked' && (
            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#475569', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Lock size={13} />
              {isSv ? 'Låst — titta på storskärmen!' : 'Locked!'}
            </span>
          )}
          {canShowMobileResult && (
            <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#fef3c7', color: '#92400e', fontWeight: 800, fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Sparkles size={13} />
              {isSv ? 'Facit avslöjat' : 'Revealed'}
            </span>
          )}
        </div>

        <h2 style={{ margin: 0, fontSize: '1.05rem', lineHeight: 1.32, color: '#0f172a' }}>
          {round.prompt}
        </h2>

        {isWaitingForTvReveal ? (
          <div style={{ padding: '20px 14px', borderRadius: '14px', background: '#eff6ff', border: '1.5px solid #93c5fd', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
            <Monitor size={28} style={{ color: '#2563eb' }} />
            <div style={{ fontWeight: 900, fontSize: '1.05rem', color: '#0f172a' }}>
              {isSv ? 'Titta på storskärmen!' : 'Watch the big screen!'}
            </div>
            <div style={{ fontSize: '0.84rem', color: '#475569' }}>
              {round.status === 'guesses_revealed'
                ? isSv ? 'Lagens gissningar och staplar visas nu — invänta facit!' : 'Guesses are up — waiting for the answer!'
                : isSv ? 'Facit avslöjas just nu!' : 'Revealing the answer!'}
            </div>
            {round.mySubmission && (
              <div style={{ marginTop: '4px', padding: '4px 12px', borderRadius: '999px', background: '#fff', border: '1px solid #cbd5e1', fontSize: '0.84rem', fontWeight: 700, color: '#0f172a' }}>
                {isSv ? 'Ert svar:' : 'Your answer:'}{' '}
                <strong>{formatQuizNumber(round.mySubmission.value, langKey)}</strong> (
                {CONFIDENCE_MARGIN_TIERS.find((t) => t.marginPct === round.mySubmission?.marginPct)?.points ?? 0} p)
              </div>
            )}
          </div>
        ) : canShowMobileResult ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ padding: '14px', borderRadius: '14px', background: '#fffbeb', border: '1.5px solid #fcd34d' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#92400e' }}>
                {isSv ? 'Rätt svar' : 'Correct answer'}
              </div>
              <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#0f172a' }}>
                {round.answer !== undefined ? formatQuizNumber(round.answer, langKey) : '–'} {round.unit}
              </div>
              {round.explanation && (
                <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: '#475569' }}>{round.explanation}</p>
              )}
            </div>

            {myResult ? (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '12px',
                  background: myResult.hit ? '#f0fdf4' : '#fef2f2',
                  border: `1.5px solid ${myResult.hit ? '#86efac' : '#fecaca'}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: '0.96rem', color: myResult.hit ? '#166534' : '#991b1b' }}>
                    {myResult.exactHit
                      ? isSv
                        ? `🎯 Mitt i prick! (+${CONFIDENCE_EXACT_BONUS} p exaktbonus)`
                        : `🎯 Spot on! (+${CONFIDENCE_EXACT_BONUS} bonus)`
                      : myResult.hit
                        ? isSv ? 'Inom ert intervall!' : 'Within your interval!'
                        : isSv ? 'Utanför ert intervall' : 'Outside your interval'}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: '#475569' }}>
                    {formatQuizNumber(myResult.value, langKey)} → {formatQuizNumber(myResult.low, langKey)} –{' '}
                    {formatQuizNumber(myResult.high, langKey)} {round.unit}
                  </div>
                </div>
                <span style={{ fontWeight: 900, fontSize: '1.12rem', color: myResult.hit ? '#166534' : '#64748b' }}>
                  +{myResult.points} p
                </span>
              </div>
            ) : (
              <div style={{ fontSize: '0.86rem', color: '#64748b', textAlign: 'center' }}>
                {isSv ? 'Ert lag hann inte skicka in ett svar.' : 'Your team did not submit an answer.'}
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {/* STEG 1: Sätt en siffra */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 900, color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ width: '20px', height: '20px', borderRadius: '999px', background: '#1e3a8a', color: '#fff', fontSize: '0.72rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                  1
                </span>
                {isSv ? 'Skriv er gissning' : 'Enter your guess'}
              </label>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'stretch' }}>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder={isSv ? 'Skriv ert tal...' : 'Enter number...'}
                  value={rawValue}
                  onChange={(e) => setRawValue(e.target.value)}
                  disabled={isLockedForTeam}
                  autoFocus
                  style={{
                    flex: 1,
                    minHeight: '48px',
                    padding: '10px 14px',
                    borderRadius: '12px',
                    border: `2px solid ${parsedValue === null ? '#2563eb' : '#cbd5e1'}`,
                    fontSize: '1.25rem',
                    fontWeight: 900,
                    color: '#0f172a',
                    outline: 'none',
                  }}
                />
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '0 14px',
                    borderRadius: '12px',
                    background: '#f1f5f9',
                    border: '1.5px solid #cbd5e1',
                    color: '#334155',
                    fontWeight: 800,
                    fontSize: '0.88rem',
                    flexShrink: 0,
                  }}
                >
                  {round.unit}
                </span>
              </div>
            </div>

            {/* STEG 2: Symmetrisk intervallväljare (nedtonad tills en siffra skrivs, inga +/- knappar!) */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                padding: '12px',
                borderRadius: '14px',
                background: isStep2Disabled ? '#f8fafc' : '#eff6ff',
                border: `1.5px solid ${isStep2Disabled ? '#e2e8f0' : '#93c5fd'}`,
                opacity: isStep2Disabled ? 0.5 : 1,
                pointerEvents: isStep2Disabled ? 'none' : 'auto',
                transition: 'opacity 180ms ease, background 180ms ease, border-color 180ms ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 900, color: '#1e3a8a', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '20px', height: '20px', borderRadius: '999px', background: isStep2Disabled ? '#94a3b8' : '#1e3a8a', color: '#fff', fontSize: '0.72rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    2
                  </span>
                  {isSv ? 'Välj bredd på intervallet' : 'Choose interval width'}
                </span>
                <span
                  style={{
                    padding: '2px 9px',
                    borderRadius: '999px',
                    background: '#0f172a',
                    color: '#fbbf24',
                    fontSize: '0.78rem',
                    fontWeight: 900,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {currentTier.points} p · {currentTier.label}
                </span>
              </div>

              {interval ? (
                <div style={{ textAlign: 'center', fontSize: '1.08rem', fontWeight: 800, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
                  {marginPct === 0
                    ? `${isSv ? 'Exakt' : 'Exact'} ${formatQuizNumber(interval.low, langKey)} ${round.unit}`
                    : `${formatQuizNumber(interval.low, langKey)} – ${formatQuizNumber(interval.high, langKey)} ${round.unit}`}
                </div>
              ) : (
                <div style={{ textAlign: 'center', fontSize: '0.82rem', fontWeight: 600, color: '#64748b' }}>
                  {isSv
                    ? 'Skriv en siffra i steg 1 först för att välja intervall'
                    : 'Enter a number in step 1 first to adjust your interval'}
                </div>
              )}

              {/* Dragbar symmetrisk intervall-linjal (full bredd, inga +/- knappar!) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div
                  ref={meterRef}
                  onPointerDown={(e) => {
                    if (isStep2Disabled) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDragging(true);
                    updateMarginFromPointer(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    if (!dragging || isStep2Disabled) return;
                    updateMarginFromPointer(e.clientX);
                  }}
                  onPointerUp={(e) => {
                    setDragging(false);
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }}
                  onPointerCancel={() => setDragging(false)}
                  role="slider"
                  aria-label={isSv ? 'Dra utåt eller inåt för att ändra bredd på intervallet' : 'Drag to adjust interval width'}
                  aria-valuemin={0}
                  aria-valuemax={CONFIDENCE_MARGIN_TIERS.length - 1}
                  aria-valuenow={tierIndex}
                  aria-disabled={isStep2Disabled}
                  tabIndex={isStep2Disabled ? -1 : 0}
                  style={{
                    position: 'relative',
                    height: '32px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: isStep2Disabled ? 'default' : 'ew-resize',
                    touchAction: 'none',
                    userSelect: 'none',
                  }}
                >
                  <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: '6px', transform: 'translateY(-50%)', borderRadius: '999px', background: '#cbd5e1' }} />
                  <div
                    style={{
                      position: 'relative',
                      width: `${barWidthPct}%`,
                      height: '16px',
                      borderRadius: '999px',
                      background: teamColor,
                      transition: dragging ? 'none' : 'width 200ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  >
                    {tierIndex > 0 && (
                      <>
                        <span style={{ position: 'absolute', left: '-6px', top: '50%', width: '16px', height: '24px', borderRadius: '6px', background: '#0f172a', border: '2px solid #fff', transform: 'translateY(-50%)', color: '#fff', fontSize: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          ‹
                        </span>
                        <span style={{ position: 'absolute', right: '-6px', top: '50%', width: '16px', height: '24px', borderRadius: '6px', background: '#0f172a', border: '2px solid #fff', transform: 'translateY(-50%)', color: '#fff', fontSize: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          ›
                        </span>
                      </>
                    )}
                  </div>
                  <div
                    style={{
                      position: 'absolute',
                      left: '50%',
                      top: '50%',
                      width: '14px',
                      height: '14px',
                      borderRadius: '50%',
                      background: '#fff',
                      border: '2.5px solid #0f172a',
                      transform: 'translate(-50%, -50%)',
                    }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', fontWeight: 700, color: '#475569' }}>
                  <span>🎯 {isSv ? 'Smalt = mer poäng' : 'Narrow = more pts'}</span>
                  <span>🛡️ {isSv ? 'Brett = säkrare' : 'Wide = safer'}</span>
                </div>
              </div>

              {/* 7 kompakta nivåknappar: poäng överst, liten %-siffra under */}
              <div
                role="radiogroup"
                aria-label={isSv ? 'Intervallnivå' : 'Interval tier'}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                  gap: '4px',
                }}
              >
                {CONFIDENCE_MARGIN_TIERS.map((tier) => {
                  const active = tier.marginPct === marginPct;
                  return (
                    <button
                      key={tier.marginPct}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={isStep2Disabled}
                      onClick={() => setMarginPct(tier.marginPct)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '1px',
                        padding: '6px 2px',
                        borderRadius: '9px',
                        border: `1.5px solid ${active ? '#1e3a8a' : '#cbd5e1'}`,
                        background: active ? '#1e3a8a' : '#fff',
                        color: active ? '#fff' : '#0f172a',
                        cursor: isStep2Disabled ? 'default' : 'pointer',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      <span style={{ fontSize: '0.8rem', fontWeight: 900, lineHeight: 1.05 }}>{tier.points}p</span>
                      <span style={{ fontSize: '0.62rem', fontWeight: 700, opacity: active ? 0.85 : 0.65, lineHeight: 1.05 }}>
                        {tier.marginPct === 0 ? (isSv ? 'Exakt' : 'Exact') : tier.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div style={{ padding: '7px 10px', borderRadius: '9px', background: '#fef2f2', color: '#991b1b', fontSize: '0.8rem', fontWeight: 700 }}>
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isLockedForTeam || submitting || parsedValue === null}
              style={{
                minHeight: '48px',
                borderRadius: '12px',
                border: 'none',
                background:
                  isLockedForTeam || parsedValue === null
                    ? '#94a3b8'
                    : 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                color: '#fff',
                fontWeight: 800,
                fontSize: '0.98rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '7px',
                cursor: isLockedForTeam || parsedValue === null ? 'default' : 'pointer',
              }}
            >
              {feedback && !submitting ? <Check size={16} /> : <Send size={16} />}
              <span>
                {isLockedForTeam
                  ? isSv ? 'Svaret är låst' : 'Answer locked'
                  : submitting
                    ? isSv ? 'Sparar...' : 'Saving...'
                    : hasSubmitted
                      ? isSv ? 'Uppdatera svar' : 'Update answer'
                      : isSv ? 'Skicka svar' : 'Submit answer'}
              </span>
            </button>

            {feedback && (
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#166534', textAlign: 'center' }}>
                ✓ {feedback} {isSv ? 'Ni kan ändra tills frågan låses.' : 'You can update until locked.'}
              </div>
            )}
          </form>
        )}
      </div>
    </main>
  );
};
