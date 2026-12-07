import React, { useState } from 'react';
import { Globe, Play, Users } from 'lucide-react';
import type { Lang } from '../../types/person.ts';
import { isValidRoomCode, normalizeRoomCode } from '../../../shared/liveRoom.ts';
import { fetchLiveRoomInfo, loadRecentLiveRooms } from '../../engine/liveClient.ts';

interface LiveJoinLandingViewProps {
  lang: Lang;
  onToggleLang: () => void;
  onNavigate: (path: string) => void;
}

export const LiveJoinLandingView: React.FC<LiveJoinLandingViewProps> = ({
  lang,
  onToggleLang,
  onNavigate,
}) => {
  const isSv = lang === 'sv';
  const [codeInput, setCodeInput] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recentTeamRooms = loadRecentLiveRooms().filter((r) => r.role === 'team').slice(0, 3);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeRoomCode(codeInput);
    if (!isValidRoomCode(norm)) {
      setError(
        isSv
          ? 'Skriv in den 4-teckens rumskoden från storskärmen (t.ex. K7M4).'
          : 'Enter the 4-character room code from the big screen (e.g. K7M4).'
      );
      return;
    }
    setJoining(true);
    setError(null);
    try {
      await fetchLiveRoomInfo(norm);
      onNavigate(`/live/${norm}`);
    } catch {
      setError(
        isSv
          ? `Hittade inget rum med kod "${norm}". Dubbelkolla storskärmen.`
          : `No room found with code "${norm}". Check the big screen.`
      );
    } finally {
      setJoining(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'linear-gradient(155deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
        display: 'flex',
        flexDirection: 'column',
        padding: '16px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          onClick={onToggleLang}
          style={{
            padding: '6px 10px',
            borderRadius: '8px',
            border: '1px solid rgba(255,255,255,0.2)',
            background: 'rgba(255,255,255,0.08)',
            color: '#fff',
            fontWeight: 700,
            fontSize: '0.78rem',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          <Globe size={13} />
          {lang.toUpperCase()}
        </button>
      </div>

      <main
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '16px',
          paddingBottom: '28px',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '420px',
            background: '#fff',
            borderRadius: '24px',
            padding: '28px 24px',
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.4)',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '14px',
              background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '12px',
              boxShadow: '0 6px 18px rgba(37, 99, 235, 0.3)',
            }}
          >
            <Users size={26} />
          </div>

          <h1 className="serif-font" style={{ margin: 0, fontSize: '1.55rem', fontWeight: 900, color: '#0f172a' }}>
            {isSv ? 'Gå med i quizet' : 'Join the Quiz'}
          </h1>
          <p style={{ margin: '6px 0 20px', fontSize: '0.92rem', color: '#475569', fontWeight: 600 }}>
            {isSv
              ? 'Skriv in rumskoden som visas på storskärmen'
              : 'Enter the room code shown on the big screen'}
          </p>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <input
              type="text"
              value={codeInput}
              onChange={(e) => {
                setCodeInput(normalizeRoomCode(e.target.value));
                setError(null);
              }}
              placeholder="K7M4"
              maxLength={6}
              autoFocus
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              aria-label={isSv ? 'Rumskod' : 'Room code'}
              style={{
                width: '100%',
                padding: '16px',
                borderRadius: '14px',
                border: '2.5px solid #c5a059',
                background: '#fcfaf5',
                fontSize: '2.2rem',
                fontWeight: 900,
                letterSpacing: '0.3em',
                textAlign: 'center',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                color: '#0f172a',
                outline: 'none',
              }}
            />

            {error && (
              <div
                style={{
                  padding: '9px 12px',
                  borderRadius: '10px',
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#991b1b',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={joining || codeInput.length < 4}
              style={{
                width: '100%',
                minHeight: '52px',
                padding: '12px 18px',
                borderRadius: '14px',
                border: 'none',
                background:
                  joining || codeInput.length < 4
                    ? '#94a3b8'
                    : 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                color: '#fff',
                fontWeight: 900,
                fontSize: '1.05rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: codeInput.length >= 4 ? '0 6px 18px rgba(37, 99, 235, 0.3)' : 'none',
              }}
            >
              <Play size={18} />
              <span>{joining ? (isSv ? 'Ansluter...' : 'Joining...') : isSv ? 'Gå med' : 'Join'}</span>
            </button>
          </form>
        </div>

        {recentTeamRooms.length > 0 && (
          <div style={{ width: '100%', maxWidth: '420px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'center' }}>
              {isSv ? 'Återanslut till ditt lag' : 'Rejoin your team'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {recentTeamRooms.map((r) => (
                <button
                  key={r.code}
                  type="button"
                  onClick={() => onNavigate(`/live/${r.code}`)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '12px',
                    border: '1px solid rgba(255,255,255,0.16)',
                    background: 'rgba(255,255,255,0.1)',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
                  <span style={{ fontFamily: 'monospace', fontWeight: 900, color: '#fbbf24', letterSpacing: '0.12em' }}>
                    {r.code}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
