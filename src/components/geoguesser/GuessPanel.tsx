import React, { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { loc, QUIZ_CATEGORIES, type Person } from '../../types/person.ts';
import type { GuessFeedback } from '../../engine/guessFeedback.ts';

interface GuessInputProps {
  lang: 'sv' | 'en';
  searchQuery: string;
  suggestions: Person[];
  showSuggestions: boolean;
  wrongGuesses: Person[];
  isMobile?: boolean;
  onQueryChange: (q: string) => void;
  onFocus: () => void;
  onCloseSuggestions: () => void;
  onSelectGuess: (person: Person) => void;
}

/**
 * Sökfält med tangentbordsnavigering (↑/↓/Enter/Esc) och tydlig förslagsvy utan missvisande poängavdrag på rätt svar.
 */
export const GuessInput: React.FC<GuessInputProps> = ({
  lang,
  searchQuery,
  suggestions,
  showSuggestions,
  wrongGuesses,
  isMobile = false,
  onQueryChange,
  onFocus,
  onCloseSuggestions,
  onSelectGuess,
}) => {
  const isSv = lang === 'sv';
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery, suggestions.length]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showSuggestions || suggestions.length === 0) {
      if (e.key === 'Escape') {
        onCloseSuggestions();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = suggestions[highlightedIndex] ?? suggestions[0];
      if (target && !wrongGuesses.some((wg) => wg.id === target.id)) {
        onSelectGuess(target);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onCloseSuggestions();
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <div style={{ position: 'relative' }}>
        <Search
          size={isMobile ? 18 : 16}
          style={{
            position: 'absolute',
            left: '12px',
            top: '50%',
            transform: 'translateY(-50%)',
            color: isMobile ? 'var(--accent-blue)' : 'var(--text-muted)',
            pointerEvents: 'none',
          }}
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => {
            onQueryChange(e.target.value);
          }}
          onFocus={() => {
            setIsFocused(true);
            onFocus();
          }}
          onBlur={() => setIsFocused(false)}
          onKeyDown={handleKeyDown}
          placeholder={isSv ? 'Gissa vem personen är...' : 'Guess who it is...'}
          style={{
            width: '100%',
            padding: isMobile ? '10px 38px 10px 38px' : '9px 36px 9px 36px',
            borderRadius: isMobile ? '10px' : '8px',
            border: isMobile ? '2px solid var(--border-focus)' : '1.5px solid var(--border-focus)',
            fontSize: isMobile ? '16px' : '0.88rem',
            fontWeight: isMobile ? 600 : 500,
            outline: 'none',
            background: isMobile ? '#fcfaf5' : '#fff',
            color: '#0f172a',
          }}
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            aria-label={isSv ? 'Rensa' : 'Clear'}
            style={{
              position: 'absolute',
              right: '4px',
              top: '50%',
              transform: 'translateY(-50%)',
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              width: isMobile ? '34px' : '32px',
              height: isMobile ? '34px' : '32px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={isMobile ? 18 : 16} />
          </button>
        )}
      </div>

      {/* Subtil engångsnotis under sökfältet när man skriver */}
      {!isMobile && (isFocused || searchQuery.trim().length > 0) && (
        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '4px', paddingLeft: '2px' }}>
          {isSv ? 'Fel gissning ger -100 p och spår på kartan.' : 'Wrong guess: -100 p and adds a trail clue.'}
        </div>
      )}

      {/* Autocomplete-dropdown */}
      {showSuggestions && suggestions.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: isMobile ? 'calc(100% + 5px)' : 'calc(100% + 4px)',
            left: 0,
            right: 0,
            background: '#ffffff',
            borderRadius: '12px',
            border: '2px solid var(--accent-blue)',
            boxShadow: '0 14px 36px rgba(0, 0, 0, 0.25)',
            zIndex: 9999,
            maxHeight: isMobile ? '220px' : '240px',
            overflowY: 'auto',
          }}
        >
          {suggestions.map((p, idx) => {
            const pName = loc(p.name, lang, isSv ? 'Okänd' : 'Unknown');
            const alreadyGuessed = wrongGuesses.some((wg) => wg.id === p.id);
            const isActive = idx === highlightedIndex && !alreadyGuessed;

            return (
              <div
                key={p.id}
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (!alreadyGuessed) onSelectGuess(p);
                }}
                onMouseEnter={() => setHighlightedIndex(idx)}
                className={`guess-suggestion-row${isActive ? ' is-highlighted' : ''}`}
                style={{
                  padding: isMobile ? '11px 14px' : '9px 12px',
                  minHeight: isMobile ? '46px' : undefined,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderBottom: '1px solid #f1f5f9',
                  cursor: alreadyGuessed ? 'not-allowed' : 'pointer',
                  background: alreadyGuessed ? '#f8fafc' : isActive ? '#eff6ff' : '#ffffff',
                  opacity: alreadyGuessed ? 0.6 : 1,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                  <span style={{ fontSize: '1rem', flexShrink: 0 }}>{alreadyGuessed ? '👻' : '👤'}</span>
                  <span
                    style={{
                      fontWeight: 700,
                      fontSize: isMobile ? '0.95rem' : '0.88rem',
                      color: '#0f172a',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {pName}
                  </span>
                </div>
                {alreadyGuessed ? (
                  <span style={{ fontSize: '0.74rem', color: '#94a3b8', fontWeight: 700, flexShrink: 0 }}>
                    {isSv ? 'Gissad' : 'Guessed'}
                  </span>
                ) : (
                  <span
                    style={{
                      fontSize: '0.74rem',
                      color: isMobile ? '#ffffff' : 'var(--accent-blue)',
                      background: isMobile ? 'var(--accent-blue)' : '#eff6ff',
                      padding: isMobile ? '4px 10px' : '2px 8px',
                      borderRadius: '999px',
                      fontWeight: 800,
                      flexShrink: 0,
                    }}
                  >
                    {isSv ? 'Gissa' : 'Guess'}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface GuessHistoryProps {
  lang: 'sv' | 'en';
  guessFeedbacks: GuessFeedback[];
  maxVisible?: number;
  maxHeight?: string;
  onFocusPerson: (person: Person) => void;
}

/**
 * Visar felgissningar och en separat, tydlig remsa med egenskaper som bekräftats via gissningar
 * (så låsta ledtrådar aldrig ser upplåsta ut).
 */
export const GuessHistory: React.FC<GuessHistoryProps> = ({
  lang,
  guessFeedbacks,
  maxVisible,
  maxHeight,
  onFocusPerson,
}) => {
  const isSv = lang === 'sv';
  if (guessFeedbacks.length === 0) return null;

  const deducedChips: { icon: string; label: string }[] = [];
  const seen = new Set<string>();
  for (const fb of guessFeedbacks) {
    for (const cat of fb.sharedCategories) {
      const info = QUIZ_CATEGORIES[cat];
      if (info && !seen.has(`cat:${cat}`)) {
        seen.add(`cat:${cat}`);
        deducedChips.push({ icon: info.icon, label: info[lang] || info.sv });
      }
    }
    if (fb.matchedGenderLabel && !seen.has('gender')) {
      seen.add('gender');
      deducedChips.push({ icon: '✅', label: fb.matchedGenderLabel });
    }
    for (const cit of fb.sharedCitizenships) {
      if (!seen.has(`cit:${cit}`)) {
        seen.add(`cit:${cit}`);
        deducedChips.push({ icon: '🌍', label: cit });
      }
    }
    for (const occ of fb.sharedOccupations) {
      if (!seen.has(`occ:${occ}`)) {
        seen.add(`occ:${occ}`);
        deducedChips.push({ icon: '🎯', label: occ.charAt(0).toUpperCase() + occ.slice(1) });
      }
    }
  }

  const displayed = maxVisible ? guessFeedbacks.slice(0, maxVisible) : guessFeedbacks;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '5px',
          maxHeight,
          overflowY: maxHeight ? 'auto' : undefined,
        }}
      >
        {displayed.map((fb) => (
          <div
            key={fb.guessed.id}
            onClick={() => onFocusPerson(fb.guessed)}
            title={isSv ? 'Klicka för att visa på kartan' : 'Click to pan to person on map'}
            style={{
              background: '#fff',
              border: '1px solid #e2e8f0',
              borderLeft: fb.positiveBadges.length > 0 ? '3px solid #16a34a' : '3px solid #cbd5e1',
              borderRadius: '8px',
              padding: '6px 9px',
              display: 'flex',
              flexDirection: 'column',
              gap: '3px',
              cursor: 'pointer',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                <span style={{ color: '#dc2626', fontWeight: 800, fontSize: '0.75rem' }}>✕</span>
                <span
                  style={{
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    color: '#1e293b',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {fb.name}
                </span>
                <span style={{ fontSize: '0.72rem', color: '#64748b', flexShrink: 0 }}>
                  ({fb.lifespanText})
                </span>
              </div>
              <span style={{ fontSize: '0.7rem', color: '#475569', fontWeight: 700, flexShrink: 0 }}>
                {fb.eraText}
              </span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' }}>
              {fb.positiveBadges.length > 0 ? (
                fb.positiveBadges.map((badge, bIdx) => (
                  <span
                    key={bIdx}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      background: '#dcfce7',
                      color: '#166534',
                      border: '1px solid #bbf7d0',
                      padding: '1px 7px',
                      borderRadius: '999px',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                    }}
                  >
                    <span>{badge.icon}</span>
                    <span>{badge.label}</span>
                  </span>
                ))
              ) : (
                <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
                  {isSv ? 'Ingen gemensam kategori, yrke eller ort' : 'No shared category, occupation, or place'}
                </span>
              )}
              {fb.birthDistanceKm !== null && !fb.sameBirthPlace && (
                <span
                  style={{
                    marginLeft: 'auto',
                    fontSize: '0.69rem',
                    color: '#64748b',
                    fontWeight: 600,
                    flexShrink: 0,
                  }}
                >
                  📍 {fb.birthDistanceKm} km
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Separat remsa för slutsatser från gissningar */}
      {!maxVisible && deducedChips.length > 0 && (
        <div
          style={{
            padding: '6px 9px',
            borderRadius: '8px',
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '5px',
          }}
        >
          <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#166534', marginRight: '2px' }}>
            💡 {isSv ? 'Bekräftat:' : 'Confirmed:'}
          </span>
          {deducedChips.map((chip, idx) => (
            <span
              key={idx}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                background: '#fff',
                color: '#166534',
                border: '1px solid #86efac',
                padding: '1px 7px',
                borderRadius: '999px',
                fontSize: '0.7rem',
                fontWeight: 700,
              }}
            >
              <span>{chip.icon}</span>
              <span>{chip.label}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
