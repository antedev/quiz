import React from 'react';

interface TestQuestionBannerProps {
  variant: 'tv' | 'mobile' | 'host';
  isSv: boolean;
  style?: React.CSSProperties;
}

/**
 * Tydlig gul/bärnstensfärgad banderoll som visar att pågående fråga är en
 * övnings-/testfråga och inte ger några riktiga poäng i totalställningen.
 */
export const TestQuestionBanner: React.FC<TestQuestionBannerProps> = ({ variant, isSv, style }) => {
  if (variant === 'tv') {
    return (
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.6rem',
          padding: '0.45rem 1.05rem',
          borderRadius: '999px',
          background: 'rgba(245, 158, 11, 0.2)',
          border: '2px solid rgba(251, 191, 36, 0.85)',
          color: '#fef3c7',
          fontWeight: 900,
          fontSize: '0.92rem',
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          boxShadow: '0 0 24px rgba(245, 158, 11, 0.22)',
          alignSelf: 'center',
          ...style,
        }}
      >
        <span aria-hidden="true">🧪</span>
        <span>
          {isSv
            ? 'TESTFRÅGA — RÄKNAS INTE (0 P)'
            : 'TEST QUESTION — PRACTICE ONLY (0 PTS)'}
        </span>
      </div>
    );
  }

  if (variant === 'host') {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.55rem',
          padding: '0.55rem 0.85rem',
          borderRadius: '10px',
          background: 'rgba(245, 158, 11, 0.16)',
          border: '1px solid rgba(251, 191, 36, 0.65)',
          color: '#fde68a',
          fontSize: '0.84rem',
          fontWeight: 700,
          lineHeight: 1.35,
          ...style,
        }}
      >
        <span aria-hidden="true" style={{ fontSize: '1.05rem', flexShrink: 0 }}>
          🧪
        </span>
        <span>
          {isSv
            ? 'Testfråga aktiv — spelas som vanligt men ger 0 riktiga poäng och sparas inte i ställningen.'
            : 'Test question active — plays normally but awards 0 real points and is excluded from standings.'}
        </span>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.45rem',
        padding: '0.42rem 0.75rem',
        borderRadius: '10px',
        background: 'rgba(245, 158, 11, 0.18)',
        border: '1.5px solid rgba(251, 191, 36, 0.75)',
        color: '#fef3c7',
        fontSize: '0.78rem',
        fontWeight: 800,
        letterSpacing: '0.02em',
        textAlign: 'center',
        ...style,
      }}
    >
      <span aria-hidden="true">🧪</span>
      <span>
        {isSv
          ? 'TESTFRÅGA · Övning (0 riktiga poäng)'
          : 'TEST QUESTION · Practice (0 real points)'}
      </span>
    </div>
  );
};
