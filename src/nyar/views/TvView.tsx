import React, { useEffect, useMemo, useState } from 'react';
import { Megaphone, Sparkles, Trophy, Users } from 'lucide-react';
import type { NewYearPhase } from '../../../shared/newYearQuiz.ts';
import {
  generateJoinQrDataUrl,
  getNyarUrl,
  useNewYearSession,
} from '../nyarClient.ts';
import { ConfidenceTvBoard } from '../components/ConfidenceTvBoard.tsx';
import { PortraitTvBoard } from '../components/PortraitTvBoard.tsx';
import { MatchTvBoard } from '../components/MatchTvBoard.tsx';

const PHASE_LABELS: Record<NewYearPhase, string> = {
  lobby: 'Lobby — Scanna QR-koden för att gå med',
  active: 'Pågår',
  paused: 'Paus',
  finished: 'Slutresultat',
};

export const TvView: React.FC = () => {
  const { snapshot, connected, error } = useNewYearSession('screen');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [now, setNow] = useState(() => Date.now());
  const joinUrl = useMemo(() => getNyarUrl('team'), []);

  const activeRound = snapshot?.activeConfidenceRound ?? null;
  const activeMatch = snapshot?.activeMatchRound ?? null;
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

  return (
    <div className="nyar-main">
      <div className="nyar-card nyar-card--hero" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
            <span className="nyar-pill nyar-pill--gold">
              <Sparkles size={14} />
              {snapshot ? PHASE_LABELS[snapshot.phase] : 'Ansluter...'}
            </span>
            <span className="nyar-pill">
              <span className={`nyar-dot ${connected ? 'nyar-dot--online' : ''}`} />
              {connected ? 'Live-synk aktiv' : 'Återansluter...'}
            </span>
          </div>
          <h1 className="nyar-title">{snapshot?.title ?? 'Nyårsquiz 2026'}</h1>
          {snapshot?.subtitle && <p className="nyar-subtitle">{snapshot.subtitle}</p>}
        </div>

        <div className="nyar-pill" style={{ fontSize: '0.95rem', padding: '0.5rem 0.9rem' }}>
          <Users size={16} />
          {snapshot?.teams.length ?? 0} lag anslutna
        </div>
      </div>

      {snapshot?.announcement && (
        <div className="nyar-announcement" style={{ fontSize: '1.15rem' }}>
          <Megaphone size={22} style={{ flexShrink: 0, color: 'var(--nyar-gold)' }} />
          <span>{snapshot.announcement.text}</span>
        </div>
      )}

      {error && <div className="nyar-error">{error}</div>}

      {snapshot?.activeConfidenceRound && (
        <ConfidenceTvBoard
          round={snapshot.activeConfidenceRound}
          teams={snapshot.teams}
        />
      )}

      {snapshot?.activePortraitRound && (
        <PortraitTvBoard
          round={snapshot.activePortraitRound}
          teams={snapshot.teams}
        />
      )}

      {snapshot?.activeMatchRound && (
        <MatchTvBoard
          round={snapshot.activeMatchRound}
          teams={snapshot.teams}
        />
      )}

      <div className="nyar-grid-2">
        <div className="nyar-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '0.9rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.2rem' }}>Gå med på mobilen</h2>
          {qrDataUrl ? (
            <div className="nyar-qr-box">
              <img src={qrDataUrl} alt="QR-kod till Nyårsquiz" width={210} height={210} />
            </div>
          ) : (
            <div style={{ width: 210, height: 210, display: 'grid', placeItems: 'center', color: 'var(--nyar-text-muted)' }}>
              Skapar QR-kod...
            </div>
          )}
          <div style={{ fontSize: '0.92rem', color: 'var(--nyar-gold-soft)', fontFamily: 'monospace', wordBreak: 'break-all' }}>
            {joinUrl}
          </div>
          <p className="nyar-subtitle" style={{ fontSize: '0.88rem', margin: 0 }}>
            Öppna länken eller scanna koden med en mobil per lag.
          </p>
        </div>

        <div className="nyar-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: '1.2rem', display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
              <Trophy size={18} style={{ color: 'var(--nyar-gold)' }} />
              Lag & Poäng
            </h2>
          </div>

          {sortedTeams.length === 0 ? (
            <div
              style={{
                flex: 1,
                display: 'grid',
                placeItems: 'center',
                padding: '2rem 1rem',
                borderRadius: '12px',
                border: '1px dashed var(--nyar-border)',
                color: 'var(--nyar-text-muted)',
              }}
            >
              Inga lag ännu — väntar på att första laget ansluter!
            </div>
          ) : (
            <div className="nyar-team-list">
              {sortedTeams.map((team, idx) => (
                <div key={team.id} className="nyar-team-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                    <span style={{ width: '1.4rem', color: 'var(--nyar-text-muted)', fontWeight: 700 }}>
                      #{idx + 1}
                    </span>
                    <span className="nyar-team-swatch" style={{ background: team.color }} />
                    <span style={{ fontWeight: 700, fontSize: '1.05rem' }}>{team.name}</span>
                    <span
                      className={`nyar-dot ${team.connected ? 'nyar-dot--online' : ''}`}
                      title={team.connected ? 'Online' : 'Inte aktiv just nu'}
                    />
                  </div>
                  <span className="nyar-pill nyar-pill--gold" style={{ fontSize: '0.95rem' }}>
                    {team.score} p
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
