import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  Clock,
  Eye,
  Lock,
  Pause,
  Play,
  Plus,
  Quote,
  RotateCcw,
  X,
} from 'lucide-react';
import type { HostActionRequest, LiveRoomSnapshot } from '../../../shared/liveRoom.ts';

interface TrueFalseHostPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  actionBusy: boolean;
  clockOffsetMs: number;
  onAction: (action: HostActionRequest) => Promise<void>;
}

export const TrueFalseHostPanel: React.FC<TrueFalseHostPanelProps> = ({
  snapshot,
  isSv,
  actionBusy,
  clockOffsetMs,
  onAction,
}) => {
  const round = snapshot.activeTrueFalseRound;
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);

  useEffect(() => {
    if (!round || round.status !== 'answering' || !round.endsAt) return;
    setNow(Date.now() + clockOffsetMs);
    const id = window.setInterval(() => setNow(Date.now() + clockOffsetMs), 200);
    return () => window.clearInterval(id);
  }, [round?.status, round?.endsAt, clockOffsetMs]);

  if (!round) return null;

  const isPaused = round.pausedRemainingMs !== null && round.pausedRemainingMs !== undefined;
  const remainingSec = isPaused
    ? Math.max(0, Math.ceil((round.pausedRemainingMs ?? 0) / 1000))
    : round.endsAt !== null
      ? Math.max(0, Math.ceil((round.endsAt - now) / 1000))
      : null;

  const isRevealed = round.status === 'revealed';
  const isAnswersShown = round.status === 'answers_revealed';
  const results = round.results ?? [];
  const trueResults = results.filter((r) => r.choice === true);
  const falseResults = results.filter((r) => r.choice === false);
  const hasMore = snapshot.hasMoreQuestions !== false;

  return (
    <section
      style={{
        background: '#fff',
        border: '1.5px solid var(--border-color)',
        borderRadius: '18px',
        padding: '18px',
        boxShadow: 'var(--shadow-sm)',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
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
            ⚖️ {isSv ? 'SANT ELLER FALSKT' : 'TRUE OR FALSE'} · {round.points} P
          </span>

          {round.status === 'answering' && remainingSec !== null && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '3px 9px',
                borderRadius: '8px',
                background: isPaused ? '#fef3c7' : remainingSec <= 10 ? '#fef2f2' : '#f1f5f9',
                color: isPaused ? '#92400e' : remainingSec <= 10 ? '#b91c1c' : '#0f172a',
                fontFamily: 'ui-monospace, monospace',
                fontWeight: 900,
                fontSize: '0.84rem',
              }}
            >
              <Clock size={13} />
              {isPaused ? (isSv ? `PAUS (${remainingSec}s)` : `PAUSED (${remainingSec}s)`) : `${remainingSec}s`}
            </span>
          )}
        </div>

        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
          {round.answeredTeamIds.length} / {snapshot.teams.length} {isSv ? 'lag har svarat' : 'teams answered'}
        </span>
      </div>

      <div>
        <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '6px' }}>
          {round.style === 'quote' && <Quote size={12} />}
          <span>
            {round.status === 'answering'
              ? isSv ? 'Svar öppna' : 'Accepting answers'
              : round.status === 'locked'
                ? isSv ? 'Låst' : 'Locked'
                : isAnswersShown
                  ? isSv ? 'Lagens svar visade (paus före facit)' : 'Team answers shown (paused)'
                  : isSv ? 'Facit avslöjat' : 'Answer revealed'}
          </span>
        </div>

        <h2
          className={round.style === 'quote' ? 'quote-font' : undefined}
          style={{
            margin: '4px 0 6px',
            fontSize: '1.18rem',
            fontStyle: round.style === 'quote' ? 'italic' : 'normal',
            color: '#0f172a',
            lineHeight: 1.35,
            whiteSpace: 'pre-line',
          }}
        >
          {round.style === 'quote' ? `“${round.statement}”` : round.statement}
        </h2>

        {round.attribution && (
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#64748b', marginBottom: '6px' }}>
            {round.style === 'quote' ? `— ${round.attribution}` : round.attribution}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.88rem', color: '#334155', fontWeight: 700 }}>
          <span>{isSv ? 'Facit:' : 'Answer:'}</span>
          {round.answer !== undefined && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '2px 10px',
                borderRadius: '999px',
                background: round.answer ? '#dcfce7' : '#fee2e2',
                color: round.answer ? '#166534' : '#991b1b',
                border: `1px solid ${round.answer ? '#86efac' : '#fca5a5'}`,
                fontWeight: 900,
                fontSize: '0.82rem',
              }}
            >
              {round.answer ? <Check size={13} /> : <X size={13} />}
              {round.answer ? (isSv ? 'SANT' : 'TRUE') : (isSv ? 'FALSKT' : 'FALSE')}
            </span>
          )}
          {round.explanation && (
            <span style={{ fontWeight: 500, color: '#64748b' }}>— {round.explanation}</span>
          )}
        </div>
      </div>

      {/* Kontroller */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {round.status === 'answering' && (
          <>
            {(round.endsAt !== null || isPaused) && (
              <>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => onAction({ action: isPaused ? 'resume' : 'pause' })}
                  style={{
                    padding: '9px 13px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    background: '#fff',
                    color: '#0f172a',
                    fontWeight: 800,
                    fontSize: '0.84rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    cursor: 'pointer',
                  }}
                >
                  {isPaused ? <Play size={14} /> : <Pause size={14} />}
                  {isPaused ? (isSv ? 'Återuppta' : 'Resume') : isSv ? 'Pausa' : 'Pause'}
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => onAction({ action: 'add_time', seconds: 10 })}
                  style={{
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    background: '#fff',
                    color: '#0f172a',
                    fontWeight: 800,
                    fontSize: '0.84rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    cursor: 'pointer',
                  }}
                >
                  <Plus size={14} />
                  10s
                </button>
              </>
            )}
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => onAction({ action: 'lock_true_false_round' })}
              style={{
                padding: '9px 14px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#0f172a',
                fontWeight: 800,
                fontSize: '0.85rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <Lock size={14} />
              {isSv ? 'Lås svar' : 'Lock'}
            </button>
          </>
        )}

        {!isRevealed && (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onAction({ action: 'reveal_true_false_answers' })}
            style={{
              padding: '9px 15px',
              borderRadius: '10px',
              border: isAnswersShown ? '1px solid #cbd5e1' : 'none',
              background: isAnswersShown ? '#fff' : 'linear-gradient(135deg, #1e3a8a, #2563eb)',
              color: isAnswersShown ? '#0f172a' : '#fff',
              fontWeight: 800,
              fontSize: '0.85rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              cursor: 'pointer',
            }}
          >
            <Eye size={14} />
            {isAnswersShown
              ? isSv ? 'Visa svar igen' : 'Replay answers'
              : isSv ? '1. Visa lagens svar (paus före facit)' : '1. Show team answers'}
          </button>
        )}

        {!isRevealed ? (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onAction({ action: 'reveal_true_false_round' })}
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              background: isAnswersShown
                ? 'linear-gradient(135deg, #15803d, #16a34a)'
                : '#0f172a',
              color: '#fff',
              fontWeight: 800,
              fontSize: '0.85rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              cursor: 'pointer',
            }}
          >
            <Eye size={14} />
            {isSv ? '2. Avslöja facit & ge poäng' : '2. Reveal & Score'}
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => onAction({ action: 'show_leaderboard' })}
              style={{
                padding: '9px 15px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#0f172a',
                fontWeight: 800,
                fontSize: '0.85rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <BarChart3 size={14} />
              {hasMore
                ? isSv ? 'Visa ställning' : 'Show Standings'
                : isSv ? 'Visa slutresultat' : 'Show Final Results'}
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => onAction({ action: 'next_round' })}
              style={{
                padding: '9px 16px',
                borderRadius: '10px',
                border: 'none',
                background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                color: '#fff',
                fontWeight: 800,
                fontSize: '0.85rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <span>
                {hasMore
                  ? isSv ? 'Nästa fråga' : 'Next Question'
                  : isSv ? 'Avsluta quiz' : 'Finish Quiz'}
              </span>
              <ArrowRight size={15} />
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => onAction({ action: 'reveal_true_false_round' })}
              style={{
                padding: '9px 13px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                background: '#f8fafc',
                color: '#475569',
                fontWeight: 700,
                fontSize: '0.82rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer',
              }}
            >
              <RotateCcw size={13} />
              {isSv ? 'Spela upp igen' : 'Replay'}
            </button>
          </>
        )}
      </div>

      {/* Live-förhandsvisning av lagens svar för quizmastern */}
      {results.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
          {([
            { side: true, list: trueResults, label: isSv ? 'Sant' : 'True' },
            { side: false, list: falseResults, label: isSv ? 'Falskt' : 'False' },
          ] as const).map(({ side, list, label }) => {
            const isCorrectSide = round.answer === side;
            return (
              <div
                key={String(side)}
                style={{
                  padding: '9px 11px',
                  borderRadius: '11px',
                  background: isCorrectSide ? '#f0fdf4' : '#f8fafc',
                  border: `1.5px solid ${isCorrectSide ? '#86efac' : '#e2e8f0'}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ fontSize: '0.76rem', fontWeight: 900, color: side ? '#166534' : '#991b1b', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>
                    {side ? '✓' : '✗'} {label} ({list.length})
                  </span>
                  {isCorrectSide && (
                    <span style={{ fontSize: '0.68rem', color: '#15803d' }}>★ {isSv ? 'Facit' : 'Answer'}</span>
                  )}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                  {list.length === 0 ? (
                    <span style={{ fontSize: '0.74rem', color: '#94a3b8' }}>—</span>
                  ) : (
                    list.map((r) => (
                      <span
                        key={r.teamId}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '2px 8px',
                          borderRadius: '999px',
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          background: '#fff',
                          border: `1px solid ${r.correct ? '#86efac' : '#fecaca'}`,
                          color: '#0f172a',
                        }}
                      >
                        <span style={{ width: '7px', height: '7px', borderRadius: '999px', background: r.teamColor }} />
                        <span>{r.teamName}</span>
                      </span>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
