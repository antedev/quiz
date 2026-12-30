import React, { useMemo } from 'react';
import type { Lang, Person } from '../../types/person.ts';
import type { LiveRoute } from '../../engine/liveClient.ts';
import { LiveJoinLandingView } from './LiveJoinLandingView.tsx';
import { LiveControlView } from './LiveControlView.tsx';
import { LiveBigScreenView } from './LiveBigScreenView.tsx';
import { LiveHostView } from './LiveHostView.tsx';
import { LiveTeamView } from './LiveTeamView.tsx';

interface LiveAppProps {
  route: LiveRoute;
  allPeople: Person[];
  lang: Lang;
  onToggleLang: () => void;
  onNavigate: (path: string) => void;
  onExitLive: () => void;
}

export const LiveApp: React.FC<LiveAppProps> = ({
  route,
  allPeople,
  lang,
  onToggleLang,
  onNavigate,
  onExitLive,
}) => {
  const peopleById = useMemo(() => new Map(allPeople.map((p) => [p.id, p])), [allPeople]);

  if (route.view === 'join') {
    return (
      <LiveJoinLandingView
        lang={lang}
        onToggleLang={onToggleLang}
        onNavigate={onNavigate}
      />
    );
  }

  if (route.view === 'control') {
    return (
      <LiveControlView
        allPeople={allPeople}
        lang={lang}
        presetQuizId={route.presetQuizId}
        presetPackId={route.presetPackId}
        onToggleLang={onToggleLang}
        onNavigate={onNavigate}
        onExitLive={onExitLive}
      />
    );
  }

  if (route.view === 'invalid') {
    const isSv = lang === 'sv';
    return (
      <div
        style={{
          minHeight: '100dvh',
          background: 'linear-gradient(155deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '420px',
            background: '#fff',
            borderRadius: '22px',
            padding: '26px 24px',
            textAlign: 'center',
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.4)',
          }}
        >
          <h1 className="serif-font" style={{ margin: '0 0 8px', fontSize: '1.45rem', color: '#0f172a' }}>
            {isSv ? 'Ogiltig rumskod' : 'Invalid room code'}
          </h1>
          <p style={{ margin: '0 0 18px', fontSize: '0.9rem', color: '#475569', lineHeight: 1.45 }}>
            {isSv
              ? `Koden "${route.rawCode}" är inte en giltig rumskod. Rumskoder består av 4–6 tecken (utan 0, 1, I eller O).`
              : `"${route.rawCode}" is not a valid room code. Room codes are 4–6 characters (excluding 0, 1, I, and O).`}
          </p>
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => onNavigate('/live')}
              style={{
                padding: '10px 18px',
                borderRadius: '10px',
                border: 'none',
                background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                color: '#fff',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {isSv ? 'Gå till /live' : 'Go to /live'}
            </button>
            <button
              type="button"
              onClick={onExitLive}
              style={{
                padding: '10px 16px',
                borderRadius: '10px',
                border: '1px solid var(--border-color)',
                background: '#fff',
                color: 'var(--text-primary)',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {isSv ? 'Till Livslinjen' : 'Back to Livslinjen'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (route.view === 'screen') {
    return (
      <LiveBigScreenView
        key={route.code}
        code={route.code}
        peopleById={peopleById}
        lang={lang}
        onToggleLang={onToggleLang}
      />
    );
  }

  if (route.view === 'host') {
    return (
      <LiveHostView
        key={route.code}
        code={route.code}
        tokenFromUrl={route.tokenFromUrl}
        peopleById={peopleById}
        lang={lang}
        onToggleLang={onToggleLang}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <LiveTeamView
      key={route.code}
      code={route.code}
      allPeople={allPeople}
      peopleById={peopleById}
      lang={lang}
      onToggleLang={onToggleLang}
      onNavigate={onNavigate}
    />
  );
};
