import React from 'react';
import { Monitor, Sparkles } from 'lucide-react';
import type { IntroQuizItem } from '../../../shared/quizPack.ts';

interface IntroTeamPanelProps {
  intro: IntroQuizItem;
  isSv: boolean;
}

export const IntroTeamPanel: React.FC<IntroTeamPanelProps> = ({ intro, isSv }) => {
  return (
    <main
      style={{
        flex: 1,
        padding: '24px 16px',
        maxWidth: '480px',
        width: '100%',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          background: '#fff',
          border: '1.5px solid var(--border-color)',
          borderRadius: '20px',
          padding: '26px 22px',
          textAlign: 'center',
          boxShadow: 'var(--shadow-md)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '4px 11px',
            borderRadius: '999px',
            background: '#eff6ff',
            color: '#1d4ed8',
            fontWeight: 800,
            fontSize: '0.74rem',
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
          }}
        >
          <Sparkles size={13} />
          {intro.eyebrow || (isSv ? 'NÄSTA MOMENT' : 'UP NEXT')}
        </span>

        <h1 className="serif-font" style={{ margin: 0, fontSize: '1.45rem', color: '#0f172a', lineHeight: 1.2 }}>
          {intro.title}
        </h1>

        {intro.body && (
          <p style={{ margin: 0, fontSize: '0.9rem', color: '#475569', lineHeight: 1.45 }}>
            {intro.body}
          </p>
        )}

        <div
          style={{
            marginTop: '6px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 14px',
            borderRadius: '12px',
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            color: '#1e3a8a',
            fontWeight: 800,
            fontSize: '0.84rem',
          }}
        >
          <Monitor size={16} />
          {isSv ? 'Titta på storskärmen!' : 'Look at the big screen!'}
        </div>
      </div>
    </main>
  );
};
