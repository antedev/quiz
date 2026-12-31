import React, { useEffect, useState } from 'react';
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
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [intro.backgroundUrl]);

  const hasBg = Boolean(intro.backgroundUrl && !imgFailed);

  return (
    <div
      style={{
        position: 'relative',
        overflow: 'hidden',
        minHeight: '100dvh',
        background: hasBg
          ? '#070b14'
          : 'linear-gradient(145deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
        color: '#fff',
        padding: '28px 42px',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {hasBg && (
        <>
          <img
            src={intro.backgroundUrl}
            alt=""
            decoding="async"
            onError={() => setImgFailed(true)}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: 'center',
              zIndex: 0,
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 1,
              pointerEvents: 'none',
              background:
                'radial-gradient(circle at 50% 48%, rgba(8, 12, 24, 0.14) 0%, rgba(3, 7, 18, 0.58) 100%)',
            }}
          />
        </>
      )}

      <header
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
        }}
      >
        <div
          style={
            hasBg
              ? {
                  padding: '6px 14px',
                  borderRadius: '999px',
                  background: 'rgba(10, 14, 26, 0.62)',
                  backdropFilter: 'blur(12px)',
                  WebkitBackdropFilter: 'blur(12px)',
                  border: '1px solid rgba(255, 255, 255, 0.2)',
                  color: '#f8fafc',
                  fontSize: '0.92rem',
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                }
              : {
                  fontSize: '0.92rem',
                  fontWeight: 800,
                  color: '#94a3b8',
                  letterSpacing: '0.06em',
                }
          }
        >
          {roomName}
        </div>
        {utilityBar}
      </header>

      <main
        style={{
          position: 'relative',
          zIndex: 2,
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
            maxWidth: hasBg ? 'min(820px, 56vw)' : '940px',
            background: hasBg
              ? 'linear-gradient(160deg, rgba(15, 20, 32, 0.74) 0%, rgba(9, 13, 24, 0.84) 100%)'
              : 'rgba(15, 23, 42, 0.72)',
            backdropFilter: 'blur(22px) saturate(135%)',
            WebkitBackdropFilter: 'blur(22px) saturate(135%)',
            border: hasBg
              ? '1.5px solid rgba(255, 255, 255, 0.24)'
              : '1.5px solid rgba(96, 165, 250, 0.35)',
            borderRadius: '28px',
            padding: hasBg ? 'clamp(28px, 3.5vw, 46px)' : 'clamp(32px, 5vw, 56px)',
            textAlign: 'center',
            boxShadow: hasBg
              ? '0 32px 88px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.22)'
              : '0 28px 70px rgba(0, 0, 0, 0.45)',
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
            style={{
              margin: 0,
              fontSize: hasBg ? 'clamp(2rem, 4.1vw, 3.3rem)' : 'clamp(2.2rem, 4.8vw, 3.8rem)',
              fontWeight: 900,
              lineHeight: 1.12,
              color: '#ffffff',
              textShadow: hasBg ? '0 2px 18px rgba(0, 0, 0, 0.55)' : undefined,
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
                color: hasBg ? '#f1f5f9' : '#cbd5e1',
                textShadow: hasBg ? '0 1px 10px rgba(0, 0, 0, 0.45)' : undefined,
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
                    background: hasBg
                      ? 'rgba(8, 12, 22, 0.48)'
                      : 'rgba(255, 255, 255, 0.08)',
                    border: hasBg
                      ? '1px solid rgba(255, 255, 255, 0.18)'
                      : '1px solid rgba(255, 255, 255, 0.14)',
                    fontSize: 'clamp(1rem, 1.6vw, 1.2rem)',
                    fontWeight: 600,
                    color: '#ffffff',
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

          <div
            style={{
              fontSize: '1rem',
              fontWeight: 700,
              color: hasBg ? '#bfdbfe' : '#93c5fd',
              marginTop: '6px',
              textShadow: hasBg ? '0 1px 8px rgba(0, 0, 0, 0.45)' : undefined,
            }}
          >
            {isSv ? 'Gör er redo på mobilen — snart drar vi igång!' : 'Get ready on your phones — starting shortly!'}
          </div>
        </div>
      </main>
    </div>
  );
};
