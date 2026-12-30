import React from 'react';
import { Sparkles } from 'lucide-react';
import type { IntroQuizItem } from '../../../shared/quizPack.ts';

interface IntroBigScreenPanelProps {
  intro: IntroQuizItem;
  roomName: string;
  isSv: boolean;
  utilityBar: React.ReactNode;
}

export const IntroBigScreenPanel: React.FC<IntroBigScreenPanelProps> = ({
  intro,
  roomName,
  isSv,
  utilityBar,
}) => {
  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
        color: '#fff',
        padding: '28px 42px',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
        <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#94a3b8', letterSpacing: '0.06em' }}>
          {roomName}
        </div>
        {utilityBar}
      </header>

      <main
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px 0',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '940px',
            background: 'rgba(15, 23, 42, 0.72)',
            border: '1.5px solid rgba(96, 165, 250, 0.35)',
            borderRadius: '28px',
            padding: 'clamp(32px, 5vw, 56px)',
            textAlign: 'center',
            boxShadow: '0 28px 70px rgba(0, 0, 0, 0.45)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '22px',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '7px 16px',
              borderRadius: '999px',
              background: 'rgba(251, 191, 36, 0.16)',
              border: '1px solid rgba(251, 191, 36, 0.5)',
              color: '#fbbf24',
              fontSize: '0.92rem',
              fontWeight: 900,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
            }}
          >
            <Sparkles size={16} />
            {intro.eyebrow || (isSv ? 'NÄSTA MOMENT' : 'UP NEXT')}
          </span>

          <h1
            className="serif-font"
            style={{
              margin: 0,
              fontSize: 'clamp(2.2rem, 4.8vw, 3.8rem)',
              fontWeight: 900,
              lineHeight: 1.12,
              color: '#ffffff',
            }}
          >
            {intro.title}
          </h1>

          {intro.body && (
            <p
              style={{
                margin: 0,
                maxWidth: '760px',
                fontSize: 'clamp(1.15rem, 2.1vw, 1.55rem)',
                lineHeight: 1.5,
                color: '#cbd5e1',
              }}
            >
              {intro.body}
            </p>
          )}

          {intro.bullets && intro.bullets.length > 0 && (
            <div
              style={{
                width: '100%',
                maxWidth: '700px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                textAlign: 'left',
                marginTop: '6px',
              }}
            >
              {intro.bullets.map((bullet, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '14px',
                    padding: '12px 18px',
                    borderRadius: '14px',
                    background: 'rgba(255, 255, 255, 0.08)',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    fontSize: 'clamp(1rem, 1.6vw, 1.2rem)',
                    fontWeight: 600,
                    color: '#f8fafc',
                  }}
                >
                  <span
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '999px',
                      background: 'linear-gradient(135deg, #2563eb, #3b82f6)',
                      color: '#fff',
                      fontWeight: 900,
                      fontSize: '0.88rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {idx + 1}
                  </span>
                  <span>{bullet}</span>
                </div>
              ))}
            </div>
          )}

          <div style={{ fontSize: '1rem', fontWeight: 700, color: '#93c5fd', marginTop: '6px' }}>
            {isSv ? 'Gör er redo på mobilen — snart drar vi igång!' : 'Get ready on your phones — starting shortly!'}
          </div>
        </div>
      </main>
    </div>
  );
};
