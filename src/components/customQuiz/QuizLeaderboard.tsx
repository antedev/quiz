import React, { useEffect, useState } from 'react';
import { Trophy, RefreshCw } from 'lucide-react';
import { fetchLeaderboard, loadMyEntryIds, type LeaderboardEntry } from '../../engine/customQuiz.ts';

interface QuizLeaderboardProps {
  quizId: string;
  lang: 'sv' | 'en';
  /** Ändra värdet för att tvinga fram en omladdning (t.ex. efter att ett resultat skickats in). */
  refreshKey?: number;
  /** Post som ska markeras extra tydligt (t.ex. det just inskickade resultatet). */
  highlightEntryId?: string | null;
  maxHeight?: string;
}

const MEDALS = ['🥇', '🥈', '🥉'];

export const QuizLeaderboard: React.FC<QuizLeaderboardProps> = ({ quizId, lang, refreshKey = 0, highlightEntryId, maxHeight = '280px' }) => {
  const isSv = lang === 'sv';
  const [entries, setEntries] = useState<LeaderboardEntry[] | null>(null);
  const [totalEntries, setTotalEntries] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [manualRefresh, setManualRefresh] = useState(0);
  const myEntryIds = React.useMemo(() => loadMyEntryIds(), [refreshKey, manualRefresh, entries]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchLeaderboard(quizId)
      .then((res) => {
        if (cancelled) return;
        setEntries(res.entries);
        setTotalEntries(res.totalEntries);
      })
      .catch(() => {
        if (!cancelled) setError(isSv ? 'Kunde inte hämta topplistan.' : 'Could not load the leaderboard.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [quizId, refreshKey, manualRefresh, isSv]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.78rem',
            fontWeight: 800,
            color: 'var(--text-muted)',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          <Trophy size={14} style={{ color: '#d97706' }} />
          {isSv ? 'Topplista för detta quiz' : 'Leaderboard for this quiz'}
          {totalEntries > 0 && <span style={{ fontWeight: 600, textTransform: 'none' }}>({totalEntries})</span>}
        </div>
        <button
          type="button"
          onClick={() => setManualRefresh((n) => n + 1)}
          title={isSv ? 'Uppdatera' : 'Refresh'}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '2px', display: 'flex' }}
        >
          <RefreshCw size={14} style={{ animation: loading ? 'spin 1s linear infinite' : undefined }} />
        </button>
      </div>

      {error ? (
        <div style={{ fontSize: '0.82rem', color: '#b91c1c', padding: '8px 10px', background: '#fef2f2', borderRadius: '10px' }}>{error}</div>
      ) : entries === null ? (
        <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', padding: '8px 2px' }}>{isSv ? 'Laddar…' : 'Loading…'}</div>
      ) : entries.length === 0 ? (
        <div
          style={{
            fontSize: '0.82rem',
            color: 'var(--text-secondary)',
            padding: '12px',
            background: '#f8fafc',
            border: '1px dashed var(--border-color)',
            borderRadius: '10px',
            textAlign: 'center',
          }}
        >
          {isSv ? 'Inga resultat ännu – bli först på topplistan!' : 'No scores yet – be the first on the leaderboard!'}
        </div>
      ) : (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '4px', maxHeight, overflowY: 'auto' }}>
          {entries.map((e, idx) => {
            const isHighlighted = e.id === highlightEntryId;
            const isMine = myEntryIds.has(e.id);
            return (
              <li
                key={e.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '6px 10px',
                  borderRadius: '10px',
                  background: isHighlighted ? '#fef9c3' : isMine ? '#eff6ff' : idx < 3 ? '#fffbeb' : '#f8fafc',
                  border: `1px solid ${isHighlighted ? '#facc15' : isMine ? '#bfdbfe' : 'transparent'}`,
                  fontSize: '0.86rem',
                }}
              >
                <span style={{ width: '26px', textAlign: 'center', fontWeight: 900, color: 'var(--text-secondary)' }}>
                  {MEDALS[idx] ?? `${idx + 1}.`}
                </span>
                <span style={{ flex: 1, minWidth: 0, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {e.playerName}
                  {isMine && (
                    <span style={{ marginLeft: '6px', fontSize: '0.7rem', fontWeight: 800, color: '#1d4ed8' }}>{isSv ? '(du)' : '(you)'}</span>
                  )}
                </span>
                <span
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: 'var(--text-muted)',
                    background: '#f1f5f9',
                    padding: '2px 7px',
                    borderRadius: '999px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  ✓ {e.solvedCount}
                </span>
                <span style={{ fontWeight: 900, color: 'var(--accent-blue)', minWidth: '62px', textAlign: 'right' }}>{e.totalScore} p</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};
