import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronUp, Search, Sparkles, X } from 'lucide-react';
import { loc, QUIZ_CATEGORIES, type Person } from '../../types/person.ts';
import type { GuessFeedback } from '../../engine/guessFeedback.ts';
import { useOverlayBackClose } from '../../hooks/useOverlayBackClose.ts';

interface GuessInputProps {
  lang: 'sv' | 'en';
  searchQuery: string;
  suggestions: Person[];
  showSuggestions: boolean;
  wrongGuesses: Person[];
  isMobile?: boolean;
  autoFocus?: boolean;
  wrongGuessPenalty?: number;
  onQueryChange: (q: string) => void;
  onFocus: () => void;
  onCloseSuggestions: () => void;
  onSelectGuess: (person: Person) => void;
}

/**
 * Sökfält med tangentbordsnavigering (↑/↓/Enter/Esc) och tillgänglig förslagslista.
 */
export const GuessInput: React.FC<GuessInputProps> = ({
  lang,
  searchQuery,
  suggestions,
  showSuggestions,
  wrongGuesses,
  isMobile = false,
  autoFocus = false,
  wrongGuessPenalty = 100,
  onQueryChange,
  onFocus,
  onCloseSuggestions,
  onSelectGuess,
}) => {
  const isSv = lang === 'sv';
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery, suggestions.length]);

  useEffect(() => {
    if (autoFocus) {
      const id = setTimeout(() => inputRef.current?.focus(), 40);
      return () => clearTimeout(id);
    }
  }, [autoFocus]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (showSuggestions && suggestions.length > 0) e.preventDefault();
      onCloseSuggestions();
      return;
    }

    if (suggestions.length === 0) return;

    if (e.key === 'Enter') {
      e.preventDefault();
      const candidate = suggestions[highlightedIndex];
      const target =
        candidate && !wrongGuesses.some((wg) => wg.id === candidate.id)
          ? candidate
          : suggestions.find((p) => !wrongGuesses.some((wg) => wg.id === p.id));
      if (target) onSelectGuess(target);
      return;
    }

    if (!showSuggestions) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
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
          ref={inputRef}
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
            padding: isMobile ? '10px 44px 10px 38px' : '9px 36px 9px 36px',
            borderRadius: isMobile ? '11px' : '8px',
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
            onClick={() => {
              onQueryChange('');
              inputRef.current?.focus();
            }}
            aria-label={isSv ? 'Rensa' : 'Clear'}
            style={{
              position: 'absolute',
              right: 0,
              top: '50%',
              transform: 'translateY(-50%)',
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              width: isMobile ? '44px' : '32px',
              height: isMobile ? '44px' : '32px',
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
          {isSv
            ? `Fel gissning ger -${wrongGuessPenalty} p och spår på kartan.`
            : `Wrong guess: -${wrongGuessPenalty} p and adds a trail clue.`}
        </div>
      )}

      {/* Autocomplete-dropdown */}
      {showSuggestions && suggestions.length > 0 && (
        <div
          role="listbox"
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
            maxHeight: isMobile ? '240px' : '240px',
            overflowY: 'auto',
          }}
        >
          {suggestions.map((p, idx) => {
            const pName = loc(p.name, lang, isSv ? 'Okänd' : 'Unknown');
            const alreadyGuessed = wrongGuesses.some((wg) => wg.id === p.id);
            const isActive = idx === highlightedIndex && !alreadyGuessed;

            return (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={isActive}
                disabled={alreadyGuessed}
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (!alreadyGuessed) onSelectGuess(p);
                }}
                onMouseEnter={() => setHighlightedIndex(idx)}
                className={`guess-suggestion-row${isActive ? ' is-highlighted' : ''}`}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  border: 'none',
                  padding: isMobile ? '11px 14px' : '9px 12px',
                  minHeight: isMobile ? '52px' : undefined,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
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
                      padding: isMobile ? '5px 11px' : '2px 8px',
                      borderRadius: '999px',
                      fontWeight: 800,
                      flexShrink: 0,
                    }}
                  >
                    {isSv ? 'Gissa' : 'Guess'}
                  </span>
                )}
              </button>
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
              borderTop: '1px solid #e2e8f0',
              borderRight: '1px solid #e2e8f0',
              borderBottom: '1px solid #e2e8f0',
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

interface LatestGuessChipProps {
  feedback: GuessFeedback;
  totalCount: number;
  lang: 'sv' | 'en';
  onClick: () => void;
}

/**
 * Kompakt enradsbricka för senaste felgissningen i mobilens nedre åtgärdslist.
 */
export const LatestGuessChip: React.FC<LatestGuessChipProps> = ({
  feedback,
  totalCount,
  lang,
  onClick,
}) => {
  const isSv = lang === 'sv';
  const topBadge = feedback.positiveBadges[0];

  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        width: '100%',
        minHeight: '38px',
        padding: '6px 10px',
        borderRadius: '11px',
        background: 'rgba(255, 255, 255, 0.96)',
        backdropFilter: 'blur(10px)',
        borderTop: '1px solid #e2e8f0',
        borderRight: '1px solid #e2e8f0',
        borderBottom: '1px solid #e2e8f0',
        borderLeft: feedback.positiveBadges.length > 0 ? '3.5px solid #16a34a' : '3.5px solid #94a3b8',
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        boxShadow: '0 2px 10px rgba(15, 23, 42, 0.1)',
        textAlign: 'left',
      }}
    >
      <span style={{ color: '#dc2626', fontWeight: 900, fontSize: '0.76rem', flexShrink: 0 }}>✕</span>
      <span
        style={{
          fontWeight: 800,
          fontSize: '0.8rem',
          color: '#0f172a',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          minWidth: 0,
          flex: 1,
        }}
      >
        {feedback.name}
      </span>

      {topBadge ? (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
            background: '#dcfce7',
            color: '#166534',
            border: '1px solid #bbf7d0',
            padding: '2px 7px',
            borderRadius: '999px',
            fontSize: '0.7rem',
            fontWeight: 700,
            maxWidth: '42%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <span>{topBadge.icon}</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{topBadge.label}</span>
        </span>
      ) : feedback.birthDistanceKm !== null ? (
        <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 700, flexShrink: 0 }}>
          📍 {feedback.birthDistanceKm} km
        </span>
      ) : null}

      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '2px',
          background: '#eff6ff',
          border: '1px solid #bfdbfe',
          color: '#1d4ed8',
          borderRadius: '999px',
          padding: '2px 8px',
          fontSize: '0.72rem',
          fontWeight: 800,
          flexShrink: 0,
        }}
      >
        <span>{totalCount > 1 ? (isSv ? `Alla (${totalCount})` : `All (${totalCount})`) : isSv ? 'Detaljer' : 'Details'}</span>
        <ChevronUp size={12} />
      </span>
    </button>
  );
};

interface MobileGuessOverlayProps {
  isOpen: boolean;
  lang: 'sv' | 'en';
  currentPotentialScore: number;
  searchQuery: string;
  suggestions: Person[];
  wrongGuesses: Person[];
  guessFeedbacks: GuessFeedback[];
  wrongGuessPenalty?: number;
  onQueryChange: (q: string) => void;
  onSelectGuess: (person: Person) => void;
  onFocusPerson: (person: Person) => void;
  onClose: () => void;
}

/**
 * Fokuserat helskärmsläge för gissning på mobil så autocomplete-listan har full plats ovanför tangentbordet.
 */
export const MobileGuessOverlay: React.FC<MobileGuessOverlayProps> = ({
  isOpen,
  lang,
  currentPotentialScore,
  searchQuery,
  suggestions,
  wrongGuesses,
  guessFeedbacks,
  wrongGuessPenalty = 100,
  onQueryChange,
  onSelectGuess,
  onFocusPerson,
  onClose,
}) => {
  const isSv = lang === 'sv';

  useOverlayBackClose(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isSv ? 'Gissa historisk person' : 'Guess historical figure'}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2200,
        background: 'var(--bg-primary)',
        display: 'flex',
        flexDirection: 'column',
        animation: 'backdropFadeIn 0.15s ease-out',
      }}
    >
      {/* Topprad med tillbaka-knapp, autouppdaterat sökfält och livepoäng */}
      <div
        style={{
          padding: 'calc(8px + env(safe-area-inset-top, 0px)) 12px 10px',
          background: '#fff',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={isSv ? 'Tillbaka till kartan' : 'Back to map'}
          style={{
            width: '44px',
            height: '44px',
            flexShrink: 0,
            borderRadius: '11px',
            border: '1px solid var(--border-color)',
            background: '#f8fafc',
            color: 'var(--text-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ArrowLeft size={20} />
        </button>

        <div style={{ flex: 1, minWidth: 0 }}>
          <GuessInput
            lang={lang}
            searchQuery={searchQuery}
            suggestions={suggestions}
            showSuggestions={false}
            wrongGuesses={wrongGuesses}
            isMobile
            autoFocus
            onQueryChange={onQueryChange}
            onFocus={() => {}}
            onCloseSuggestions={onClose}
            onSelectGuess={onSelectGuess}
          />
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '6px 10px',
            borderRadius: '999px',
            background: '#fff9e6',
            border: '1.5px solid #fbbf24',
            color: '#92400e',
            fontWeight: 900,
            fontSize: '0.8rem',
            flexShrink: 0,
          }}
        >
          <Sparkles size={13} style={{ color: '#d97706' }} />
          <span>{currentPotentialScore} p</span>
        </div>
      </div>

      {/* Info-rad */}
      <div
        style={{
          padding: '6px 14px',
          background: '#faf6ed',
          borderBottom: '1px solid var(--border-color)',
          fontSize: '0.76rem',
          color: 'var(--text-secondary)',
          fontWeight: 600,
          flexShrink: 0,
        }}
      >
        {isSv
          ? `Fel gissning kostar -${wrongGuessPenalty} p och visar ledtrådar på kartan.`
          : `Wrong guess costs -${wrongGuessPenalty} p and reveals clues on the map.`}
      </div>

      {/* Rullningsbar förslagslista eller tidigare gissningar */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
          padding: '10px 12px calc(16px + env(safe-area-inset-bottom, 0px))',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        {searchQuery.trim().length >= 2 ? (
          suggestions.length > 0 ? (
            <div role="listbox" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {suggestions.map((p) => {
                const pName = loc(p.name, lang, isSv ? 'Okänd' : 'Unknown');
                const alreadyGuessed = wrongGuesses.some((wg) => wg.id === p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="option"
                    aria-selected={false}
                    disabled={alreadyGuessed}
                    onClick={() => {
                      if (!alreadyGuessed) onSelectGuess(p);
                    }}
                    style={{
                      width: '100%',
                      minHeight: '54px',
                      padding: '10px 14px',
                      borderRadius: '12px',
                      border: '1px solid var(--border-color)',
                      background: alreadyGuessed ? '#f8fafc' : '#fff',
                      opacity: alreadyGuessed ? 0.6 : 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      textAlign: 'left',
                      boxShadow: 'var(--shadow-sm)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <span style={{ fontSize: '1.15rem', flexShrink: 0 }}>{alreadyGuessed ? '👻' : '👤'}</span>
                      <span
                        style={{
                          fontWeight: 700,
                          fontSize: '0.96rem',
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
                      <span style={{ fontSize: '0.76rem', color: '#94a3b8', fontWeight: 700, flexShrink: 0 }}>
                        {isSv ? 'Gissad' : 'Guessed'}
                      </span>
                    ) : (
                      <span
                        style={{
                          fontSize: '0.78rem',
                          color: '#fff',
                          background: 'var(--accent-blue)',
                          padding: '5px 12px',
                          borderRadius: '999px',
                          fontWeight: 800,
                          flexShrink: 0,
                        }}
                      >
                        {isSv ? 'Gissa' : 'Guess'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              {isSv ? `Inga träffar för "${searchQuery}"` : `No matches for "${searchQuery}"`}
            </div>
          )
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ padding: '8px 4px', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              {isSv
                ? 'Börja skriva ett namn (minst 2 bokstäver) för att se förslag.'
                : 'Start typing a name (at least 2 characters) to see suggestions.'}
            </div>
            {guessFeedbacks.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>
                  {isSv ? `Tidigare gissningar (${guessFeedbacks.length})` : `Previous guesses (${guessFeedbacks.length})`}
                </div>
                <GuessHistory
                  lang={lang}
                  guessFeedbacks={guessFeedbacks}
                  onFocusPerson={(p) => {
                    onClose();
                    onFocusPerson(p);
                  }}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
