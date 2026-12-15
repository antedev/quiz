import React from 'react';
import { RotateCcw, Trophy } from 'lucide-react';
import { loc, type Lang, type Person } from '../../types/person.ts';
import { getBasePoints } from '../../../shared/scoring.ts';
import type { SubmitScoreResponse } from '../../engine/customQuiz.ts';
import type { MatchRoundResult } from '../../engine/gameSessionReducer.ts';
import { ModalShell } from '../common/ModalShell.tsx';
import { SubmitScorePanel } from '../customQuiz/SubmitScorePanel.tsx';
import { useIsMobile } from '../../hooks/useMediaQuery.ts';

interface MatchSummaryModalProps {
  isOpen: boolean;
  lang: Lang;
  matchResults: MatchRoundResult[];
  matchRounds: Person[];
  activeCustomQuiz: { id: string; name: string } | null;
  customQuizSubmission: SubmitScoreResponse | null;
  onClose: () => void;
  onSubmitted: (res: SubmitScoreResponse) => void;
  onCancelMatch: () => void;
  onReplayCustomQuiz: () => void;
  onOpenNewMatchSetup: () => void;
}

export const MatchSummaryModal: React.FC<MatchSummaryModalProps> = ({
  isOpen,
  lang,
  matchResults,
  matchRounds,
  activeCustomQuiz,
  customQuizSubmission,
  onClose,
  onSubmitted,
  onCancelMatch,
  onReplayCustomQuiz,
  onOpenNewMatchSetup,
}) => {
  const isSv = lang === 'sv';
  const isMobile = useIsMobile();
  const totalScore = matchResults.reduce((sum, r) => sum + r.score, 0);
  const maxScore = matchRounds.reduce((sum, p) => sum + getBasePoints(p.tier), 0) || 5000;
  const pct = totalScore / maxScore;

  let title = isSv ? 'Karthistoriker' : 'Map Explorer';
  let badgeColor = '#b45309';
  let badgeBg = '#fef3c7';

  if (pct >= 0.9) {
    title = isSv ? '👑 Världsklass! En levande historisk atlas!' : '👑 World-Class! Living Historical Atlas!';
    badgeColor = '#92400e';
    badgeBg = '#fef08a';
  } else if (pct >= 0.7) {
    title = isSv ? '🧭 Mästerlig Kartspejare!' : '🧭 Master Cartographer!';
    badgeColor = '#15803d';
    badgeBg = '#dcfce7';
  } else if (pct >= 0.5) {
    title = isSv ? '📜 Skicklig Forskare!' : '📜 Skilled Researcher!';
    badgeColor = '#1d4ed8';
    badgeBg = '#dbeafe';
  } else if (pct >= 0.3) {
    title = isSv ? '🗺️ Godkänd Upptäckare' : '🗺️ Approved Explorer';
    badgeColor = '#b45309';
    badgeBg = '#fef3c7';
  } else {
    title = isSv ? '🐣 Bra kämpat! Övning ger färdighet' : '🐣 Good effort! Practice makes perfect';
    badgeColor = '#475569';
    badgeBg = '#f1f5f9';
  }

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      zIndex={2400}
      isMobile={isMobile}
      alignBottomOnMobile
      maxWidth="520px"
      maxHeight="90vh"
      borderRadius="24px"
      backdropBg="rgba(0, 0, 0, 0.65)"
      ariaLabel={activeCustomQuiz ? activeCustomQuiz.name : isSv ? 'Matchresultat' : 'Match Results'}
      contentStyle={{
        padding: isMobile ? '0 16px calc(20px + env(safe-area-inset-bottom, 0px))' : '28px 24px',
        gap: '16px',
        overflowY: 'auto',
      }}
    >
      <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
        <div
          style={{
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            background: 'linear-gradient(135deg, #fef08a, #f59e0b)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            boxShadow: '0 8px 24px rgba(245, 158, 11, 0.4)',
          }}
        >
          <Trophy size={34} />
        </div>

        <h2 style={{ margin: '4px 0 0', fontSize: '1.4rem', fontWeight: 900, color: 'var(--text-primary)' }}>
          {activeCustomQuiz ? activeCustomQuiz.name : isSv ? 'Matchresultat' : 'Match Results'}
        </h2>

        <div style={{ fontSize: '2rem', fontWeight: 900, color: 'var(--accent-blue)', letterSpacing: '-0.02em' }}>
          {totalScore}{' '}
          <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-muted)' }}>/ {maxScore} p</span>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '4px 12px',
            borderRadius: '999px',
            background: badgeBg,
            color: badgeColor,
            fontSize: '0.84rem',
            fontWeight: 800,
          }}
        >
          {title}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          {isSv ? 'Rondernas personer:' : 'Round breakdown:'}
        </div>

        {matchResults.map((r, idx) => {
          const pName = loc(r.person.name, lang) || (isSv ? 'Okänd' : 'Unknown');
          const bYear = r.person.birthDate.year;
          const dYear = r.person.deathDate?.year;
          const bPlace = loc(r.person.birthPlace?.name, lang);
          const dPlace = loc(r.person.deathPlace?.name, lang);

          return (
            <div
              key={idx}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 12px',
                borderRadius: '12px',
                background: r.isSolved ? '#f0fdf4' : '#fef2f2',
                border: `1px solid ${r.isSolved ? '#bbf7d0' : '#fecaca'}`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {r.person.image?.thumb ? (
                  <img
                    src={r.person.image.thumb}
                    alt={pName}
                    style={{ width: '36px', height: '36px', borderRadius: '50%', objectFit: 'cover' }}
                  />
                ) : (
                  <div
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '50%',
                      background: '#e2e8f0',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.8rem',
                    }}
                  >
                    👤
                  </div>
                )}
                <div>
                  <div style={{ fontWeight: 800, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                    {idx + 1}. {pName}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    {bYear}–{dYear || (isSv ? 'nu' : 'now')} {bPlace && dPlace ? `· ${bPlace} → ${dPlace}` : ''}
                  </div>
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ fontWeight: 800, fontSize: '0.9rem', color: r.isSolved ? '#15803d' : '#b91c1c' }}>
                  {r.isSolved ? `+${r.score} p` : '0 p'}
                </div>
                <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                  {r.cluesUsed.length} {r.cluesUsed.length === 1 ? (isSv ? 'ledtråd' : 'clue') : isSv ? 'ledtrådar' : 'clues'}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {activeCustomQuiz && (
        <SubmitScorePanel
          quizId={activeCustomQuiz.id}
          lang={lang}
          rounds={matchResults.map((r) => ({
            personId: r.person.id,
            score: r.score,
            isSolved: r.isSolved,
          }))}
          submitted={customQuizSubmission}
          onSubmitted={onSubmitted}
        />
      )}

      <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
        <button
          type="button"
          onClick={onCancelMatch}
          style={{
            flex: 1,
            minHeight: isMobile ? '46px' : undefined,
            padding: '10px',
            borderRadius: '11px',
            border: '1px solid var(--border-color)',
            background: '#fff',
            fontWeight: 700,
            fontSize: '0.84rem',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
          }}
        >
          {isSv ? 'Avsluta till frispel' : 'Back to Free Play'}
        </button>

        {activeCustomQuiz ? (
          <button
            type="button"
            onClick={onReplayCustomQuiz}
            style={{
              flex: 1.5,
              minHeight: isMobile ? '46px' : undefined,
              padding: '10px',
              borderRadius: '11px',
              border: 'none',
              background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
              color: '#fff',
              fontWeight: 800,
              fontSize: '0.86rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(37, 99, 235, 0.35)',
            }}
          >
            <RotateCcw size={15} />
            {isSv ? 'Spela igen' : 'Play Again'}
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenNewMatchSetup}
            style={{
              flex: 1.5,
              minHeight: isMobile ? '46px' : undefined,
              padding: '10px',
              borderRadius: '11px',
              border: 'none',
              background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
              color: '#fff',
              fontWeight: 800,
              fontSize: '0.86rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(37, 99, 235, 0.35)',
            }}
          >
            <RotateCcw size={15} />
            {isSv ? 'Spela ny match' : 'Play Another Match'}
          </button>
        )}
      </div>
    </ModalShell>
  );
};
