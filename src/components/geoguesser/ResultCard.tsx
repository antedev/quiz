import React from 'react';
import { ArrowRight, CheckCircle2, Eye, Trophy, XCircle } from 'lucide-react';
import { loc, QUIZ_CATEGORIES, type Person } from '../../types/person.ts';

interface ResultCardProps {
  person: Person;
  lang: 'sv' | 'en';
  isSolved: boolean;
  score: number;
  basePoints: number;
  timeBonus?: number;
  timeBonusLabel?: string;
  unsolvedReason?: 'surrendered' | 'timeout';
  deductionsAtEnd: { cluesCost: number; wrongCost: number } | null;
  wikiSummary: string | null;
  wikiLoading: boolean;
  wikiUrl?: string;
  isMatchActive: boolean;
  currentRoundIndex: number;
  matchLength: number;
  hideActions?: boolean;
  statusBanner?: React.ReactNode;
  onInspectPerson?: (person: Person) => void;
  onNextFreePlay?: () => void;
  onNextMatchRound?: () => void;
  onOpenMatchSummary?: () => void;
}

/**
 * Enhetligt resultatkort som ersätter ledtrådslistan när ronden är avgjord — visar porträtt,
 * poängfördelning, fakta, och fullständig Wikipedia-sammanfattning på ett ställe utan dubbletter.
 */
export const ResultCard: React.FC<ResultCardProps> = ({
  person,
  lang,
  isSolved,
  score,
  basePoints,
  timeBonus = 0,
  timeBonusLabel,
  unsolvedReason = 'surrendered',
  deductionsAtEnd,
  wikiSummary,
  wikiLoading,
  wikiUrl,
  isMatchActive,
  currentRoundIndex,
  matchLength,
  hideActions = false,
  statusBanner,
  onInspectPerson,
  onNextFreePlay,
  onNextMatchRound,
  onOpenMatchSummary,
}) => {
  const isSv = lang === 'sv';
  const name = loc(person.name, lang, isSv ? 'Okänd' : 'Unknown');
  const desc = loc(person.description, lang);
  const birthYear = person.birthDate.year;
  const deathYear = person.deathDate?.year;
  const occupations = person.occupations.map((o) => loc(o.name, lang)).filter(Boolean);
  const citizenship = person.citizenship.map((c) => loc(c.name, lang)).filter(Boolean);
  const works = person.notableWorks
    .map((w) => loc(w.name, lang))
    .filter(Boolean)
    .map((w) => (/^[a-z][A-Z]/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)));

  const cCost = deductionsAtEnd?.cluesCost ?? 0;
  const wCost = deductionsAtEnd?.wrongCost ?? 0;

  const breakdownText = (() => {
    if (!isSolved) {
      if (unsolvedReason === 'timeout') {
        return isSv ? 'Tiden tog slut (0 poäng).' : 'Time ran out (0 points).';
      }
      return isSv ? 'Du visade svaret (0 poäng).' : 'Answer revealed (0 points).';
    }
    if (cCost === 0 && wCost === 0 && timeBonus <= 0) {
      return isSv ? `Full pott · ${basePoints} p` : `Full score · ${basePoints} p`;
    }
    const parts = [isSv ? `Bas ${basePoints}` : `Base ${basePoints}`];
    if (cCost > 0) parts.push(isSv ? `Ledtrådar -${cCost}` : `Clues -${cCost}`);
    if (wCost > 0) parts.push(isSv ? `Fel -${wCost}` : `Wrong -${wCost}`);
    if (timeBonus > 0) parts.push(timeBonusLabel ? `${timeBonusLabel} +${timeBonus}` : (isSv ? `Tid +${timeBonus}` : `Time +${timeBonus}`));
    return parts.join(' · ');
  })();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Resultathuvud + CTA */}
      <div
        style={{
          background: isSolved ? '#f0fdf4' : '#fef2f2',
          border: `1.5px solid ${isSolved ? '#86efac' : '#fecaca'}`,
          borderRadius: '14px',
          padding: '14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          {person.image?.thumb ? (
            <img
              src={person.image.thumb}
              alt={name}
              style={{
                width: '60px',
                height: '60px',
                borderRadius: '50%',
                objectFit: 'cover',
                objectPosition: 'center 20%',
                border: `2px solid ${isSolved ? '#22c55e' : '#ef4444'}`,
                flexShrink: 0,
              }}
            />
          ) : (
            <div
              style={{
                width: '60px',
                height: '60px',
                borderRadius: '50%',
                background: '#e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.5rem',
                flexShrink: 0,
              }}
            >
              👤
            </div>
          )}

          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {isSolved ? (
                <CheckCircle2 size={18} style={{ color: '#16a34a', flexShrink: 0 }} />
              ) : (
                <XCircle size={18} style={{ color: '#dc2626', flexShrink: 0 }} />
              )}
              <strong style={{ fontSize: '1.12rem', color: '#0f172a', lineHeight: 1.2 }}>{name}</strong>
            </div>

            <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', fontWeight: 600, marginTop: '2px' }}>
              {birthYear}–{deathYear ?? (isSv ? 'nu' : 'now')}
              {isSolved && (
                <span style={{ color: '#15803d', fontWeight: 800, marginLeft: '8px' }}>+{score} p</span>
              )}
            </div>

            <div style={{ fontSize: '0.74rem', color: isSolved ? '#166534' : '#991b1b', marginTop: '2px', fontWeight: 600 }}>
              {breakdownText}
            </div>
          </div>
        </div>

        {statusBanner}

        {/* Primärknappar */}
        {!hideActions && (
          <div style={{ display: 'flex', gap: '8px' }}>
          {onInspectPerson && (
            <button
              type="button"
              onClick={() => onInspectPerson(person)}
              style={{
                flex: 1,
                minHeight: '46px',
                padding: '10px 12px',
                borderRadius: '11px',
                border: '1px solid var(--border-color)',
                background: '#fff',
                color: 'var(--text-primary)',
                fontSize: '0.85rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <Eye size={16} />
              <span>{isSv ? 'Inspektera' : 'Inspect'}</span>
            </button>
          )}

          {isMatchActive ? (
            currentRoundIndex < matchLength - 1 ? (
              <button
                type="button"
                onClick={onNextMatchRound}
                style={{
                  flex: 1.5,
                  minHeight: '46px',
                  padding: '10px 14px',
                  borderRadius: '11px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                  color: '#fff',
                  fontSize: '0.86rem',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  cursor: 'pointer',
                }}
              >
                <span>
                  {isSv
                    ? `Nästa rond (${currentRoundIndex + 2}/${matchLength})`
                    : `Next round (${currentRoundIndex + 2}/${matchLength})`}
                </span>
                <ArrowRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenMatchSummary}
                style={{
                  flex: 1.5,
                  minHeight: '46px',
                  padding: '10px 14px',
                  borderRadius: '11px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #b45309, #d97706)',
                  color: '#fff',
                  fontSize: '0.86rem',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  cursor: 'pointer',
                }}
              >
                <Trophy size={16} />
                <span>{isSv ? 'Se matchresultat' : 'Match summary'}</span>
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={onNextFreePlay}
              style={{
                flex: 1.5,
                minHeight: '46px',
                padding: '10px 14px',
                borderRadius: '11px',
                border: 'none',
                background: 'var(--accent-blue)',
                color: '#fff',
                fontSize: '0.86rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <span>{isSv ? 'Nästa gåta' : 'Next puzzle'}</span>
              <ArrowRight size={16} />
            </button>
          )}
          </div>
        )}
      </div>

      {/* Kort beskrivning + Wikipedia-sammanfattning */}
      {desc && (
        <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', fontStyle: 'italic', lineHeight: 1.4 }}>
          “{desc}”
        </p>
      )}

      {/* Kompakta faktachips */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
        {(person.categories ?? []).map((cat) => {
          const info = QUIZ_CATEGORIES[cat] || QUIZ_CATEGORIES.other;
          return (
            <span
              key={cat}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '3px 9px',
                borderRadius: '999px',
                background: '#ecfeff',
                color: '#0e7490',
                border: '1px solid #a5f3fc',
                fontSize: '0.76rem',
                fontWeight: 700,
              }}
            >
              <span>{info.icon}</span>
              <span>{info[lang] || info.sv}</span>
            </span>
          );
        })}

        {citizenship.map((cit, i) => (
          <span
            key={`cit-${i}`}
            style={{
              padding: '3px 9px',
              borderRadius: '999px',
              background: '#f8fafc',
              color: '#334155',
              border: '1px solid #cbd5e1',
              fontSize: '0.76rem',
              fontWeight: 700,
            }}
          >
            🌍 {cit}
          </span>
        ))}

        {occupations.slice(0, 4).map((occ, i) => (
          <span
            key={`occ-${i}`}
            style={{
              padding: '3px 9px',
              borderRadius: '999px',
              background: '#f0fdf4',
              color: '#166534',
              border: '1px solid #bbf7d0',
              fontSize: '0.76rem',
              fontWeight: 600,
            }}
          >
            {occ}
          </span>
        ))}
      </div>

      {works.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            {isSv ? 'Kända verk' : 'Notable works'}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
            {works.map((w, i) => (
              <span
                key={i}
                style={{
                  background: '#fffbeb',
                  color: '#92400e',
                  border: '1px solid #fde68a',
                  padding: '3px 9px',
                  borderRadius: '7px',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                }}
              >
                {w}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Fullständig (omaskerad) Wikipedia-text */}
      {wikiLoading ? (
        <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
          {isSv ? 'Hämtar biografi från Wikipedia...' : 'Loading biography from Wikipedia...'}
        </div>
      ) : wikiSummary ? (
        <div
          style={{
            background: '#f8fafc',
            padding: '11px 13px',
            borderRadius: '10px',
            border: '1px solid #e2e8f0',
            fontSize: '0.86rem',
            lineHeight: 1.55,
            color: 'var(--text-primary)',
          }}
        >
          <p style={{ margin: 0 }}>{wikiSummary}</p>
          {wikiUrl && (
            <div style={{ marginTop: '6px', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              {isSv ? 'Källa:' : 'Source:'}{' '}
              <a href={wikiUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--accent-blue)', textDecoration: 'underline' }}>
                Wikipedia
              </a>{' '}
              (CC BY-SA 4.0)
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
