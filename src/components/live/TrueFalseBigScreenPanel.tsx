import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Lock, Pause, Quote, X } from 'lucide-react';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import { TestQuestionBanner } from './TestQuestionBanner.tsx';
import { getTrueFalseRevealTimings } from '../../../shared/partyMechanics.ts';

interface TrueFalseBigScreenPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  clockOffsetMs: number;
  utilityBar: React.ReactNode;
}

type RevealStage = 'idle' | 'choices' | 'verdict' | 'scored';

export const TrueFalseBigScreenPanel: React.FC<TrueFalseBigScreenPanelProps> = ({
  snapshot,
  isSv,
  clockOffsetMs,
  utilityBar,
}) => {
  const round = snapshot.activeTrueFalseRound;
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);
  const [stage, setStage] = useState<RevealStage>('idle');
  const prevStatusRef = useRef(round?.status);
  const prevNonceRef = useRef(round?.revealNonce);

  useEffect(() => {
    if (!round?.endsAt || round.status !== 'answering') return;
    setNow(Date.now() + clockOffsetMs);
    const id = window.setInterval(() => setNow(Date.now() + clockOffsetMs), 200);
    return () => window.clearInterval(id);
  }, [round?.endsAt, round?.status, clockOffsetMs]);

  useEffect(() => {
    if (!round) return;
    const prevStatus = prevStatusRef.current;
    const prevNonce = prevNonceRef.current;
    prevStatusRef.current = round.status;
    prevNonceRef.current = round.revealNonce;

    if (round.status !== 'answers_revealed' && round.status !== 'revealed') {
      setStage('idle');
      return;
    }

    const timers: number[] = [];
    if (round.status === 'answers_revealed') {
      setStage('idle');
      timers.push(window.setTimeout(() => setStage('choices'), 180));
      return () => timers.forEach((t) => window.clearTimeout(t));
    }

    const cameFromAnswers = prevStatus === 'answers_revealed' && round.revealNonce !== prevNonce;
    const timings = getTrueFalseRevealTimings(cameFromAnswers);
    if (cameFromAnswers) {
      setStage('choices');
    } else {
      setStage('idle');
      timers.push(window.setTimeout(() => setStage('choices'), timings.choicesMs));
    }
    timers.push(window.setTimeout(() => setStage('verdict'), timings.verdictMs));
    timers.push(window.setTimeout(() => setStage('scored'), timings.scorePopMs));

    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [round?.status, round?.revealNonce]);

  const answeredSet = useMemo(() => new Set(round?.answeredTeamIds ?? []), [round?.answeredTeamIds]);
  const results = round?.results ?? [];
  const trueTeams = useMemo(() => results.filter((r) => r.choice === true), [results]);
  const falseTeams = useMemo(() => results.filter((r) => r.choice === false), [results]);
  const missingTeams = useMemo(
    () => snapshot.teams.filter((t) => !answeredSet.has(t.id)),
    [snapshot.teams, answeredSet]
  );

  if (!round) return null;

  const isPaused = round.pausedRemainingMs !== null && round.pausedRemainingMs !== undefined;
  const remainingSec = isPaused
    ? Math.max(0, Math.ceil((round.pausedRemainingMs ?? 0) / 1000))
    : round.endsAt !== null
      ? Math.max(0, Math.ceil((round.endsAt - now) / 1000))
      : null;

  const isVisualReveal = round.status === 'answers_revealed' || round.status === 'revealed';
  const showChoices = isVisualReveal && stage !== 'idle';
  const showVerdict = round.status === 'revealed' && (stage === 'verdict' || stage === 'scored');
  const showScoreState = round.status === 'revealed' && stage === 'scored';
  const answerIsTrue = round.answer === true;

  const stageLabel =
    round.status === 'locked'
      ? isSv ? 'Svaren är låsta!' : 'Answers locked!'
      : round.status === 'answers_revealed'
        ? isSv ? 'Så har lagen svarat — vad är rätt?' : 'Team answers — what is the truth?'
        : showVerdict
          ? isSv
            ? `Facit: ${answerIsTrue ? 'SANT!' : 'FALSKT!'}`
            : `Answer: ${answerIsTrue ? 'TRUE!' : 'FALSE!'}`
          : round.status === 'revealed'
            ? isSv ? 'Lagens svar...' : 'Team answers...'
            : '';

  const renderVerdictColumn = (side: boolean) => {
    const columnTeams = side ? trueTeams : falseTeams;
    const isWinner = showVerdict && round.answer === side;
    const isLoser = showVerdict && round.answer !== side;
    const label = side ? (isSv ? 'SANT' : 'TRUE') : (isSv ? 'FALSKT' : 'FALSE');
    const accent = side ? '#22c55e' : '#ef4444';
    const softBg = side ? 'rgba(34, 197, 94, 0.14)' : 'rgba(239, 68, 68, 0.14)';

    return (
      <div
        style={{
          position: 'relative',
          borderRadius: '22px',
          padding: '22px 24px',
          background: isWinner
            ? side
              ? 'rgba(22, 163, 74, 0.28)'
              : 'rgba(220, 38, 38, 0.26)'
            : softBg,
          border: isWinner
            ? '3px solid #fbbf24'
            : `1.5px solid ${side ? 'rgba(74, 222, 128, 0.4)' : 'rgba(248, 113, 113, 0.4)'}`,
          boxShadow: isWinner ? '0 0 40px rgba(251, 191, 36, 0.35)' : '0 12px 32px rgba(0,0,0,0.25)',
          opacity: isLoser ? 0.42 : 1,
          transform: isWinner ? 'scale(1.015)' : 'scale(1)',
          transition: 'all 420ms cubic-bezier(0.16, 1, 0.3, 1)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          minHeight: isVisualReveal ? '200px' : '118px',
          justifyContent: isVisualReveal ? 'flex-start' : 'center',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '12px' }}>
            <span
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '14px',
                background: accent,
                color: '#fff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: `0 6px 18px ${accent}66`,
                flexShrink: 0,
              }}
            >
              {side ? <Check size={26} strokeWidth={3} /> : <X size={26} strokeWidth={3} />}
            </span>
            <span style={{ fontSize: 'clamp(1.5rem, 2.6vw, 2.1rem)', fontWeight: 900, letterSpacing: '0.04em', color: '#fff' }}>
              {label}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {isWinner && (
              <span
                style={{
                  padding: '5px 13px',
                  borderRadius: '999px',
                  background: 'linear-gradient(135deg, #fef08a, #fbbf24)',
                  color: '#0f172a',
                  fontWeight: 900,
                  fontSize: '0.88rem',
                  letterSpacing: '0.04em',
                  boxShadow: '0 4px 14px rgba(251,191,36,0.5)',
                }}
              >
                ★ {isSv ? 'RÄTT SVAR!' : 'CORRECT!'}
              </span>
            )}
            {showChoices && (
              <span
                style={{
                  padding: '4px 11px',
                  borderRadius: '999px',
                  background: 'rgba(15, 23, 42, 0.55)',
                  color: '#e2e8f0',
                  fontWeight: 800,
                  fontSize: '0.88rem',
                }}
              >
                {columnTeams.length} {isSv ? 'lag' : columnTeams.length === 1 ? 'team' : 'teams'}
              </span>
            )}
          </div>
        </div>

        {isVisualReveal && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '10px',
              opacity: showChoices ? 1 : 0,
              transform: showChoices ? 'translateY(0)' : 'translateY(8px)',
              transition: 'opacity 320ms ease, transform 320ms ease',
            }}
          >
            {columnTeams.length === 0 ? (
              <span style={{ fontSize: '0.96rem', color: 'rgba(226, 232, 240, 0.65)', fontStyle: 'italic' }}>
                {isSv ? 'Inga lag svarade detta' : 'No teams picked this'}
              </span>
            ) : (
              columnTeams.map((t) => (
                <div
                  key={t.teamId}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '9px',
                    padding: '9px 15px',
                    borderRadius: '999px',
                    background: 'rgba(15, 23, 42, 0.78)',
                    border: `2px solid ${showScoreState && t.correct ? '#4ade80' : t.teamColor}`,
                    fontWeight: 800,
                    fontSize: '1.02rem',
                    color: '#fff',
                  }}
                >
                  <span style={{ width: '11px', height: '11px', borderRadius: '999px', background: t.teamColor, flexShrink: 0 }} />
                  <span>{t.teamName}</span>
                  {showScoreState && (
                    <span
                      style={{
                        color: t.correct ? '#86efac' : '#94a3b8',
                        fontWeight: 900,
                        fontSize: '0.96rem',
                      }}
                    >
                      {t.correct ? `+${t.points} p!` : '0 p'}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
        color: '#fff',
        padding: '24px 36px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <span
            style={{
              padding: '6px 14px',
              borderRadius: '10px',
              background: showVerdict ? '#c59b27' : '#2563eb',
              color: '#fff',
              fontWeight: 900,
              fontSize: '0.94rem',
            }}
          >
            ⚖️ {isSv ? 'SANT ELLER FALSKT' : 'TRUE OR FALSE'} · {round.points} P
            {snapshot.currentRoundIsTest
              ? isSv ? ' · 🧪 TESTFRÅGA (0 P)' : ' · 🧪 TEST (0 PTS)'
              : snapshot.totalQuestions
                ? ` · ${snapshot.questionNumber}/${snapshot.totalQuestions}`
                : ''}
          </span>
          {snapshot.currentRoundIsTest && <TestQuestionBanner variant="tv" isSv={isSv} />}

          {round.status === 'answering' && remainingSec !== null && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '999px',
                background: isPaused ? '#f59e0b' : remainingSec <= 10 ? '#dc2626' : 'rgba(255,255,255,0.12)',
                color: isPaused ? '#0f172a' : '#fff',
                fontFamily: 'ui-monospace, monospace',
                fontWeight: 900,
                fontSize: '1.05rem',
              }}
            >
              {isPaused ? <Pause size={16} /> : <Clock size={16} />}
              {isPaused
                ? isSv ? `PAUS (${remainingSec} s)` : `PAUSED (${remainingSec} s)`
                : remainingSec <= 0
                  ? isSv ? 'Tiden ute!' : 'Time up!'
                  : `${remainingSec} s`}
            </span>
          )}

          {stageLabel && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                color: '#fbbf24',
                fontWeight: 800,
                fontSize: '0.98rem',
              }}
            >
              {round.status === 'locked' && <Lock size={15} />}
              {stageLabel}
            </span>
          )}
        </div>
        {utilityBar}
      </header>

      <main
        style={{
          flex: 1,
          maxWidth: '1260px',
          width: '100%',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: '22px',
        }}
      >
        {/* Påstående / Citat-kort */}
        <div
          style={{
            position: 'relative',
            background: 'rgba(15, 23, 42, 0.72)',
            border: `2px solid ${
              showVerdict
                ? answerIsTrue
                  ? 'rgba(74, 222, 128, 0.75)'
                  : 'rgba(248, 113, 113, 0.75)'
                : 'rgba(96, 165, 250, 0.35)'
            }`,
            borderRadius: '26px',
            padding: 'clamp(26px, 4vw, 46px) clamp(28px, 4.5vw, 56px)',
            textAlign: 'center',
            boxShadow: '0 22px 60px rgba(0, 0, 0, 0.42)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          {round.style === 'quote' ? (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 14px',
                borderRadius: '999px',
                background: 'rgba(251, 191, 36, 0.16)',
                border: '1px solid rgba(251, 191, 36, 0.45)',
                color: '#fde68a',
                fontSize: '0.82rem',
                fontWeight: 900,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
              }}
            >
              <Quote size={14} />
              {isSv ? 'CITAT' : 'QUOTE'}
            </span>
          ) : round.attribution ? (
            <span
              style={{
                padding: '4px 14px',
                borderRadius: '999px',
                background: 'rgba(147, 197, 253, 0.16)',
                border: '1px solid rgba(147, 197, 253, 0.38)',
                color: '#93c5fd',
                fontSize: '0.82rem',
                fontWeight: 800,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
              }}
            >
              {round.attribution}
            </span>
          ) : null}

          <h1
            className={round.style === 'quote' ? 'quote-font' : undefined}
            style={{
              margin: 0,
              maxWidth: '1040px',
              fontSize:
                round.style === 'quote'
                  ? 'clamp(1.85rem, 3.6vw, 3rem)'
                  : 'clamp(1.7rem, 3.2vw, 2.75rem)',
              fontWeight: round.style === 'quote' ? 700 : 800,
              fontStyle: round.style === 'quote' ? 'italic' : 'normal',
              lineHeight: 1.28,
              color: '#ffffff',
              whiteSpace: 'pre-line',
            }}
          >
            {round.style === 'quote' ? `“${round.statement}”` : round.statement}
          </h1>

          {round.style === 'quote' && round.attribution && (
            <div style={{ fontSize: 'clamp(1.05rem, 1.8vw, 1.4rem)', fontWeight: 700, color: '#fde68a' }}>
              — {round.attribution}
            </div>
          )}
        </div>

        {/* Två kolumner: SANT vs FALSKT */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '20px' }}>
          {renderVerdictColumn(true)}
          {renderVerdictColumn(false)}
        </div>

        {/* Förklaring efter avslöjande */}
        {showScoreState && round.explanation && (
          <div
            style={{
              padding: '15px 20px',
              borderRadius: '16px',
              background: 'rgba(251, 191, 36, 0.14)',
              border: '1.5px solid rgba(251, 191, 36, 0.45)',
              fontSize: 'clamp(1rem, 1.55vw, 1.2rem)',
              color: '#f8fafc',
              lineHeight: 1.45,
            }}
          >
            <strong style={{ color: '#fbbf24' }}>{isSv ? 'Visste ni? ' : 'Did you know? '}</strong>
            {round.explanation}
          </div>
        )}

        {/* Under pågående fråga: lagstatus utan spoiler */}
        {!isVisualReveal && (
          <div
            style={{
              background: 'rgba(15, 23, 42, 0.58)',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: '18px',
              padding: '16px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ fontSize: '0.9rem', color: '#94a3b8', fontWeight: 700 }}>
              {round.answeredTeamIds.length} / {snapshot.teams.length}{' '}
              {isSv ? 'lag har svarat' : 'teams answered'}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
              {snapshot.teams.map((t) => {
                const answered = answeredSet.has(t.id);
                return (
                  <div
                    key={t.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 15px',
                      borderRadius: '999px',
                      background: answered ? 'rgba(22, 163, 74, 0.22)' : 'rgba(255,255,255,0.06)',
                      border: `1.5px solid ${answered ? '#4ade80' : 'rgba(255,255,255,0.14)'}`,
                      fontSize: '0.96rem',
                      fontWeight: 700,
                    }}
                  >
                    <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: t.color }} />
                    <span>{t.name}</span>
                    {answered ? (
                      <Check size={15} style={{ color: '#4ade80' }} />
                    ) : (
                      <span style={{ fontSize: '0.82rem', color: '#94a3b8' }}>
                        {isSv ? 'tänker...' : 'thinking...'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Lag som inte hann svara vid facit */}
        {showScoreState && missingTeams.length > 0 && (
          <div style={{ fontSize: '0.9rem', color: '#94a3b8', textAlign: 'center', fontWeight: 600 }}>
            {isSv ? 'Hann inte svara:' : 'Did not answer:'}{' '}
            {missingTeams.map((t) => t.name).join(', ')}
          </div>
        )}
      </main>
    </div>
  );
};
