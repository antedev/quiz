import React from 'react';
import { ArrowRight, BarChart3, Eye, Lock, RotateCcw } from 'lucide-react';
import type { HostActionRequest, LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import { MATCH_POINTS_PER_PAIR } from '../../../shared/partyMechanics.ts';

interface MatchHostPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  actionBusy: boolean;
  onAction: (action: HostActionRequest) => Promise<void>;
}

export const MatchHostPanel: React.FC<MatchHostPanelProps> = ({
  snapshot,
  isSv,
  actionBusy,
  onAction,
}) => {
  const round = snapshot.activeMatchRound;
  if (!round) return null;

  const isRevealed = round.status === 'revealed';
  const distractorCount = Math.max(0, round.workCount - round.pairCount);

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
          🔗 {isSv ? `PARA IHOP · ${MATCH_POINTS_PER_PAIR} P/PAR` : `MATCH UP · ${MATCH_POINTS_PER_PAIR} PTS/PAIR`}
        </span>
        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
          {round.answeredTeamIds.length} / {snapshot.teams.length} {isSv ? 'lag har skickat in' : 'teams submitted'}
        </span>
      </div>

      <div>
        <h2 style={{ margin: '0 0 4px', fontSize: '1.2rem', color: '#0f172a' }}>{round.title}</h2>
        <div style={{ fontSize: '0.86rem', color: '#475569' }}>
          {round.pairCount} {isSv ? 'personer' : 'people'} · {round.workCount} {isSv ? 'verk' : 'works'}
          {distractorCount > 0 ? ` (${distractorCount} ${isSv ? 'villospår' : 'distractors'})` : ''}
        </div>
        {round.solutionPairs && (
          <div style={{ marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {round.solutionPairs.map((p) => (
              <span
                key={p.id}
                style={{
                  padding: '4px 9px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  color: '#334155',
                }}
              >
                {p.name} → {p.workLabel}
              </span>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {round.status === 'answering' && (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onAction({ action: 'lock_match_round' })}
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

        {!isRevealed ? (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onAction({ action: 'reveal_match_round' })}
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              background: 'linear-gradient(135deg, #15803d, #16a34a)',
              color: '#fff',
              fontWeight: 800,
              fontSize: '0.85rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer',
            }}
          >
            <Eye size={15} />
            {isSv ? 'Avslöja på TV & ge poäng' : 'Reveal & Score'}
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
              onClick={() => onAction({ action: 'reveal_match_round' })}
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
