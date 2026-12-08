import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Compass,
  Pencil,
  SlidersHorizontal,
  Trophy,
  X,
} from 'lucide-react';
import { type Person, type Tier } from '../../types/person.ts';
import {
  CENTURY_OPTIONS,
  QUICK_COUNTRY_IDS,
  extractAvailableCountries,
  filterPlayablePeople,
  toggleCentury,
  toggleCountry,
  toggleTier,
  type CountryMatchMode,
  type GameFilters,
  type LifeStatusOption,
} from '../../engine/filters.ts';
import { ModalShell } from '../common/ModalShell.tsx';

export type { GameFilters };

export type SetupModalMode = 'freeplay' | 'match';

interface GameSetupModalProps {
  isOpen: boolean;
  initialMode: SetupModalMode;
  lang: 'sv' | 'en';
  allPeople: Person[];
  filters: GameFilters;
  isMobile?: boolean;
  onApplyFreePlay: (filters: GameFilters) => void;
  onStartMatch: (filters: GameFilters) => void;
  onOpenCustomQuiz: () => void;
  onClose: () => void;
}

type DifficultyPreset = 'easy' | 'standard' | 'hard' | 'very_hard' | 'custom';

function getDifficultyPreset(tiers: Tier[]): DifficultyPreset {
  const hasE = tiers.includes('easy');
  const hasS = tiers.includes('standard');
  const hasH = tiers.includes('hard');
  const hasVH = tiers.includes('very_hard');
  if (hasE && !hasS && !hasH && !hasVH) return 'easy';
  if (hasE && hasS && !hasH && !hasVH) return 'standard';
  if (hasE && hasS && hasH && !hasVH) return 'hard';
  if (hasE && hasS && hasH && hasVH) return 'very_hard';
  return 'custom';
}

function getLifeStatusKey(statuses: LifeStatusOption[]): 'historical' | 'living' | 'both' {
  const hasH = statuses.includes('historical');
  const hasL = statuses.includes('living');
  if (hasH && hasL) return 'both';
  if (hasL) return 'living';
  return 'historical';
}

export const GameSetupModal: React.FC<GameSetupModalProps> = ({
  isOpen,
  initialMode,
  lang,
  allPeople,
  filters,
  isMobile = false,
  onApplyFreePlay,
  onStartMatch,
  onOpenCustomQuiz,
  onClose,
}) => {
  const isSv = lang === 'sv';

  const [mode, setMode] = useState<SetupModalMode>(initialMode);
  const [draft, setDraft] = useState<GameFilters>(filters);
  const [showMoreCountries, setShowMoreCountries] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Synka utkastet varje gång modalen öppnas
  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    setDraft(filters);
    setShowMoreCountries(false);
    setCountrySearch('');
    const preset = getDifficultyPreset(filters.tiers);
    setShowAdvanced(preset === 'custom' || !filters.requireBothCoords);
  }, [isOpen, initialMode, filters]);

  const availableCountries = useMemo(
    () => extractAvailableCountries(allPeople, lang, draft.countryMatchMode),
    [allPeople, lang, draft.countryMatchMode]
  );

  const candidateCount = useMemo(
    () => filterPlayablePeople(allPeople, draft).length,
    [allPeople, draft]
  );

  if (!isOpen) return null;

  const activePreset = getDifficultyPreset(draft.tiers);
  const lifeKey = getLifeStatusKey(draft.lifeStatuses);

  const handlePresetClick = (preset: 'easy' | 'standard' | 'hard' | 'very_hard') => {
    const nextTiers: Tier[] =
      preset === 'easy'
        ? ['easy']
        : preset === 'standard'
        ? ['easy', 'standard']
        : preset === 'hard'
        ? ['easy', 'standard', 'hard']
        : ['easy', 'standard', 'hard', 'very_hard'];
    setDraft((prev) => ({ ...prev, tiers: nextTiers }));
  };

  const handleLifeModeClick = (nextKey: 'historical' | 'living' | 'both') => {
    const nextStatuses: LifeStatusOption[] =
      nextKey === 'historical'
        ? ['historical']
        : nextKey === 'living'
        ? ['living']
        : ['historical', 'living'];

    setDraft((prev) => {
      const onlyLiving = nextKey === 'living';
      const nextCenturies =
        onlyLiving && prev.centuries.length > 0 && !prev.centuries.some((c) => c === '1900' || c === '2000')
          ? []
          : prev.centuries;
      return { ...prev, lifeStatuses: nextStatuses, centuries: nextCenturies };
    });
  };

  const minRequired = mode === 'match' ? 5 : 1;
  const canConfirm = candidateCount >= minRequired;

  const handleConfirm = () => {
    if (!canConfirm) return;
    if (mode === 'match') {
      onStartMatch(draft);
    } else {
      onApplyFreePlay(draft);
    }
  };

  const presetMeta = [
    {
      id: 'easy' as const,
      icon: '🌱',
      label: isSv ? 'Lätt' : 'Easy',
      sub: isSv ? 'De mest välkända ikonerna · 800 p' : 'Most famous household names · 800 p',
    },
    {
      id: 'standard' as const,
      icon: '⭐',
      label: 'Standard',
      sub: isSv ? 'Välkända ikoner & allmänbildning · upp till 1 000 p' : 'Well-known icons & general knowledge · up to 1,000 p',
    },
    {
      id: 'hard' as const,
      icon: '🔥',
      label: isSv ? 'Svår' : 'Hard',
      sub: isSv ? 'Bredare historia · upp till 1 200 p' : 'Broader history · up to 1,200 p',
    },
    {
      id: 'very_hard' as const,
      icon: '⚡',
      label: isSv ? 'Mycket svår' : 'Very Hard',
      sub: isSv ? 'Hela databasen · upp till 1 500 p' : 'Full database · up to 1,500 p',
    },
  ];

  const activePresetDescription =
    activePreset === 'custom'
      ? isSv
        ? `Anpassat urval: ${draft.tiers
            .map((t) => (t === 'easy' ? 'Lätt' : t === 'standard' ? 'Standard' : t === 'hard' ? 'Svår' : 'Mycket svår'))
            .join(' + ')}`
        : `Custom selection: ${draft.tiers
            .map((t) => (t === 'easy' ? 'Easy' : t === 'standard' ? 'Standard' : t === 'hard' ? 'Hard' : 'Very Hard'))
            .join(' + ')}`
      : presetMeta.find((p) => p.id === activePreset)?.sub ?? '';

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      zIndex={3000}
      isMobile={isMobile}
      alignBottomOnMobile
      maxWidth="500px"
      maxHeight="92vh"
      borderRadius="20px"
      backdropBg="rgba(15, 23, 42, 0.58)"
      ariaLabel={isSv ? 'Spela Livslinjen' : 'Play Livslinjen'}
    >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid var(--border-color)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <SlidersHorizontal size={18} style={{ color: 'var(--accent-blue)' }} />
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {isSv ? 'Spela Livslinjen' : 'Play Livslinjen'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isSv ? 'Stäng' : 'Close'}
            style={{
              background: isMobile ? '#f1f5f9' : 'none',
              border: 'none',
              color: 'var(--text-muted)',
              width: isMobile ? '44px' : undefined,
              height: isMobile ? '44px' : undefined,
              padding: isMobile ? 0 : '4px',
              borderRadius: '50%',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div
          style={{
            padding: '14px 20px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          {/* 1. Spelläge (Frispel / Match / Eget quiz) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr auto',
              gap: '6px',
              background: '#f1f5f9',
              padding: '4px',
              borderRadius: '11px',
            }}
          >
            <button
              type="button"
              onClick={() => setMode('freeplay')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                minHeight: isMobile ? '44px' : undefined,
                padding: '8px 10px',
                borderRadius: '8px',
                border: 'none',
                background: mode === 'freeplay' ? '#fff' : 'transparent',
                color: mode === 'freeplay' ? 'var(--accent-blue)' : 'var(--text-secondary)',
                fontWeight: mode === 'freeplay' ? 800 : 600,
                fontSize: '0.82rem',
                boxShadow: mode === 'freeplay' ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
                cursor: 'pointer',
              }}
            >
              <Compass size={15} />
              <span>{isSv ? 'Frispel' : 'Free Play'}</span>
            </button>

            <button
              type="button"
              onClick={() => setMode('match')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                minHeight: isMobile ? '44px' : undefined,
                padding: '8px 10px',
                borderRadius: '8px',
                border: 'none',
                background: mode === 'match' ? '#fff' : 'transparent',
                color: mode === 'match' ? 'var(--accent-blue)' : 'var(--text-secondary)',
                fontWeight: mode === 'match' ? 800 : 600,
                fontSize: '0.82rem',
                boxShadow: mode === 'match' ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
                cursor: 'pointer',
              }}
            >
              <Trophy size={15} style={{ color: mode === 'match' ? '#d97706' : 'currentColor' }} />
              <span>{isSv ? 'Match (5)' : 'Match (5)'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCustomQuiz();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                minHeight: isMobile ? '44px' : undefined,
                padding: '8px 11px',
                borderRadius: '8px',
                border: 'none',
                background: 'transparent',
                color: '#1e3a8a',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
              title={isSv ? 'Skapa eller spela eget quiz' : 'Create or play custom quiz'}
            >
              <Pencil size={14} />
              <span>{isSv ? 'Eget quiz' : 'Custom'}</span>
            </button>
          </div>

          {/* 2. Svårighetsgrad (Tydliga förval) */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)' }}>
                {isSv ? 'Svårighetsgrad' : 'Difficulty'}
              </label>
              {activePreset === 'custom' && (
                <span
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    padding: '1px 7px',
                    borderRadius: '999px',
                    background: '#eff6ff',
                    color: 'var(--accent-blue)',
                  }}
                >
                  {isSv ? 'Anpassad' : 'Custom'}
                </span>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: '6px' }}>
              {presetMeta.map((p) => {
                const active = activePreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handlePresetClick(p.id)}
                    style={{
                      minHeight: isMobile ? '44px' : undefined,
                      padding: '8px 8px',
                      borderRadius: '10px',
                      border: active ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
                      background: active ? '#eff6ff' : '#fff',
                      color: active ? 'var(--accent-blue)' : 'var(--text-primary)',
                      fontWeight: active ? 800 : 600,
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                    }}
                  >
                    <span>{p.icon}</span>
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '5px' }}>
              {activePresetDescription}
            </div>
          </div>

          {/* 3. Personer (Historiska / Nu levande / Båda) */}
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {isSv ? 'Personer' : 'People'}
            </label>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                border: '1px solid var(--border-color)',
                borderRadius: '10px',
                overflow: 'hidden',
                background: '#fff',
              }}
            >
              {(
                [
                  { id: 'historical' as const, label: isSv ? '🏛️ Historiska' : '🏛️ Historical' },
                  { id: 'living' as const, label: isSv ? '🌟 Nu levande' : '🌟 Living' },
                  { id: 'both' as const, label: isSv ? 'Båda' : 'Both' },
                ]
              ).map((opt, idx) => {
                const active = lifeKey === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleLifeModeClick(opt.id)}
                    style={{
                      minHeight: isMobile ? '44px' : undefined,
                      padding: '8px 6px',
                      border: 'none',
                      borderLeft: idx > 0 ? '1px solid var(--border-color)' : 'none',
                      background: active ? 'var(--accent-blue)' : '#fff',
                      color: active ? '#fff' : 'var(--text-secondary)',
                      fontWeight: active ? 800 : 600,
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Epok */}
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: '6px' }}>
              <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)' }}>
                {isSv ? 'Epok' : 'Era'}
              </label>
              {draft.centuries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, centuries: [] }))}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--accent-blue)',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  {isSv ? 'Återställ' : 'Reset'}
                </button>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: isMobile ? '7px' : '5px' }}>
              <button
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, centuries: [] }))}
                style={{
                  minHeight: isMobile ? '38px' : undefined,
                  padding: isMobile ? '7px 11px' : '5px 10px',
                  borderRadius: '8px',
                  border: draft.centuries.length === 0 ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
                  background: draft.centuries.length === 0 ? '#eff6ff' : '#fff',
                  color: draft.centuries.length === 0 ? 'var(--accent-blue)' : 'var(--text-secondary)',
                  fontWeight: 700,
                  fontSize: '0.74rem',
                  cursor: 'pointer',
                }}
              >
                {isSv ? 'Alla' : 'All'}
              </button>
              {CENTURY_OPTIONS.map((c) => {
                const active = draft.centuries.includes(c.value);
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, centuries: toggleCentury(prev.centuries, c.value) }))
                    }
                    style={{
                      minHeight: isMobile ? '38px' : undefined,
                      padding: isMobile ? '7px 11px' : '5px 9px',
                      borderRadius: '8px',
                      border: active ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
                      background: active ? '#eff6ff' : '#fff',
                      color: active ? 'var(--accent-blue)' : 'var(--text-secondary)',
                      fontWeight: 700,
                      fontSize: '0.74rem',
                      cursor: 'pointer',
                    }}
                    title={isSv ? c.label : c.labelEn}
                  >
                    {isSv ? c.shortLabel : c.shortLabelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Land (och kontextuell landkoppling endast när minst ett land är valt) */}
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: '6px' }}>
              <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)' }}>
                {isSv ? 'Land' : 'Country'}
              </label>
              {draft.countries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, countries: [] }))}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--accent-blue)',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  {isSv ? `Rensa (${draft.countries.length})` : `Clear (${draft.countries.length})`}
                </button>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: isMobile ? '7px' : '5px' }}>
              <button
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, countries: [] }))}
                style={{
                  minHeight: isMobile ? '38px' : undefined,
                  padding: isMobile ? '7px 11px' : '5px 10px',
                  borderRadius: '8px',
                  border: draft.countries.length === 0 ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
                  background: draft.countries.length === 0 ? '#eff6ff' : '#fff',
                  color: draft.countries.length === 0 ? 'var(--accent-blue)' : 'var(--text-secondary)',
                  fontWeight: 700,
                  fontSize: '0.74rem',
                  cursor: 'pointer',
                }}
              >
                🌍 {isSv ? 'Alla länder' : 'All countries'}
              </button>

              {(() => {
                const quickSet = new Set<string>(QUICK_COUNTRY_IDS);
                const displayed = availableCountries.filter(
                  (c) => quickSet.has(c.id) || draft.countries.includes(c.id)
                );
                return displayed.map((c) => {
                  const active = draft.countries.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, countries: toggleCountry(prev.countries, c.id) }))
                      }
                      style={{
                        minHeight: isMobile ? '38px' : undefined,
                        padding: isMobile ? '7px 11px' : '5px 9px',
                        borderRadius: '8px',
                        border: active ? '1.5px solid #137333' : '1px solid var(--border-color)',
                        background: active ? '#e6f4ea' : '#fff',
                        color: active ? '#137333' : 'var(--text-secondary)',
                        fontWeight: 700,
                        fontSize: '0.74rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <span>{c.flag}</span>
                      <span>{c.label}</span>
                    </button>
                  );
                });
              })()}

              <button
                type="button"
                onClick={() => setShowMoreCountries((v) => !v)}
                style={{
                  minHeight: isMobile ? '38px' : undefined,
                  padding: isMobile ? '7px 11px' : '5px 9px',
                  borderRadius: '8px',
                  border: '1px dashed var(--accent-blue)',
                  background: showMoreCountries ? '#eff6ff' : '#fff',
                  color: 'var(--accent-blue)',
                  fontWeight: 700,
                  fontSize: '0.74rem',
                  cursor: 'pointer',
                }}
              >
                {showMoreCountries
                  ? isSv
                    ? 'Dölj lista'
                    : 'Hide list'
                  : isSv
                  ? `+ Fler (${availableCountries.length})`
                  : `+ More (${availableCountries.length})`}
              </button>
            </div>

            {showMoreCountries && (
              <div
                style={{
                  marginTop: '8px',
                  padding: '8px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid var(--border-color)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <input
                  type="text"
                  value={countrySearch}
                  onChange={(e) => setCountrySearch(e.target.value)}
                  placeholder={isSv ? 'Sök land eller rike...' : 'Search country or empire...'}
                  style={{
                    width: '100%',
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color)',
                    fontSize: '0.78rem',
                    background: '#fff',
                    outline: 'none',
                  }}
                />
                <div style={{ maxHeight: '130px', overflowY: 'auto', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                  {availableCountries
                    .filter((c) => !countrySearch.trim() || c.label.toLowerCase().includes(countrySearch.toLowerCase()))
                    .map((c) => {
                      const active = draft.countries.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, countries: toggleCountry(prev.countries, c.id) }))
                          }
                          style={{
                            padding: '4px 8px',
                            borderRadius: '6px',
                            border: active ? '1.5px solid #137333' : '1px solid #e2e8f0',
                            background: active ? '#e6f4ea' : '#fff',
                            color: active ? '#137333' : 'var(--text-primary)',
                            fontWeight: active ? 700 : 600,
                            fontSize: '0.72rem',
                            cursor: 'pointer',
                          }}
                        >
                          {c.flag} {c.label} <span style={{ opacity: 0.6 }}>({c.count})</span>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Visas ENDAST när minst ett land är valt */}
            {draft.countries.length > 0 && (
              <div
                style={{
                  marginTop: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                  {isSv ? 'Koppling:' : 'Match:'}
                </span>
                {(
                  [
                    { id: 'any' as CountryMatchMode, label: isSv ? 'Alla' : 'Any' },
                    { id: 'citizenship' as CountryMatchMode, label: isSv ? 'Medborgare' : 'Citizen' },
                    { id: 'birth' as CountryMatchMode, label: isSv ? 'Född i' : 'Born in' },
                    { id: 'death' as CountryMatchMode, label: isSv ? 'Död i' : 'Died in' },
                  ]
                ).map((m) => {
                  const active = draft.countryMatchMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, countryMatchMode: m.id }))}
                      style={{
                        padding: '3px 9px',
                        borderRadius: '999px',
                        border: active ? '1.5px solid var(--accent-blue)' : '1px solid #cbd5e1',
                        background: active ? '#eff6ff' : '#fff',
                        color: active ? 'var(--accent-blue)' : 'var(--text-secondary)',
                        fontWeight: active ? 800 : 600,
                        fontSize: '0.72rem',
                        cursor: 'pointer',
                      }}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 6. Fler inställningar (hopfällbar sektion för avancerat urval & hel resa) */}
          <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              style={{
                background: 'none',
                border: 'none',
                width: '100%',
                minHeight: isMobile ? '44px' : undefined,
                padding: isMobile ? '6px 0' : '2px 0',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '0.8rem',
                fontWeight: 700,
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              {showAdvanced ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              <span>{isSv ? 'Fler inställningar' : 'More settings'}</span>
            </button>

            {showAdvanced && (
              <div
                style={{
                  marginTop: '8px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '5px' }}>
                    {isSv ? 'Anpassa enskilda svårighetsgrader:' : 'Combine individual difficulty tiers:'}
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'easy' as Tier, label: isSv ? '🌱 Lätt' : '🌱 Easy' },
                        { id: 'standard' as Tier, label: isSv ? '⭐ Standard' : '⭐ Standard' },
                        { id: 'hard' as Tier, label: isSv ? '🔥 Svår' : '🔥 Hard' },
                        { id: 'very_hard' as Tier, label: isSv ? '⚡ Mycket svår' : '⚡ Very Hard' },
                      ]
                    ).map((t) => {
                      const active = draft.tiers.includes(t.id);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, tiers: toggleTier(prev.tiers, t.id) }))
                          }
                          style={{
                            padding: '5px 10px',
                            borderRadius: '7px',
                            border: active ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
                            background: active ? '#eff6ff' : '#fff',
                            color: active ? 'var(--accent-blue)' : 'var(--text-secondary)',
                            fontWeight: 700,
                            fontSize: '0.74rem',
                            cursor: 'pointer',
                          }}
                        >
                          {active ? '✓ ' : ''}
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={draft.requireBothCoords}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, requireBothCoords: e.target.checked }))
                    }
                  />
                  <span>
                    {isSv
                      ? 'Kräv både födelse- och dödsort på kartan (hel resa)'
                      : 'Require both birth and death coordinates on map'}
                  </span>
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Footer CTA */}
        <div
          style={{
            padding: isMobile ? '12px 20px calc(16px + env(safe-area-inset-bottom, 0px))' : '12px 20px 16px',
            borderTop: '1px solid var(--border-color)',
            background: '#fcfaf6',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {!canConfirm && (
            <div style={{ fontSize: '0.76rem', color: '#b91c1c', fontWeight: 700, textAlign: 'center' }}>
              {mode === 'match'
                ? isSv
                  ? `Endast ${candidateCount} matchar – minst 5 krävs för en match.`
                  : `Only ${candidateCount} match – at least 5 needed for a match.`
                : isSv
                ? 'Inga personer matchar dina filter. Bredda dina val.'
                : 'No people match your filters. Broaden your selection.'}
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                flex: 1,
                minHeight: isMobile ? '46px' : undefined,
                padding: '10px',
                borderRadius: '10px',
                border: '1px solid var(--border-color)',
                background: '#fff',
                color: 'var(--text-secondary)',
                fontWeight: 700,
                fontSize: '0.84rem',
                cursor: 'pointer',
              }}
            >
              {isSv ? 'Avbryt' : 'Cancel'}
            </button>

            <button
              type="button"
              disabled={!canConfirm}
              onClick={handleConfirm}
              style={{
                flex: 2,
                minHeight: isMobile ? '46px' : undefined,
                padding: '10px 14px',
                borderRadius: '10px',
                border: 'none',
                background: canConfirm ? 'linear-gradient(135deg, #1e3a8a, #2563eb)' : '#cbd5e1',
                color: '#fff',
                fontWeight: 800,
                fontSize: '0.88rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                cursor: canConfirm ? 'pointer' : 'not-allowed',
                boxShadow: canConfirm ? '0 4px 12px rgba(37, 99, 235, 0.3)' : 'none',
              }}
            >
              {mode === 'match' ? (
                <>
                  <Trophy size={15} style={{ color: '#fbbf24' }} />
                  <span>
                    {isSv ? `Starta match (5 av ${candidateCount})` : `Start match (5 of ${candidateCount})`}
                  </span>
                </>
              ) : (
                <>
                  <Compass size={15} />
                  <span>
                    {isSv ? `Tillämpa (${candidateCount} st)` : `Apply (${candidateCount})`}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </ModalShell>
  );
};
