import React, { useEffect, useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import type { HostActionRequest } from '../../../shared/liveRoom.ts';
import type { IntroQuizItem } from '../../../shared/quizPack.ts';

interface IntroHostPanelProps {
  intro: IntroQuizItem;
  isSv: boolean;
  actionBusy: boolean;
  onAction: (action: HostActionRequest) => Promise<void>;
}

export const IntroHostPanel: React.FC<IntroHostPanelProps> = ({
  intro,
  isSv,
  actionBusy,
  onAction,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [intro.backgroundUrl]);

  const hasBg = Boolean(intro.backgroundUrl && !imgFailed);

  return (
    <section
      style={{
        background: '#fff',
        border: '1.5px solid var(--border-color)',
        borderRadius: '18px',
        padding: '20px',
        boxShadow: 'var(--shadow-sm)',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '4px 10px',
            borderRadius: '999px',
            background: '#eff6ff',
            color: '#1d4ed8',
            fontWeight: 800,
            fontSize: '0.74rem',
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
          }}
        >
          <Sparkles size={13} />
          {intro.eyebrow || (isSv ? 'STARTSIDA' : 'INTRO')}
        </span>
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)' }}>
          {isSv ? 'Visas på storskärmen just nu' : 'Currently showing on big screen'}
        </span>
      </div>

      {hasBg && (
        <div
          style={{
            position: 'relative',
            height: '96px',
            borderRadius: '12px',
            overflow: 'hidden',
            background: '#070b14',
          }}
        >
          <img
            src={intro.backgroundUrl}
            alt=""
            onError={() => setImgFailed(true)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: 'center',
              display: 'block',
            }}
          />
          <span
            style={{
              position: 'absolute',
              bottom: '8px',
              left: '8px',
              padding: '3px 9px',
              borderRadius: '999px',
              background: 'rgba(10, 14, 26, 0.72)',
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              color: '#f8fafc',
              fontSize: '0.7rem',
              fontWeight: 800,
            }}
          >
            🖼️ {isSv ? 'Bakgrundsbild aktiv' : 'Background image active'}
          </span>
        </div>
      )}

      <div>
        <h2 style={{ margin: '0 0 6px', fontSize: '1.35rem', fontWeight: 800, color: '#0f172a' }}>
          {intro.title}
        </h2>
        {intro.body && (
          <p style={{ margin: 0, fontSize: '0.92rem', color: '#334155', lineHeight: 1.5 }}>
            {intro.body}
          </p>
        )}
      </div>

      {intro.bullets && intro.bullets.length > 0 && (
        <ul
          style={{
            margin: 0,
            paddingLeft: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            color: '#1e293b',
            fontSize: '0.88rem',
            fontWeight: 600,
          }}
        >
          {intro.bullets.map((b, idx) => (
            <li key={idx}>{b}</li>
          ))}
        </ul>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '4px' }}>
        <button
          type="button"
          disabled={actionBusy}
          onClick={() => onAction({ action: 'next_round' })}
          style={{
            padding: '12px 22px',
            borderRadius: '12px',
            border: 'none',
            background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
            color: '#fff',
            fontWeight: 800,
            fontSize: '0.96rem',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            cursor: actionBusy ? 'wait' : 'pointer',
            boxShadow: '0 4px 14px rgba(37, 99, 235, 0.3)',
          }}
        >
          <span>{isSv ? 'Starta nästa fråga' : 'Start Next Question'}</span>
          <ArrowRight size={17} />
        </button>
      </div>
    </section>
  );
};
