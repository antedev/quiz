import React, { useEffect, useState } from 'react';
import { Check, Clock, Lock, Monitor, Pause, Quote, Sparkles, X } from 'lucide-react';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import { formatLiveActionError, sendTeamTrueFalseAnswer } from '../../engine/liveClient.ts';

interface TrueFalseTeamPanelProps {
  snapshot: LiveRoomSnapshot;
  teamToken: string;
  isSv: boolean;
  clockOffsetMs: number;
  onSnapshotUpdate: (next: LiveRoomSnapshot) => void;
}

export const TrueFalseTeamPanel: React.FC<TrueFalseTeamPanelProps> = ({
  snapshot,
  teamToken,
  isSv,
  clockOffsetMs,
  onSnapshotUpdate,
}) => {
  const round = snapshot.activeTrueFalseRound;
  const [submittingChoice, setSubmittingChoice] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);

  useEffect(() => {
    setSubmittingChoice(null);
    setError(null);
  }, [round?.questionId, round?.startedAt]);

  useEffect(() => {
    if (!round) return;
    const needsTimer = Boolean(round.endsAt && round.status === 'answering');
    const needsWait = Boolean(
      round.status === 'revealed' &&
        round.revealAnswerAt &&
        Date.now() + clockOffsetMs < round.revealAnswerAt
    );
    if (!needsTimer && !needsWait) return;
    setNow(Date.now() + clockOffsetMs);
    const id = window.setInterval(() => setNow(Date.now() + clockOffsetMs), 200);
    return () => window.clearInterval(id);
  }, [round?.endsAt, round?.status, round?.revealAnswerAt, round?.revealNonce, clockOffsetMs]);

  if (!round) return null;

  const isPaused = round.pausedRemainingMs !== null && round.pausedRemainingMs !== undefined;
  const remainingSec = isPaused
    ? Math.max(0, Math.ceil((round.pausedRemainingMs ?? 0) / 1000))
    : round.endsAt !== null
      ? Math.max(0, Math.ceil((round.endsAt - now) / 1000))
      : null;

  const timerExpired = !isPaused && remainingSec !== null && remainingSec <= 0;
  const myChoice = round.mySubmission?.choice ?? null;
  const hasSubmitted = myChoice !== null;
  const isLockedForTeam =
    round.status !== 'answering' || isPaused || (timerExpired && hasSubmitted);

  const isWaitingForTvReveal =
    round.status === 'answers_revealed' ||
    (round.status === 'revealed' && round.revealAnswerAt !== null && now < round.revealAnswerAt);
  const canShowMobileResult = round.status === 'revealed' && !isWaitingForTvReveal;

  const myResult =
    canShowMobileResult && round.results && snapshot.selfTeam
      ? round.results.find((r) => r.teamId === snapshot.selfTeam!.id) ?? null
      : null;

  const handlePick = async (choice: boolean) => {
    if (isLockedForTeam || submittingChoice !== null) return;
    if (myChoice === choice) return;
    setError(null);
    setSubmittingChoice(choice);
    try {
      const next = await sendTeamTrueFalseAnswer(snapshot.code, teamToken, choice);
      onSnapshotUpdate(next);
    } catch (err) {
      setError(formatLiveActionError(err, isSv));
    } finally {
      setSubmittingChoice(null);
    }
  };

  const formatChoiceLabel = (choice: boolean) =>
    choice ? (isSv ? 'Sant' : 'True') : (isSv ? 'Falskt' : 'False');

  return (
    <main
      style={{
        flex: 1,
        padding: '14px',
        maxWidth: '520px',
        width: '100%',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      <div
        style={{
          background: '#fff',
          border: '1.5px solid var(--border-color)',
          borderRadius: '18px',
          padding: '16px',
          boxShadow: 'var(--shadow-md)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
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
            }}
          >
            ⚖️ {isSv ? 'Sant eller falskt' : 'True or False'} · {round.points} p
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
              {isPaused ? <Pause size={12} /> : <Clock size={12} />}
              {isPaused
                ? isSv ? `PAUS (${remainingSec}s)` : `PAUSED (${remainingSec}s)`
                : timerExpired
                  ? isSv ? 'Tiden ute!' : 'Time up!'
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

        {/* Påstående / Citat */}
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '14px',
            background: round.style === 'quote' ? '#faf6ed' : '#f8fafc',
            border: `1.5px solid ${round.style === 'quote' ? '#e5dac6' : '#e2e8f0'}`,
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          {round.style === 'quote' ? (
            <span style={{ fontSize: '0.7rem', fontWeight: 900, color: '#9a7618', letterSpacing: '0.08em', textTransform: 'uppercase', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Quote size={12} />
              {isSv ? 'Citat' : 'Quote'}
            </span>
          ) : round.attribution ? (
            <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#2563eb', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
              {round.attribution}
            </span>
          ) : null}

          <div
            className={round.style === 'quote' ? 'quote-font' : undefined}
            style={{
              fontSize: round.style === 'quote' ? '1.16rem' : '1.08rem',
              fontWeight: round.style === 'quote' ? 700 : 800,
              fontStyle: round.style === 'quote' ? 'italic' : 'normal',
              lineHeight: 1.38,
              color: '#0f172a',
              whiteSpace: 'pre-line',
            }}
          >
            {round.style === 'quote' ? `“${round.statement}”` : round.statement}
          </div>

          {round.style === 'quote' && round.attribution && (
            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#6e6255' }}>
              — {round.attribution}
            </div>
          )}
        </div>

        {isWaitingForTvReveal ? (
          <div
            style={{
              padding: '20px 14px',
              borderRadius: '14px',
              background: '#eff6ff',
              border: '1.5px solid #93c5fd',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Monitor size={28} style={{ color: '#2563eb' }} />
            <div style={{ fontWeight: 900, fontSize: '1.05rem', color: '#0f172a' }}>
              {isSv ? 'Titta på storskärmen!' : 'Watch the big screen!'}
            </div>
            <div style={{ fontSize: '0.84rem', color: '#475569' }}>
              {round.status === 'answers_revealed'
                ? isSv ? 'Lagens svar visas nu — invänta facit!' : 'Team answers are up — waiting for the verdict!'
                : isSv ? 'Facit avslöjas just nu!' : 'Revealing the answer!'}
            </div>
            {myChoice !== null && (
              <div
                style={{
                  marginTop: '4px',
                  padding: '4px 12px',
                  borderRadius: '999px',
                  background: '#fff',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                  color: myChoice ? '#166534' : '#991b1b',
                }}
              >
                {isSv ? 'Ert svar:' : 'Your answer:'} {myChoice ? '✓' : '✗'} {formatChoiceLabel(myChoice)}
              </div>
            )}
          </div>
        ) : canShowMobileResult ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div
              style={{
                padding: '14px',
                borderRadius: '14px',
                background: round.answer ? '#f0fdf4' : '#fef2f2',
                border: `1.5px solid ${round.answer ? '#86efac' : '#fca5a5'}`,
              }}
            >
              <div
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.07em',
                  color: round.answer ? '#166534' : '#991b1b',
                }}
              >
                {isSv ? 'Rätt svar' : 'Correct answer'}
              </div>
              <div
                style={{
                  fontSize: '1.55rem',
                  fontWeight: 900,
                  color: round.answer ? '#15803d' : '#dc2626',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  marginTop: '2px',
                }}
              >
                {round.answer ? <Check size={24} strokeWidth={3} /> : <X size={24} strokeWidth={3} />}
                <span>{round.answer !== undefined ? formatChoiceLabel(round.answer).toUpperCase() : '–'}</span>
              </div>
              {round.explanation && (
                <p style={{ margin: '6px 0 0', fontSize: '0.86rem', color: '#334155', lineHeight: 1.45 }}>
                  {round.explanation}
                </p>
              )}
            </div>

            {myResult ? (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '12px',
                  background: myResult.correct ? '#f0fdf4' : '#fef2f2',
                  border: `1.5px solid ${myResult.correct ? '#86efac' : '#fecaca'}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: '0.96rem', color: myResult.correct ? '#166534' : '#991b1b' }}>
                    {myResult.correct
                      ? isSv ? '✓ Rätt svar!' : '✓ Correct!'
                      : isSv ? '✗ Fel svar' : '✗ Wrong answer'}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: '#475569' }}>
                    {isSv ? 'Ni svarade' : 'You picked'}{' '}
                    <strong>{formatChoiceLabel(myResult.choice)}</strong>
                  </div>
                </div>
                <span style={{ fontWeight: 900, fontSize: '1.15rem', color: myResult.correct ? '#166534' : '#64748b' }}>
                  +{myResult.points} p
                </span>
              </div>
            ) : (
              <div style={{ fontSize: '0.86rem', color: '#64748b', textAlign: 'center', padding: '8px' }}>
                {isSv ? 'Ert lag hann inte skicka in ett svar (+0 p).' : 'Your team did not submit an answer (+0 pts).'}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {isPaused && (
              <div
                style={{
                  padding: '8px 12px',
                  borderRadius: '10px',
                  background: '#fef3c7',
                  border: '1px solid #fcd34d',
                  color: '#92400e',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  textAlign: 'center',
                }}
              >
                ⏸ {isSv ? 'Spelet är pausat av quizmastern' : 'Game paused by host'}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              {([true, false] as const).map((choice) => {
                const selected = myChoice === choice;
                const isBusyThis = submittingChoice === choice;
                const primaryColor = choice ? '#16a34a' : '#dc2626';
                const lightBg = choice ? '#f0fdf4' : '#fef2f2';
                const lightBorder = choice ? '#86efac' : '#fca5a5';
                const darkText = choice ? '#166534' : '#991b1b';

                return (
                  <button
                    key={String(choice)}
                    type="button"
                    disabled={isLockedForTeam || submittingChoice !== null}
                    onClick={() => void handlePick(choice)}
                    aria-pressed={selected}
                    style={{
                      minHeight: '112px',
                      padding: '16px 12px',
                      borderRadius: '16px',
                      border: `2.5px solid ${selected ? primaryColor : lightBorder}`,
                      background: selected ? primaryColor : lightBg,
                      color: selected ? '#fff' : darkText,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      cursor: isLockedForTeam ? 'default' : 'pointer',
                      opacity: isLockedForTeam && !selected ? 0.5 : 1,
                      boxShadow: selected ? `0 8px 22px ${primaryColor}44` : 'var(--shadow-sm)',
                    }}
                  >
                    <span
                      style={{
                        width: '40px',
                        height: '40px',
                        borderRadius: '999px',
                        background: selected ? 'rgba(255,255,255,0.22)' : '#fff',
                        color: selected ? '#fff' : primaryColor,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: selected ? '2px solid rgba(255,255,255,0.6)' : `1.5px solid ${lightBorder}`,
                      }}
                    >
                      {choice ? <Check size={24} strokeWidth={3} /> : <X size={24} strokeWidth={3} />}
                    </span>
                    <span style={{ fontSize: '1.18rem', fontWeight: 900, letterSpacing: '0.02em' }}>
                      {isBusyThis
                        ? isSv ? 'Sparar...' : 'Saving...'
                        : formatChoiceLabel(choice).toUpperCase()}
                    </span>
                  </button>
                );
              })}
            </div>

            {error && (
              <div style={{ padding: '7px 10px', borderRadius: '9px', background: '#fef2f2', color: '#991b1b', fontSize: '0.8rem', fontWeight: 700 }}>
                {error}
              </div>
            )}

            <div
              style={{
                fontSize: '0.8rem',
                fontWeight: 700,
                color: hasSubmitted ? '#166534' : '#64748b',
                textAlign: 'center',
              }}
            >
              {hasSubmitted
                ? isLockedForTeam
                  ? isSv
                    ? `🔒 Svaret är låst: ${formatChoiceLabel(myChoice)}`
                    : `🔒 Answer locked: ${formatChoiceLabel(myChoice)}`
                  : isSv
                    ? `✓ Sparat: ${formatChoiceLabel(myChoice)} — ni kan byta val tills svaren låses.`
                    : `✓ Saved: ${formatChoiceLabel(myChoice)} — you can switch until locked.`
                : isSv
                  ? 'Tryck på Sant eller Falskt för att skicka in ert svar.'
                  : 'Tap True or False to submit your answer.'}
            </div>
          </div>
        )}
      </div>
    </main>
  );
};
