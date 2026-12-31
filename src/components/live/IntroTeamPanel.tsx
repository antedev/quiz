import React, { useEffect, useState } from 'react';
import { Monitor, Sparkles } from 'lucide-react';
import type { IntroQuizItem } from '../../../shared/quizPack.ts';

interface IntroTeamPanelProps {
  intro: IntroQuizItem;
  isSv: boolean;
}

export const IntroTeamPanel: React.FC<IntroTeamPanelProps> = ({ intro, isSv }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [intro.backgroundUrl]);

  const hasBg = Boolean(intro.backgroundUrl && !imgFailed);

  return (
    <main
      style={{
        position: 'relative',
        overflow: 'hidden',
        flex: 1,
        padding: '24px 16px',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: hasBg ? '#070b14' : undefined,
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
                'radial-gradient(circle at 50% 48%, rgba(8, 12, 24, 0.16) 0%, rgba(3, 7, 18, 0.62) 100%)',
            }}
          />
        </>
      )}

      <div
        style={{
          position: 'relative',
          zIndex: 2,
          maxWidth: '480px',
          width: '100%',
          background: hasBg
            ? 'linear-gradient(160deg, rgba(15, 20, 32, 0.78) 0%, rgba(9, 13, 24, 0.86) 100%)'
            : '#fff',
          backdropFilter: hasBg ? 'blur(18px) saturate(135%)' : undefined,
          WebkitBackdropFilter: hasBg ? 'blur(18px) saturate(135%)' : undefined,
          border: hasBg
            ? '1.5px solid rgba(255, 255, 255, 0.24)'
            : '1.5px solid var(--border-color)',
          borderRadius: '20px',
          padding: '26px 22px',
          textAlign: 'center',
          boxShadow: hasBg
            ? '0 22px 60px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.2)'
            : 'var(--shadow-md)',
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
            background: hasBg ? 'rgba(251, 191, 36, 0.18)' : '#eff6ff',
            border: hasBg ? '1px solid rgba(251, 191, 36, 0.5)' : 'none',
            color: hasBg ? '#fbbf24' : '#1d4ed8',
            fontWeight: 800,
            fontSize: '0.74rem',
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
          }}
        >
          <Sparkles size={13} />
          {intro.eyebrow || (isSv ? 'NÄSTA MOMENT' : 'UP NEXT')}
        </span>

        <h1
          style={{
            margin: 0,
            fontSize: '1.45rem',
            fontWeight: 800,
            color: hasBg ? '#ffffff' : '#0f172a',
            lineHeight: 1.2,
            textShadow: hasBg ? '0 2px 12px rgba(0, 0, 0, 0.5)' : undefined,
          }}
        >
          {intro.title}
        </h1>

        {intro.body && (
          <p
            style={{
              margin: 0,
              fontSize: '0.9rem',
              color: hasBg ? '#f1f5f9' : '#475569',
              lineHeight: 1.45,
            }}
          >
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
            background: hasBg ? 'rgba(8, 12, 22, 0.5)' : '#f8fafc',
            border: hasBg ? '1px solid rgba(255, 255, 255, 0.2)' : '1px solid #cbd5e1',
            color: hasBg ? '#bfdbfe' : '#1e3a8a',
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
