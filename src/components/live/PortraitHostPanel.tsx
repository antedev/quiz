import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  ChevronRight,
  Clock,
  Eye,
  Lock,
  Pause,
  Play,
  Plus,
  X,
} from 'lucide-react';
import type { HostActionRequest, LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import { PORTRAIT_STEPS, getPortraitStepPoints } from '../../../shared/partyMechanics.ts';

interface PortraitHostPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  actionBusy: boolean;
  clockOffsetMs: number;
  onAction: (action: HostActionRequest) => Promise<void>;
}

export const PortraitHostPanel: React.FC<PortraitHostPanelProps> = ({
  snapshot,
  isSv,
  actionBusy,
  clockOffsetMs,
  onAction,
}) => {
  const round = snapshot.activePortraitRound;
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);

  useEffect(() => {
    if (!round || round.status !== 'active' || !round.stepEndsAt) return;
    setNow(Date.now() + clockOffsetMs);
    const id = window.setInterval(() => setNow(Date.now() + clockOffsetMs), 200);
    return () => window.clearInterval(id);
  }, [round?.status, round?.step, round?.stepEndsAt, clockOffsetMs]);

  if (!round) return null;

  const isPaused = round.pausedRemainingMs !== null;
  const remainingSec = isPaused
    ? Math.max(0, Math.ceil((round.pausedRemainingMs ?? 0) / 1000))
    : round.stepEndsAt !== null
      ? Math.max(0, Math.ceil((round.stepEndsAt - now) / 1000))
      : null;

  const stepConfig = PORTRAIT_STEPS.find((s) => s.step === round.step) ?? PORTRAIT_STEPS[0]!;
  const isRevealed = round.status === 'revealed';
  const isLocked = round.status === 'locked';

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
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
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
            🖼️ {isSv ? 'VEM ÄR DET?' : 'WHO IS IT?'}
          </span>
          <span style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
            {isRevealed
              ? isSv ? 'Facit avslöjat' : 'Revealed'
              : isLocked
                ? isSv ? 'Låst — redo för avslöjande' : 'Locked — ready to reveal'
                : `${stepConfig.label} / 3 · ${stepConfig.points} p`}
          </span>
          {remainingSec !== null && round.status === 'active' && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '3px 9px',
                borderRadius: '8px',
                background: isPaused ? '#fef3c7' : (round.step === 3 ? remainingSec <= 10 : remainingSec <= 5) ? '#fef2f2' : '#f1f5f9',
                color: isPaused ? '#92400e' : (round.step === 3 ? remainingSec <= 10 : remainingSec <= 5) ? '#b91c1c' : '#0f172a',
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
          {round.answeredTeams.length} / {snapshot.teams.length} {isSv ? 'lag har svarat' : 'teams answered'}
        </span>
      </div>

      {/* Facit-kort för Quizmastern */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '14px',
          padding: '12px',
          borderRadius: '14px',
          background: '#f8fafc',
          border: '1px solid #cbd5e1',
        }}
      >
        <img
          src={round.imageUrl}
          alt={round.answerName ?? ''}
          style={{
            width: '56px',
            height: '72px',
            borderRadius: '10px',
            objectFit: 'cover',
            objectPosition: 'center 20%',
            flexShrink: 0,
            border: '1.5px solid #cbd5e1',
          }}
        />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 900, fontSize: '1.08rem', color: '#0f172a' }}>
            {round.answerName}
            {round.lifespan && (
              <span style={{ marginLeft: '8px', fontWeight: 700, fontSize: '0.86rem', color: '#64748b' }}>
                ({round.lifespan})
              </span>
            )}
          </div>
          {round.summary && (
            <div style={{ fontSize: '0.82rem', color: '#475569', marginTop: '3px' }}>{round.summary}</div>
          )}
          <div style={{ fontSize: '0.78rem', color: '#1d4ed8', fontWeight: 700, marginTop: '4px' }}>
            {isSv
              ? 'Lag får byta svar på nästa steg — bara det sista svaret räknas.'
              : 'Teams may update on the next step — only the last answer counts.'}
          </div>
        </div>
      </div>

      {/* Kontroller */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {round.status === 'active' && (
          <>
            {round.stepEndsAt !== null || isPaused ? (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => onAction({ action: isPaused ? 'resume' : 'pause' })}
                style={{
                  padding: '9px 14px',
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
            ) : null}

            <button
              type="button"
              disabled={actionBusy}
              onClick={() => onAction({ action: 'add_time', seconds: 10 })}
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
                gap: '4px',
                cursor: 'pointer',
              }}
            >
              <Plus size={14} />
              10s
            </button>

            {round.step < 3 && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => onAction({ action: 'advance_portrait_step' })}
                style={{
                  padding: '9px 15px',
                  borderRadius: '10px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: '0.86rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  cursor: 'pointer',
                }}
              >
                <ChevronRight size={15} />
                {isSv
                  ? `Nästa steg → Steg ${round.step + 1} (${PORTRAIT_STEPS[round.step]?.points ?? 0} p)`
                  : `Next → Step ${round.step + 1}`}
              </button>
            )}

            <button
              type="button"
              disabled={actionBusy}
              onClick={() => onAction({ action: 'lock_portrait_round' })}
              style={{
                padding: '9px 14px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#334155',
                fontWeight: 800,
                fontSize: '0.84rem',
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

        {!isRevealed ? (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onAction({ action: 'reveal_portrait_round' })}
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              background: isLocked || round.step === 3 ? 'linear-gradient(135deg, #15803d, #16a34a)' : '#0f172a',
              color: '#fff',
              fontWeight: 800,
              fontSize: '0.86rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer',
            }}
          >
            <Eye size={15} />
            {isSv ? 'Avslöja & ge poäng' : 'Reveal & Score'}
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
                fontSize: '0.86rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
              }}
            >
              <BarChart3 size={15} />
              {isSv ? 'Visa ställning' : 'Show Standings'}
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
                fontSize: '0.86rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
              }}
            >
              <span>{isSv ? 'Nästa fråga' : 'Next Question'}</span>
              <ArrowRight size={15} />
            </button>
          </>
        )}
      </div>

      {/* Live-förhandsvisning av lagens senaste svar */}
      {(round.results ?? []).length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {(round.results ?? []).map((r) => (
            <span
              key={r.teamId}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 10px',
                borderRadius: '999px',
                fontSize: '0.78rem',
                fontWeight: 700,
                background: r.correct ? '#f0fdf4' : '#fef2f2',
                border: `1.5px solid ${r.correct ? '#86efac' : '#fecaca'}`,
                color: r.correct ? '#166534' : '#991b1b',
              }}
            >
              <span style={{ width: '8px', height: '8px', borderRadius: '999px', background: r.teamColor }} />
              <span>
                {r.teamName}: “{r.guess}” (S{r.submittedStep} · {getPortraitStepPoints(r.submittedStep)}p)
              </span>
              {r.correct ? <Check size={12} /> : <X size={12} />}
            </span>
          ))}
        </div>
      )}
    </section>
  );
};
