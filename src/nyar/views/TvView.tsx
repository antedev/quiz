import React, { useEffect, useMemo, useState } from 'react';
import { Megaphone, Trophy } from 'lucide-react';
import {
  generateJoinQrDataUrl,
  getNyarUrl,
  useNewYearSession,
} from '../nyarClient.ts';
import { ConfidenceTvBoard } from '../components/ConfidenceTvBoard.tsx';
import { PortraitTvBoard } from '../components/PortraitTvBoard.tsx';
import { MatchTvBoard } from '../components/MatchTvBoard.tsx';

interface TvViewProps {
  code: string;
}

export const TvView: React.FC<TvViewProps> = ({ code }) => {
  const { snapshot, connected, error } = useNewYearSession(code, 'screen');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [now, setNow] = useState(() => Date.now());
  const joinUrl = useMemo(() => getNyarUrl('team', code), [code]);
  const hubDisplayUrl = useMemo(() => {
    try {
      const u = new URL(getNyarUrl('hub'));
      return `${u.host}${u.pathname}`;
    } catch {
      return '/nyar';
    }
  }, []);
  const spacedCode = code.toUpperCase().split('').join(' ');

  const activeRound = snapshot?.activeConfidenceRound ?? null;
  const activePortrait = snapshot?.activePortraitRound ?? null;
  const activeMatch = snapshot?.activeMatchRound ?? null;
  const hasActiveActivity = Boolean(activeRound || activePortrait || activeMatch);

  const pendingRevealAt =
    activeRound?.status === 'revealed'
      ? activeRound.revealAnswerAt
      : activeMatch?.status === 'revealed'
        ? activeMatch.revealAnswerAt
        : null;
  const pendingRevealNonce = activeRound?.revealNonce ?? activeMatch?.revealNonce ?? 0;

  useEffect(() => {
    if (!pendingRevealAt) return;
    const remaining = pendingRevealAt - Date.now();
    if (remaining <= 0) {
      setNow(Date.now());
      return;
    }
    setNow(Date.now());
    const id = window.setTimeout(() => setNow(Date.now()), remaining + 50);
    return () => window.clearTimeout(id);
  }, [pendingRevealAt, pendingRevealNonce]);

  useEffect(() => {
    let active = true;
    generateJoinQrDataUrl(joinUrl)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [joinUrl]);

  const sortedTeams = useMemo(() => {
    if (!snapshot) return [];
    const hidePendingPoints = Boolean(pendingRevealAt && now < pendingRevealAt);

    const pendingByTeam = new Map<string, number>();
    if (hidePendingPoints && activeRound?.status === 'revealed' && activeRound.results) {
      for (const r of activeRound.results) {
        pendingByTeam.set(r.teamId, r.points);
      }
    } else if (hidePendingPoints && activeMatch?.status === 'revealed' && activeMatch.results) {
      for (const r of activeMatch.results) {
        pendingByTeam.set(r.teamId, r.points);
      }
    }

    return snapshot.teams
      .map((t) => ({
        ...t,
        score: Math.max(0, t.score - (pendingByTeam.get(t.id) ?? 0)),
      }))
      .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
  }, [snapshot, activeRound, activeMatch, pendingRevealAt, now]);

  const topScore = Math.max(1, sortedTeams[0]?.score ?? 1);
  const leaderScore = sortedTeams[0]?.score ?? 0;

  // ---------------------------------------------------------------------------
  // 1. AKTIV FRÅGA — tar hela TV-skärmen utan distraktioner
  // ---------------------------------------------------------------------------
  if (hasActiveActivity && snapshot) {
    return (
      <div className="nyar-tv-shell">
        {!connected && (
          <div className="nyar-tv-reconnect">Återansluter till servern...</div>
        )}

        {snapshot.announcement && (
          <div className="nyar-announcement" style={{ fontSize: '1.05rem', padding: '0.65rem 1rem' }}>
            <Megaphone size={20} style={{ flexShrink: 0, color: 'var(--nyar-gold)' }} />
            <span>{snapshot.announcement.text}</span>
          </div>
        )}

        {error && <div className="nyar-error">{error}</div>}

        {activeRound && (
          <ConfidenceTvBoard round={activeRound} teams={snapshot.teams} />
        )}
        {activePortrait && (
          <PortraitTvBoard round={activePortrait} teams={snapshot.teams} />
        )}
        {activeMatch && (
          <MatchTvBoard round={activeMatch} teams={snapshot.teams} />
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 2. LOBBY — QR + anslutna lag över full bredd (inspirerat av LiveBigScreenView)
  // ---------------------------------------------------------------------------
  if (!snapshot || snapshot.phase === 'lobby') {
    return (
      <div className="nyar-tv-shell">
        {!connected && (
          <div className="nyar-tv-reconnect">Återansluter till servern...</div>
        )}

        <header className="nyar-tv-header">
          <div>
            <div className="nyar-tv-eyebrow">NYÅRSQUIZ · ANSLUT LAG</div>
            <h1 className="nyar-title" style={{ fontSize: 'clamp(1.8rem, 3.2vw, 2.75rem)' }}>
              {snapshot?.title ?? 'Nyårsquiz 2026'}
            </h1>
            {snapshot?.subtitle && (
              <p className="nyar-subtitle" style={{ fontSize: '1.05rem', marginTop: '0.2rem' }}>
                {snapshot.subtitle}
              </p>
            )}
          </div>
        </header>

        {snapshot?.announcement && (
          <div className="nyar-announcement" style={{ fontSize: '1.1rem' }}>
            <Megaphone size={20} style={{ flexShrink: 0, color: 'var(--nyar-gold)' }} />
            <span>{snapshot.announcement.text}</span>
          </div>
        )}

        {error && <div className="nyar-error">{error}</div>}

        <div className="nyar-tv-lobby-grid">
          <div className="nyar-tv-qr-card">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="QR-kod till Nyårsquiz" className="nyar-tv-qr-img" />
            ) : (
              <div className="nyar-tv-qr-placeholder">Skapar QR-kod...</div>
            )}
            <div style={{ textAlign: 'center', width: '100%' }}>
              <div className="nyar-tv-qr-label">SCANNA QR ELLER GÅ TILL</div>
              <div className="nyar-tv-qr-url">{hubDisplayUrl}</div>
            </div>
            <div
              style={{
                width: '100%',
                background: '#0f172a',
                color: '#fff',
                borderRadius: '14px',
                padding: '0.75rem 1rem',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#94a3b8', letterSpacing: '0.1em' }}>
                RUMSKOD
              </div>
              <div
                style={{
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: '2.4rem',
                  fontWeight: 900,
                  letterSpacing: '0.18em',
                  color: '#fbbf24',
                  lineHeight: 1.15,
                  marginTop: '0.15rem',
                }}
              >
                {spacedCode}
              </div>
            </div>
          </div>

          <div className="nyar-card nyar-tv-lobby-teams">
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '1rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.35rem', color: '#ffffff' }}>
                Anslutna lag
              </h2>
              <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--nyar-gold-soft)' }}>
                {sortedTeams.length} {sortedTeams.length === 1 ? 'lag' : 'lag'}
              </span>
            </div>

            {sortedTeams.length === 0 ? (
              <div className="nyar-tv-empty">
                Väntar på att första laget ansluter med mobilen...
              </div>
            ) : (
              <div className="nyar-tv-lobby-team-grid">
                {sortedTeams.map((team) => (
                  <div
                    key={team.id}
                    className="nyar-tv-lobby-team-card"
                    style={{ borderColor: `${team.color}66` }}
                  >
                    <span
                      className="nyar-team-swatch"
                      style={{
                        width: 16,
                        height: 16,
                        background: team.color,
                        boxShadow: `0 0 12px ${team.color}99`,
                      }}
                    />
                    <span style={{ fontWeight: 800, fontSize: '1.2rem', color: '#ffffff' }}>
                      {team.name}
                    </span>
                    {team.score > 0 && (
                      <span style={{ marginLeft: 'auto', fontWeight: 800, color: 'var(--nyar-gold-soft)' }}>
                        {team.score} p
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 3. STÄLLNING MELLAN FRÅGOR / PAUS / SLUTRESULTAT (musikquiz-stil)
  // ---------------------------------------------------------------------------
  const isFinished = snapshot.phase === 'finished';
  const isPaused = snapshot.phase === 'paused';
  const eyebrow = isFinished
    ? 'SLUTRESULTAT · NYÅRSQUIZ 2026'
    : isPaused
      ? 'PAUS · AKTUELL STÄLLNING'
      : 'AKTUELL STÄLLNING';

  return (
    <div className="nyar-tv-shell">
      {!connected && (
        <div className="nyar-tv-reconnect">Återansluter till servern...</div>
      )}

      <header className="nyar-tv-header">
        <div>
          <div className="nyar-tv-eyebrow">{eyebrow}</div>
          <h1 className="nyar-title" style={{ fontSize: 'clamp(1.9rem, 3.4vw, 2.9rem)', display: 'inline-flex', alignItems: 'center', gap: '0.6rem' }}>
            {isFinished && <Trophy size={34} style={{ color: 'var(--nyar-gold)', flexShrink: 0 }} />}
            {isFinished ? (sortedTeams[0] ? `${sortedTeams[0].name} vinner!` : 'Slutresultat') : snapshot.title}
          </h1>
        </div>
      </header>

      {snapshot.announcement && (
        <div className="nyar-announcement" style={{ fontSize: '1.15rem' }}>
          <Megaphone size={22} style={{ flexShrink: 0, color: 'var(--nyar-gold)' }} />
          <span>{snapshot.announcement.text}</span>
        </div>
      )}

      {error && <div className="nyar-error">{error}</div>}

      <div className="nyar-tv-standings">
        {sortedTeams.length === 0 ? (
          <div className="nyar-tv-empty">Inga lag anslutna ännu.</div>
        ) : (
          sortedTeams.map((team, idx) => {
            const rank = idx + 1;
            const pct = team.score > 0 ? Math.max(10, Math.round((team.score / topScore) * 100)) : 4;
            const gap = leaderScore - team.score;
            const isLeader = rank === 1 && team.score > 0;

            return (
              <div
                key={team.id}
                className={`nyar-tv-standing-row ${isLeader ? 'nyar-tv-standing-row--leader' : ''}`}
              >
                <div
                  className="nyar-tv-standing-fill"
                  style={{
                    width: `${pct}%`,
                    background: `${team.color}38`,
                  }}
                />
                <div className="nyar-tv-standing-content">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', minWidth: 0 }}>
                    <span
                      className="nyar-tv-standing-rank"
                      style={{ color: rank === 1 ? '#fbbf24' : rank === 2 ? '#e2e8f0' : rank === 3 ? '#fdba74' : '#94a3b8' }}
                    >
                      #{rank}
                    </span>
                    <span
                      className="nyar-team-swatch"
                      style={{
                        width: 16,
                        height: 16,
                        background: team.color,
                        boxShadow: `0 0 12px ${team.color}aa`,
                      }}
                    />
                    <span className="nyar-tv-standing-name">{team.name}</span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '1.1rem', flexShrink: 0 }}>
                    {rank > 1 && gap > 0 && (
                      <span className="nyar-tv-standing-gap">−{gap} p</span>
                    )}
                    <span className="nyar-tv-standing-score">{team.score} p</span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <footer className="nyar-tv-footer">
        <span>
          Gå med på mobilen: <strong>{hubDisplayUrl}</strong> · Kod: <strong>{code.toUpperCase()}</strong>
        </span>
      </footer>
    </div>
  );
};
