import React, { useMemo } from 'react';
import { loc, QUIZ_CATEGORIES, type Person } from '../types/person.ts';
import { formatDate, findContemporaries } from '../engine/clues.ts';
import { X, Calendar, MapPin, Globe, ExternalLink, Users, User } from 'lucide-react';
import { ModalShell } from './common/ModalShell.tsx';
import { useIsMobile } from '../hooks/useMediaQuery.ts';

interface PersonModalProps {
  person: Person | null;
  allPeople: Person[];
  lang: 'sv' | 'en';
  onClose: () => void;
  onPlayGeoGuesser?: (person: Person) => void;
}

export const PersonModal: React.FC<PersonModalProps> = ({
  person,
  allPeople,
  lang,
  onClose,
  onPlayGeoGuesser,
}) => {
  const isMobile = useIsMobile();
  const contemporaries = useMemo(
    () => (person ? findContemporaries(person, allPeople, 3, lang) : []),
    [person, allPeople, lang]
  );

  if (!person) return null;
  const isSv = lang === 'sv';

  const name = loc(person.name, lang, isSv ? 'Okänd' : 'Unknown');
  const desc = loc(person.description, lang);

  const birthPlace = loc(person.birthPlace?.name, lang);
  const birthCountry = loc(person.birthPlace?.country?.name, lang);
  const deathPlace = loc(person.deathPlace?.name, lang);
  const deathCountry = loc(person.deathPlace?.country?.name, lang);
  const occupations = person.occupations.map((o) => loc(o.name, lang)).filter(Boolean);
  const citizenship = person.citizenship.map((c) => loc(c.name, lang)).filter(Boolean);
  const works = person.notableWorks.map((w) => loc(w.name, lang)).filter(Boolean);
  const causes = person.causeOfDeath.map((c) => loc(c.name, lang)).filter(Boolean);
  const manners = person.mannerOfDeath.map((m) => loc(m.name, lang)).filter(Boolean);

  const wikiLang = person.wiki[lang] ? lang : (person.wiki.sv ? 'sv' : 'en');
  const wikiTitle = person.wiki[wikiLang];
  const wikiUrl = wikiTitle
    ? `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(wikiTitle.replace(/ /g, '_'))}`
    : `https://www.wikidata.org/wiki/${person.id}`;

  return (
    <ModalShell
      isOpen={!!person}
      onClose={onClose}
      zIndex={2600}
      isMobile={isMobile}
      alignBottomOnMobile
      maxWidth="750px"
      maxHeight="90vh"
      borderRadius="16px"
      backdropBg="rgba(20, 16, 12, 0.72)"
      ariaLabel={name}
      contentStyle={{
        background: 'var(--bg-card)',
        overflowY: isMobile ? 'hidden' : 'auto',
        border: '1px solid var(--border-color)',
        boxShadow: 'var(--shadow-lg)',
      }}
    >
      {isMobile ? (
        <>
          {/* Klistrig mobilheader med stängknapp som alltid är nåbar */}
          <div
            style={{
              padding: '6px 12px 10px 16px',
              borderBottom: '1px solid var(--border-color)',
              background: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexShrink: 0,
            }}
          >
            <h2
              style={{
                margin: 0,
                fontSize: '1.08rem',
                fontWeight: 800,
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {name}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={isSv ? 'Stäng' : 'Close'}
              style={{
                width: '44px',
                height: '44px',
                flexShrink: 0,
                borderRadius: '50%',
                border: 'none',
                background: '#f1f5f9',
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={20} />
            </button>
          </div>

          <div
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              WebkitOverflowScrolling: 'touch',
              paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
            }}
          >
            {/* Balanserad mobil-hero utan tom yta */}
            <div
              style={{
                padding: '14px 16px',
                background: 'var(--bg-subtle)',
                borderBottom: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
                {person.image?.thumb ? (
                  <img
                    src={person.image.thumb}
                    alt={name}
                    style={{
                      width: '88px',
                      height: '88px',
                      borderRadius: '14px',
                      objectFit: 'cover',
                      objectPosition: 'center 20%',
                      flexShrink: 0,
                      border: '2px solid #fff',
                      boxShadow: 'var(--shadow-sm)',
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: '88px',
                      height: '88px',
                      borderRadius: '14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: '#e0d6c4',
                      color: '#8c7b68',
                      flexShrink: 0,
                    }}
                  >
                    <User size={40} />
                  </div>
                )}

                <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                    <span
                      className={`badge ${
                        person.tier === 'easy'
                          ? 'badge-easy'
                          : person.tier === 'standard'
                          ? 'badge-guess'
                          : person.tier === 'hard'
                          ? 'badge-med'
                          : 'badge-ref'
                      }`}
                    >
                      {person.tier === 'easy'
                        ? (isSv ? '🌱 Lätt' : '🌱 Easy')
                        : person.tier === 'standard'
                        ? '⭐ Standard'
                        : person.tier === 'hard'
                        ? (isSv ? '🔥 Svår' : '🔥 Hard')
                        : (isSv ? '⚡ Mycket svår' : '⚡ Very Hard')}
                    </span>
                    {person.swedish && <span className="badge badge-swedish">🇸🇪 {isSv ? 'Sverige' : 'Sweden'}</span>}
                    <span className="badge badge-ref">
                      <Globe size={11} /> {person.sitelinks}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.84rem', flexWrap: 'wrap' }}>
                    <Calendar size={14} style={{ color: 'var(--accent-gold-dark)', flexShrink: 0 }} />
                    <span>
                      <strong>{formatDate(person.birthDate, lang)}</strong> – <strong>{formatDate(person.deathDate, lang)}</strong>
                      {person.deathDate && (
                        <span style={{ color: 'var(--text-muted)', marginLeft: '5px' }}>
                          ({person.deathDate.year - person.birthDate.year} {isSv ? 'år' : 'yr'})
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {desc && (
                <p className="quote-font" style={{ fontSize: '0.96rem', color: 'var(--text-secondary)', fontStyle: 'italic', margin: 0 }}>
                  "{desc}"
                </p>
              )}

              {person.categories && person.categories.length > 0 && (
                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                  {person.categories.map((cat) => {
                    const info = QUIZ_CATEGORIES[cat] || QUIZ_CATEGORIES.other;
                    return (
                      <span key={cat} className="badge" style={{ background: '#e0f2fe', color: '#0369a1', fontWeight: 700 }}>
                        {info.icon} {info[lang] || info.sv}
                      </span>
                    );
                  })}
                </div>
              )}

              {onPlayGeoGuesser && (person.birthPlace?.coord || person.deathPlace?.coord) && (
                <button
                  type="button"
                  onClick={() => {
                    onPlayGeoGuesser(person);
                    onClose();
                  }}
                  style={{
                    width: '100%',
                    minHeight: '46px',
                    padding: '10px 14px',
                    borderRadius: '11px',
                    border: '1px solid var(--border-focus)',
                    background: 'var(--accent-gold)',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: '0.88rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                    boxShadow: 'var(--shadow-sm)',
                  }}
                >
                  <MapPin size={16} />
                  {isSv ? 'Spela som gåta i GeoGuesser 🌍' : 'Play in GeoGuesser 🌍'}
                </button>
              )}
            </div>

            <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: '12px',
                  background: '#fdfbf7',
                  padding: '12px',
                  borderRadius: '12px',
                  border: '1px solid var(--border-color)',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                    {isSv ? 'Födelseort' : 'Place of birth'}
                  </div>
                  <div style={{ fontWeight: 600, fontSize: '0.86rem', marginTop: '2px' }}>
                    {birthPlace || (isSv ? 'Ej angivet' : 'Unknown')}
                    {birthCountry && ` (${birthCountry})`}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                    {isSv ? 'Dödsort' : 'Place of death'}
                  </div>
                  <div style={{ fontWeight: 600, fontSize: '0.86rem', marginTop: '2px' }}>
                    {deathPlace || (isSv ? 'Ej angivet' : 'Unknown')}
                    {deathCountry && ` (${deathCountry})`}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                    {isSv ? 'Medborgarskap' : 'Citizenship'}
                  </div>
                  <div style={{ fontWeight: 600, fontSize: '0.86rem', marginTop: '2px' }}>
                    {citizenship.join(', ') || (isSv ? 'Ej angivet' : 'Unknown')}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                    {isSv ? 'Dödsorsak' : 'Cause of death'}
                  </div>
                  <div style={{ fontWeight: 600, fontSize: '0.86rem', marginTop: '2px' }}>
                    {[...causes, ...manners].join(', ') || (isSv ? 'Ej angiven' : 'Unspecified')}
                  </div>
                </div>
              </div>

              {(occupations.length > 0 || works.length > 0) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {occupations.length > 0 && (
                    <div>
                      <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '5px' }}>
                        {isSv ? 'YRKESTITLAR & VERKSAMHET' : 'OCCUPATIONS'}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {occupations.map((occ, i) => (
                          <span key={i} style={{ background: 'var(--tag-bg)', padding: '4px 9px', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 600 }}>
                            {occ}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {works.length > 0 && (
                    <div>
                      <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '5px' }}>
                        {isSv ? 'KÄNDA VERK / BEDRIFTER' : 'NOTABLE WORKS'}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {works.map((w, i) => (
                          <span key={i} style={{ background: '#f5ecd7', color: '#7a5a1e', border: '1px solid #ebd9b5', padding: '4px 9px', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 600 }}>
                            {w}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {contemporaries.length > 0 && (
                <div style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-color)', borderRadius: '12px', padding: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '0.86rem', color: 'var(--accent-gold-dark)', marginBottom: '8px' }}>
                    <Users size={15} />
                    <span>{isSv ? 'Samtida kända personer:' : 'Famous Contemporaries:'}</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {contemporaries.map((c, idx) => (
                      <div key={c.person.id || idx} style={{ display: 'flex', gap: '8px', fontSize: '0.83rem', background: '#fff', padding: '8px 10px', borderRadius: '8px', border: '1px solid #e5dac6' }}>
                        <span style={{ color: 'var(--accent-blue)', fontWeight: 700 }}>⏳</span>
                        <div style={{ flex: 1, color: 'var(--text-primary)' }}>{c.relationship}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '10px', borderTop: '1px solid var(--border-color)' }}>
                {person.image?.license && (
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    {isSv ? 'Bild:' : 'Image:'} {person.image.license} {person.image.artist && `• ${person.image.artist}`}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '8px' }}>
                  <a
                    href={`https://www.wikidata.org/wiki/${person.id}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      flex: 1,
                      minHeight: '44px',
                      padding: '8px 12px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color)',
                      background: '#f8fafc',
                      color: 'var(--accent-blue)',
                      textDecoration: 'none',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                    }}
                  >
                    Wikidata <ExternalLink size={13} />
                  </a>
                  <a
                    href={wikiUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      flex: 1,
                      minHeight: '44px',
                      padding: '8px 12px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color)',
                      background: '#f8fafc',
                      color: 'var(--accent-blue)',
                      textDecoration: 'none',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                    }}
                  >
                    Wikipedia <ExternalLink size={13} />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
        {/* Header med bild och titel */}
        <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', borderBottom: '1px solid var(--border-color)' }}>
          <button
            onClick={onClose}
            style={{
              position: 'absolute',
              top: '12px',
              right: '12px',
              background: 'rgba(255, 255, 255, 0.9)',
              border: '1px solid var(--border-color)',
              borderRadius: '50%',
              width: '36px',
              height: '36px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 10,
              color: 'var(--text-primary)',
            }}
          >
            <X size={18} />
          </button>

          <div style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', background: 'var(--bg-subtle)' }}>
            {person.image?.thumb ? (
              <div style={{ width: '220px', height: '220px', flexShrink: 0, overflow: 'hidden', background: '#333' }}>
                <img
                  src={person.image.thumb}
                  alt={name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top center' }}
                />
              </div>
            ) : (
              <div
                style={{
                  width: '160px',
                  height: '160px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: '#e0d6c4',
                  color: '#8c7b68',
                }}
              >
                <User size={64} />
              </div>
            )}

            <div style={{ padding: '1.25rem', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <div style={{ display: 'flex', gap: '6px', marginBottom: '0.4rem', flexWrap: 'wrap' }}>
                <span
                  className={`badge ${
                    person.tier === 'easy'
                      ? 'badge-easy'
                      : person.tier === 'standard'
                      ? 'badge-guess'
                      : person.tier === 'hard'
                      ? 'badge-med'
                      : 'badge-ref'
                  }`}
                >
                  {person.tier === 'easy'
                    ? (isSv ? '🌱 Lätt (Välkänd ikon)' : '🌱 Easy (Household icon)')
                    : person.tier === 'standard'
                    ? (isSv ? '⭐ Standard (Allmänbildning)' : '⭐ Standard (General knowledge)')
                    : person.tier === 'hard'
                    ? (isSv ? '🔥 Svår (Bredare historia)' : '🔥 Hard (Broader history)')
                    : (isSv ? '⚡ Mycket svår (Fördjupning & Nisch)' : '⚡ Very Hard (In-depth & Niche)')}
                </span>
                {person.categories && person.categories.map((cat) => {
                  const info = QUIZ_CATEGORIES[cat] || QUIZ_CATEGORIES.other;
                  return (
                    <span key={cat} className="badge" style={{ background: '#e0f2fe', color: '#0369a1', fontWeight: 700 }}>
                      {info.icon} {info[lang] || info.sv}
                    </span>
                  );
                })}
                {person.swedish && <span className="badge badge-swedish">🇸🇪 {isSv ? 'Svensk koppling' : 'Swedish connection'}</span>}
                <span className="badge badge-ref">
                  <Globe size={11} /> {person.sitelinks} {isSv ? 'Wikipedia-språk' : 'Wikipedia languages'}
                </span>
              </div>

              <h2 style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.15 }}>
                {name}
              </h2>
              {desc && (
                <p className="quote-font" style={{ fontSize: '1rem', color: 'var(--text-secondary)', fontStyle: 'italic', marginTop: '0.2rem' }}>
                  "{desc}"
                </p>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '0.6rem', fontSize: '0.85rem' }}>
                <Calendar size={15} style={{ color: 'var(--accent-gold-dark)' }} />
                <span>
                  <strong>{formatDate(person.birthDate, lang)}</strong> – <strong>{formatDate(person.deathDate, lang)}</strong>
                  {person.deathDate && (
                    <span style={{ color: 'var(--text-muted)', marginLeft: '6px' }}>
                      ({isSv ? `blev ${person.deathDate.year - person.birthDate.year} år` : `aged ${person.deathDate.year - person.birthDate.year}`})
                    </span>
                  )}
                </span>
              </div>

              {onPlayGeoGuesser && (person.birthPlace?.coord || person.deathPlace?.coord) && (
                <button
                  onClick={() => {
                    onPlayGeoGuesser(person);
                    onClose();
                  }}
                  style={{
                    alignSelf: 'flex-start',
                    marginTop: '0.75rem',
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-focus)',
                    background: 'var(--accent-gold)',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: 'var(--shadow-sm)',
                  }}
                >
                  <MapPin size={14} />
                  {isSv ? 'Spela som gåta i GeoGuesser 🌍' : 'Play in GeoGuesser 🌍'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Detalj-sektioner */}
        <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Fakta-grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '1rem',
              background: '#fdfbf7',
              padding: '1rem',
              borderRadius: '10px',
              border: '1px solid var(--border-color)',
            }}
          >
            <div>
              <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                {isSv ? 'Födelseort' : 'Place of birth'}
              </div>
              <div style={{ fontWeight: 600, marginTop: '2px' }}>
                {birthPlace || (isSv ? 'Ej angivet' : 'Unknown')}
                {birthCountry && ` (${birthCountry})`}
              </div>
              {person.birthPlace?.coord && (
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  {person.birthPlace.coord[0].toFixed(3)}°, {person.birthPlace.coord[1].toFixed(3)}°
                </div>
              )}
            </div>

            <div>
              <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                {isSv ? 'Dödsort' : 'Place of death'}
              </div>
              <div style={{ fontWeight: 600, marginTop: '2px' }}>
                {deathPlace || (isSv ? 'Ej angivet' : 'Unknown')}
                {deathCountry && ` (${deathCountry})`}
              </div>
              {person.deathPlace?.coord && (
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  {person.deathPlace.coord[0].toFixed(3)}°, {person.deathPlace.coord[1].toFixed(3)}°
                </div>
              )}
            </div>

            <div>
              <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                {isSv ? 'Medborgarskap / Land' : 'Citizenship'}
              </div>
              <div style={{ fontWeight: 600, marginTop: '2px' }}>
                {citizenship.join(', ') || (isSv ? 'Ej angivet' : 'Unknown')}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                {isSv ? 'Dödsorsak / Sätt' : 'Cause of death'}
              </div>
              <div style={{ fontWeight: 600, marginTop: '2px' }}>
                {[...causes, ...manners].join(', ') || (isSv ? 'Naturlig / ej angiven' : 'Unspecified')}
              </div>
            </div>
          </div>

          {/* Yrken & Verk */}
          {(occupations.length > 0 || works.length > 0) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {occupations.length > 0 && (
                <div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '4px' }}>
                    {isSv ? 'YRKESTITLAR & VERKSAMHET' : 'OCCUPATIONS'}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {occupations.map((occ, i) => (
                      <span key={i} style={{ background: 'var(--tag-bg)', padding: '3px 8px', borderRadius: '5px', fontSize: '0.8rem', fontWeight: 600 }}>
                        {occ}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {works.length > 0 && (
                <div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '4px' }}>
                    {isSv ? 'KÄNDA VERK / BEDRIFTER' : 'NOTABLE WORKS'}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {works.map((w, i) => (
                      <span key={i} style={{ background: '#f5ecd7', color: '#7a5a1e', border: '1px solid #ebd9b5', padding: '3px 8px', borderRadius: '5px', fontSize: '0.8rem', fontWeight: 600 }}>
                        {w}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Samtida kända personer (Tidskompisar) */}
          {contemporaries.length > 0 && (
            <div style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: 'var(--accent-gold-dark)', marginBottom: '0.6rem' }}>
                <Users size={16} />
                <span>{isSv ? 'Samtida kända personer (Tidskompisar):' : 'Famous Contemporaries:'}</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {contemporaries.map((c, idx) => (
                  <div key={c.person.id || idx} style={{ display: 'flex', gap: '10px', fontSize: '0.85rem', background: '#fff', padding: '8px 12px', borderRadius: '6px', border: '1px solid #e5dac6' }}>
                    <span style={{ color: 'var(--accent-blue)', fontWeight: 700 }}>⏳</span>
                    <div style={{ flex: 1, color: 'var(--text-primary)' }}>{c.relationship}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bildlicens & Externa länkar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.75rem', borderTop: '1px solid var(--border-color)', fontSize: '0.78rem', color: 'var(--text-muted)', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              {person.image?.license && (
                <span>
                  {isSv ? 'Bild:' : 'Image:'} {person.image.license} {person.image.artist && `• ${person.image.artist}`}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: '12px' }}>
              <a
                href={`https://www.wikidata.org/wiki/${person.id}`}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--accent-blue)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '3px' }}
              >
                Wikidata ({person.id}) <ExternalLink size={12} />
              </a>
              <a
                href={wikiUrl}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--accent-blue)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '3px' }}
              >
                Wikipedia <ExternalLink size={12} />
              </a>
            </div>
          </div>
        </div>
        </>
      )}
    </ModalShell>
  );
};
