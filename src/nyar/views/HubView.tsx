import React, { useState } from 'react';
import { Monitor, Play, Plus, Shield, Smartphone, Sparkles, Trash2 } from 'lucide-react';
import { normalizeNewYearGameCode } from '../../../shared/newYearQuiz.ts';
import {
  createNyarGame,
  fetchNyarGameInfo,
  loadRecentGames,
  rememberRecentGame,
  removeRecentGame,
  saveAdminAuth,
  type RecentNyarGame,
} from '../nyarClient.ts';

interface HubViewProps {
  onNavigate: (path: string) => void;
}

export const HubView: React.FC<HubViewProps> = ({ onNavigate }) => {
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const [newTitle, setNewTitle] = useState('Nyårsquiz 2026');
  const [newPin, setNewPin] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [recentGames, setRecentGames] = useState<RecentNyarGame[]>(() => loadRecentGames());

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeNewYearGameCode(joinCode);
    if (!code) {
      setJoinError('Ange en 4-teckens rumskod (t.ex. K7MX).');
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      const info = await fetchNyarGameInfo(code);
      rememberRecentGame({ code: info.code, title: info.title, role: 'team' });
      onNavigate(`/nyar/${info.code}`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Kunde inte hitta spelet');
    } finally {
      setJoining(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const res = await createNyarGame({
        title: newTitle.trim() || 'Nyårsquiz 2026',
        adminPin: newPin.trim() || undefined,
      });
      saveAdminAuth(res.code, { pin: res.adminPin, hostToken: res.hostToken });
      rememberRecentGame({ code: res.code, title: res.snapshot.title, role: 'admin' });
      onNavigate(`/nyar/${res.code}/admin`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Kunde inte skapa nytt spel');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="nyar-main" style={{ maxWidth: '880px' }}>
      <div className="nyar-card nyar-card--hero" style={{ textAlign: 'center', padding: '1.75rem 1.5rem' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', color: 'var(--nyar-gold)', fontSize: '0.84rem', fontWeight: 800, letterSpacing: '0.08em' }}>
          <Sparkles size={15} />
          NYÅRSQUIZ 2026
        </div>
        <h1 className="nyar-title" style={{ marginTop: '0.35rem' }}>
          Gå med eller starta ett nytt spel
        </h1>
        <p className="nyar-subtitle">
          Varje spelomgång får en egen 4-teckens rumskod — ni kan köra flera olika spel samtidigt.
        </p>
      </div>

      <div className="nyar-grid-2">
        {/* Gå med som lag */}
        <form onSubmit={handleJoin} className="nyar-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <Smartphone size={18} style={{ color: 'var(--nyar-gold)' }} />
              Gå med i ett spel
            </h2>
            <p className="nyar-subtitle" style={{ fontSize: '0.86rem' }}>
              Skriv in rumskoden som visas på TV:n (eller scanna QR-koden).
            </p>
          </div>

          <input
            className="nyar-input"
            type="text"
            maxLength={6}
            placeholder="T.ex. K7MX"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            style={{
              textAlign: 'center',
              fontSize: '1.5rem',
              fontWeight: 900,
              letterSpacing: '0.22em',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            }}
          />

          {joinError && <div className="nyar-error">{joinError}</div>}

          <button
            className="nyar-btn nyar-btn--primary"
            type="submit"
            disabled={joining || joinCode.trim().length < 4}
            style={{ marginTop: 'auto' }}
          >
            <Play size={16} />
            {joining ? 'Letar upp spel...' : 'Gå med i spelet'}
          </button>
        </form>

        {/* Starta nytt spel */}
        <form onSubmit={handleCreate} className="nyar-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <Shield size={18} style={{ color: 'var(--nyar-gold)' }} />
              Starta ett nytt spel (Quizmaster)
            </h2>
            <p className="nyar-subtitle" style={{ fontSize: '0.86rem' }}>
              Skapar en egen isolerad spelomgång med rumskod, TV-skärm och admin-PIN.
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            <input
              className="nyar-input"
              type="text"
              maxLength={60}
              placeholder="Speltitel (t.ex. Nyårsquiz hos Ante)"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
            <input
              className="nyar-input"
              type="text"
              maxLength={16}
              placeholder="Valfri egen admin-PIN (lämna tomt för slumpad)"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
            />
          </div>

          {createError && <div className="nyar-error">{createError}</div>}

          <button className="nyar-btn nyar-btn--primary" type="submit" disabled={creating} style={{ marginTop: 'auto' }}>
            <Plus size={16} />
            {creating ? 'Skapar spel...' : 'Skapa nytt spel'}
          </button>
        </form>
      </div>

      {recentGames.length > 0 && (
        <div className="nyar-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Dina senaste spel</h2>
          <div className="nyar-team-list">
            {recentGames.map((g) => (
              <div key={g.code} className="nyar-team-row" style={{ flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                  <span
                    className="nyar-pill nyar-pill--gold"
                    style={{
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      fontWeight: 900,
                      letterSpacing: '0.12em',
                    }}
                  >
                    {g.code}
                  </span>
                  <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {g.title}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="nyar-btn"
                    style={{ padding: '0.35rem 0.65rem', fontSize: '0.82rem' }}
                    onClick={() => onNavigate(`/nyar/${g.code}`)}
                  >
                    <Smartphone size={14} />
                    Lag
                  </button>
                  <button
                    type="button"
                    className="nyar-btn"
                    style={{ padding: '0.35rem 0.65rem', fontSize: '0.82rem' }}
                    onClick={() => onNavigate(`/nyar/${g.code}/tv`)}
                  >
                    <Monitor size={14} />
                    TV
                  </button>
                  <button
                    type="button"
                    className="nyar-btn nyar-btn--primary"
                    style={{ padding: '0.35rem 0.65rem', fontSize: '0.82rem' }}
                    onClick={() => onNavigate(`/nyar/${g.code}/admin`)}
                  >
                    <Shield size={14} />
                    Admin
                  </button>
                  <button
                    type="button"
                    className="nyar-btn nyar-btn--ghost"
                    style={{ padding: '0.35rem 0.5rem' }}
                    title="Ta bort från listan"
                    onClick={() => {
                      removeRecentGame(g.code);
                      setRecentGames(loadRecentGames());
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
