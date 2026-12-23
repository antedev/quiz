import React, { useEffect, useState } from 'react';
import { BookOpen, Briefcase, Eye, Type, UserCheck } from 'lucide-react';
import { loc, QUIZ_CATEGORIES, type Lang, type Person } from '../../types/person.ts';
import { CLUE_COSTS, type ClueType } from '../../../shared/scoring.ts';
import { getPersonInitials } from '../../engine/clues.ts';
import { ClueCard } from './ClueCard.tsx';

interface ClueLadderProps {
  person: Person;
  lang: Lang;
  isMobile: boolean;
  availableClues: ClueType[];
  purchasedClues: Set<ClueType>;
  expandedClues: Set<ClueType>;
  freeClues: Set<ClueType>;
  revealedCluesCount: number;
  wikiLoading: boolean;
  sanitizedWikiSummary: string;
  wikiUrl?: string;
  confirmingSurrender: boolean;
  pendingClue?: ClueType | null;
  clueCosts?: Record<ClueType, number>;
  onToggleClue: (clue: ClueType) => void;
  onSetConfirmingSurrender: (confirming: boolean) => void;
  onSurrender: () => void;
}

export const ClueLadder: React.FC<ClueLadderProps> = ({
  person,
  lang,
  isMobile,
  availableClues,
  purchasedClues,
  expandedClues,
  freeClues,
  revealedCluesCount,
  wikiLoading,
  sanitizedWikiSummary,
  wikiUrl,
  confirmingSurrender,
  pendingClue = null,
  clueCosts = CLUE_COSTS,
  onToggleClue,
  onSetConfirmingSurrender,
  onSurrender,
}) => {
  const isSv = lang === 'sv';
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [person.id]);

  const desc = loc(person.description, lang);
  const occupations = person.occupations.map((o) => loc(o.name, lang)).filter(Boolean);
  const citizenship = person.citizenship.map((c) => loc(c.name, lang)).filter(Boolean);
  const works = person.notableWorks
    .map((w) => loc(w.name, lang))
    .filter(Boolean)
    .map((w) => (/^[a-z][A-Z]/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)));

  const initialsInfo = getPersonInitials(person, lang);

  return (
    <>
      <div>
        <div
          style={{
            fontSize: '0.75rem',
            fontWeight: 800,
            color: 'var(--text-muted)',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
            marginBottom: '7px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>
            {isSv
              ? `Ledtrådar (${revealedCluesCount}/${availableClues.length})`
              : `Clues (${revealedCluesCount}/${availableClues.length})`}
          </span>
          <span style={{ fontSize: '0.72rem', fontWeight: 600, textTransform: 'none' }}>
            {isSv ? 'Tryck för att öppna' : 'Tap to reveal'}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
          {/* 1. Profil (-75 p) */}
          <ClueCard
            title={isSv ? 'Profil (kategori, kön, land)' : 'Profile (category, gender, country)'}
            cost={clueCosts.profile}
            isPurchased={purchasedClues.has('profile') || freeClues.has('profile')}
            freeLabel={freeClues.has('profile') ? (isSv ? 'Gratis' : 'Free') : null}
            isExpanded={expandedClues.has('profile')}
            isRoundEnded={false}
            isLoading={pendingClue === 'profile'}
            isSv={isSv}
            borderColor="#0891b2"
            iconBg="#ecfeff"
            icon={<UserCheck size={15} style={{ color: '#0891b2' }} />}
            onToggle={() => onToggleClue('profile')}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {(person.categories && person.categories.length > 0 ? person.categories : (['other'] as const)).map(
                (cat) => {
                  const info = QUIZ_CATEGORIES[cat] || QUIZ_CATEGORIES.other;

  return (
                    <span
                      key={cat}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '4px 10px',
                        borderRadius: '999px',
                        background: '#ecfeff',
                        color: '#0e7490',
                        fontWeight: 700,
                        fontSize: '0.84rem',
                        border: '1px solid #a5f3fc',
                      }}
                    >
                      <span>{info.icon}</span>
                      <span>{info[lang] || info.sv}</span>
                    </span>
                  );
                }
              )}

              {person.gender && (
                <span
                  style={{
                    background: '#f5f3ff',
                    color: '#6d28d9',
                    border: '1px solid #ddd6fe',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    fontSize: '0.84rem',
                    fontWeight: 700,
                  }}
                >
                  {person.gender === 'female'
                    ? isSv
                      ? 'Kvinna ♀'
                      : 'Female ♀'
                    : person.gender === 'male'
                    ? isSv
                      ? 'Man ♂'
                      : 'Male ♂'
                    : isSv
                    ? 'Icke-binär / Annat'
                    : 'Non-binary / Other'}
                </span>
              )}

              {citizenship.map((cit, i) => (
                <span
                  key={i}
                  style={{
                    background: '#fef2f2',
                    color: '#991b1b',
                    border: '1px solid #fecaca',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    fontSize: '0.84rem',
                    fontWeight: 700,
                  }}
                >
                  🌍 {cit}
                </span>
              ))}
            </div>
          </ClueCard>

          {/* 2. Yrke & Roll (-150 p) */}
          {availableClues.includes('occupation') && (
            <ClueCard
              title={isSv ? 'Yrke & roll' : 'Occupation & role'}
              cost={clueCosts.occupation}
              isPurchased={purchasedClues.has('occupation')}
              isExpanded={expandedClues.has('occupation')}
              isRoundEnded={false}
              isLoading={pendingClue === 'occupation'}
              isSv={isSv}
              borderColor="#16a34a"
              iconBg="#f0fdf4"
              icon={<Briefcase size={15} style={{ color: '#16a34a' }} />}
              onToggle={() => onToggleClue('occupation')}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                {occupations.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                    {occupations.map((occ, i) => (
                      <span
                        key={i}
                        style={{
                          background: '#f0fdf4',
                          color: '#166534',
                          border: '1px solid #bbf7d0',
                          padding: '4px 9px',
                          borderRadius: '7px',
                          fontSize: '0.84rem',
                          fontWeight: 700,
                        }}
                      >
                        {occ}
                      </span>
                    ))}
                  </div>
                )}
                {desc && (
                  <div
                    style={{
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      fontSize: '0.86rem',
                      color: '#334155',
                      fontStyle: 'italic',
                      lineHeight: 1.45,
                    }}
                  >
                    “{desc}”
                  </div>
                )}
              </div>
            </ClueCard>
          )}

          {/* 3. Initialer (-200 p) */}
          {availableClues.includes('initials') && (
            <ClueCard
              title={isSv ? 'Initialer' : 'Initials'}
              cost={clueCosts.initials}
              isPurchased={purchasedClues.has('initials')}
              isExpanded={expandedClues.has('initials')}
              isRoundEnded={false}
              isLoading={pendingClue === 'initials'}
              isSv={isSv}
              borderColor="#d97706"
              iconBg="#fffbeb"
              icon={<Type size={15} style={{ color: '#d97706' }} />}
              onToggle={() => onToggleClue('initials')}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: '1.25rem',
                    fontWeight: 900,
                    letterSpacing: '0.1em',
                    padding: '5px 14px',
                    borderRadius: '10px',
                    background: '#fffbeb',
                    color: '#92400e',
                    border: '1.5px solid #fde68a',
                  }}
                >
                  {initialsInfo.initials}
                </span>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                  {initialsInfo.isSingleName
                    ? isSv ? 'Ett namn' : 'Single name'
                    : isSv ? 'För- & efternamn' : 'First & last name'}
                </span>
              </div>
            </ClueCard>
          )}

          {/* 4. Biografi (Wikipedia) (-300 p) + Kända verk invävda */}
          <ClueCard
            title={isSv ? 'Biografi (Wikipedia)' : 'Biography (Wikipedia)'}
            cost={clueCosts.wikiSummary}
            isPurchased={purchasedClues.has('wikiSummary')}
            isExpanded={expandedClues.has('wikiSummary')}
            isRoundEnded={false}
            isLoading={pendingClue === 'wikiSummary'}
            isSv={isSv}
            borderColor="#2563eb"
            iconBg="#eff6ff"
            icon={<BookOpen size={15} style={{ color: '#2563eb' }} />}
            onToggle={() => onToggleClue('wikiSummary')}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '9px', fontSize: '0.88rem', color: '#1e293b', lineHeight: 1.55 }}>
              {works.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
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
                          padding: '3px 8px',
                          borderRadius: '7px',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                        }}
                      >
                        {w}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {wikiLoading ? (
                <div style={{ fontStyle: 'italic', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                  {isSv ? 'Hämtar sammanfattning från Wikipedia...' : 'Loading summary from Wikipedia...'}
                </div>
              ) : sanitizedWikiSummary ? (
                <>
                  <p style={{ margin: 0, fontStyle: 'italic' }}>“{sanitizedWikiSummary}”</p>
                  {wikiUrl && (
                    <div style={{ marginTop: '6px', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      {isSv
                        ? 'Källa: Wikipedia (CC BY-SA 4.0) – direktlänk visas efter ronden'
                        : 'Source: Wikipedia (CC BY-SA 4.0) – article link shown after round'}
                    </div>
                  )}
                </>
              ) : (
                <div style={{ fontStyle: 'italic', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                  {isSv ? 'Kunde inte hämta sammanfattning från Wikipedia.' : 'Could not fetch summary from Wikipedia.'}
                </div>
              )}
            </div>
          </ClueCard>

          {/* 5. Porträtt (-350 p) */}
          {availableClues.includes('portrait') && person.image?.thumb && (
            <ClueCard
              title={isSv ? 'Porträtt' : 'Portrait'}
              cost={clueCosts.portrait}
              isPurchased={purchasedClues.has('portrait')}
              isExpanded={expandedClues.has('portrait')}
              isRoundEnded={false}
              isLoading={pendingClue === 'portrait'}
              isSv={isSv}
              borderColor="#c026d3"
              iconBg="#fdf4ff"
              icon={<Eye size={15} style={{ color: '#c026d3' }} />}
              onToggle={() => onToggleClue('portrait')}
            >
              <div style={{ textAlign: 'center' }}>
                {imgFailed ? (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontStyle: 'italic', padding: '12px' }}>
                    {isSv ? 'Kunde inte ladda porträttbild.' : 'Could not load portrait image.'}
                  </div>
                ) : (
                  <img
                    src={person.image.thumb}
                    alt="Portrait"
                    onError={() => setImgFailed(true)}
                    style={{
                      width: '100px',
                      height: '100px',
                      borderRadius: '50%',
                      objectFit: 'cover',
                      border: '3px solid var(--accent-gold)',
                      boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                    }}
                  />
                )}
              </div>
            </ClueCard>
          )}
        </div>
      </div>

      {/* 2-stegsbekräftelse för "Ge upp" */}
      <div style={{ marginTop: 'auto', paddingTop: '6px' }}>
        {confirmingSurrender ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '8px 10px',
              borderRadius: '9px',
              background: '#fef2f2',
              border: '1px solid #fecaca',
            }}
          >
            <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#991b1b' }}>
              {isSv ? 'Visa svaret (0 p)?' : 'Reveal answer (0 p)?'}
            </span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                onClick={onSurrender}
                style={{
                  minHeight: isMobile ? '40px' : undefined,
                  padding: isMobile ? '8px 14px' : '5px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#dc2626',
                  color: '#fff',
                  fontSize: isMobile ? '0.82rem' : '0.76rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {isSv ? 'Ja, visa' : 'Yes, show'}
              </button>
              <button
                type="button"
                onClick={() => onSetConfirmingSurrender(false)}
                style={{
                  minHeight: isMobile ? '40px' : undefined,
                  padding: isMobile ? '8px 14px' : '5px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: '#fff',
                  color: 'var(--text-secondary)',
                  fontSize: isMobile ? '0.82rem' : '0.76rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {isSv ? 'Avbryt' : 'Cancel'}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onSetConfirmingSurrender(true)}
            style={{
              width: '100%',
              minHeight: isMobile ? '44px' : undefined,
              padding: isMobile ? '10px 14px' : '7px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border-color)',
              background: 'none',
              color: 'var(--text-muted)',
              fontSize: isMobile ? '0.86rem' : '0.76rem',
              fontWeight: 600,
              cursor: 'pointer',
              textAlign: 'center',
            }}
          >
            {isSv ? 'Ge upp och visa svaret' : 'Give up and show answer'}
          </button>
        )}
      </div>
    </>
  );
};
