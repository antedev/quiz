import React from 'react';
import { ArrowRight, BarChart3, Eye, Lock, RotateCcw } from 'lucide-react';
import type { HostActionRequest, LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import { formatQuizNumber } from '../../../shared/partyMechanics.ts';

interface ConfidenceHostPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  actionBusy: boolean;
  onAction: (action: HostActionRequest) => Promise<void>;
}

export const ConfidenceHostPanel: React.FC<ConfidenceHostPanelProps> = ({
  snapshot,
  isSv,
  actionBusy,
  onAction,
}) => {
  const round = snapshot.activeConfidenceRound;
  if (!round) return null;

  const isRevealed = round.status === 'revealed';
  const isGuessesShown = round.status === 'guesses_revealed';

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
          🎯 {isSv ? 'INTERVALLGISSNING' : 'CONFIDENCE INTERVAL'} · {round.unit.toUpperCase()}
        </span>
        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
          {round.answeredTeamIds.length} / {snapshot.teams.length} {isSv ? 'lag har svarat' : 'teams answered'}
        </span>
      </div>

      <div>
        <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {round.status === 'answering'
            ? isSv ? 'Svar öppna' : 'Accepting answers'
            : round.status === 'locked'
              ? isSv ? 'Låst' : 'Locked'
              : isGuessesShown
                ? isSv ? 'Gissningar visade (paus före facit)' : 'Guesses revealed (paused)'
                : isSv ? 'Facit avslöjat' : 'Answer revealed'}
        </div>
        <h2 style={{ margin: '3px 0 6px', fontSize: '1.15rem', color: '#0f172a', lineHeight: 1.3 }}>
          {round.prompt}
        </h2>
        <div style={{ fontSize: '0.88rem', color: '#334155', fontWeight: 700 }}>
          {isSv ? 'Facit:' : 'Answer:'}{' '}
          <strong style={{ color: '#1e3a8a' }}>
            {round.answer !== undefined ? formatQuizNumber(round.answer, isSv ? 'sv' : 'en') : '–'} {round.unit}
          </strong>
          {round.explanation && (
            <span style={{ fontWeight: 500, color: '#64748b' }}> — {round.explanation}</span>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {round.status === 'answering' && (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onAction({ action: 'lock_confidence_round' })}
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
        )}

        {!isRevealed && (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onAction({ action: 'reveal_confidence_guesses' })}
            style={{
              padding: '9px 15px',
              borderRadius: '10px',
              border: isGuessesShown ? '1px solid #cbd5e1' : 'none',
              background: isGuessesShown ? '#fff' : 'linear-gradient(135deg, #1e3a8a, #2563eb)',
              color: isGuessesShown ? '#0f172a' : '#fff',
              fontWeight: 800,
              fontSize: '0.85rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              cursor: 'pointer',
            }}
          >
            <Eye size={14} />
            {isGuessesShown
              ? isSv ? 'Spela upp staplar igen' : 'Replay bars'
              : isSv ? '1. Visa gissningar (paus före facit)' : '1. Show guesses'}
          </button>
        )}

        {!isRevealed ? (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onAction({ action: 'reveal_confidence_round' })}
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              background: isGuessesShown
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
                fontSize: '0.85rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <span>{isSv ? 'Nästa fråga' : 'Next Question'}</span>
              <ArrowRight size={15} />
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => onAction({ action: 'reveal_confidence_round' })}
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
    </section>
  );
};
