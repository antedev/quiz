import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { loc, type Person } from '../types/person.ts';
import { ModalShell } from './common/ModalShell.tsx';

export interface HistoricPreset {
  year: number;
  label: string;
  labelEn: string;
}

export type TimelineFilterMode = 'alive_and_nearby' | 'only_alive' | 'all';

interface MobileTimelineViewProps {
  lang: 'sv' | 'en';
  selectedYear: number;
  minYear: number;
  maxYear: number;
  currentYear: number;
  aliveCount: number;
  isPlaying: boolean;
  onlySwedish: boolean;
  onlyGuessTier: boolean;
  filterMode: TimelineFilterMode;
  search: string;
  filteredPeople: Person[];
  firstLivingIndex: number;
  presets: HistoricPreset[];
  onSelectYear: (year: number) => void;
  onSetYearDirect: (year: number) => void;
  onTogglePlay: () => void;
  onSetOnlySwedish: (v: boolean) => void;
  onSetOnlyGuessTier: (v: boolean) => void;
  onSetFilterMode: (mode: TimelineFilterMode) => void;
  onSetSearch: (q: string) => void;
  onInspect: (person: Person) => void;
}

const MOBILE_ROW_HEIGHT = 80;
const MOBILE_BUFFER_ROWS = 12;

function formatYearShort(year: number, isSv: boolean): string {
  return year < 0 ? `${Math.abs(year)} ${isSv ? 'f.Kr.' : 'BC'}` : String(year);
}

/**
 * Mobilanpassad tidslinje med interaktiv årsskrubber och vertikal lista av proportionella livslinjer.
 */
export const MobileTimelineView: React.FC<MobileTimelineViewProps> = ({
  lang,
  selectedYear,
  minYear,
  maxYear,
  currentYear,
  aliveCount,
  isPlaying,
  onlySwedish,
  onlyGuessTier,
  filterMode,
  search,
  filteredPeople,
  firstLivingIndex,
  presets,
  onSelectYear,
  onSetYearDirect,
  onTogglePlay,
  onSetOnlySwedish,
  onSetOnlyGuessTier,
  onSetFilterMode,
  onSetSearch,
  onInspect,
}) => {
  const isSv = lang === 'sv';
  const listRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(500);
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  const hasCustomFilters =
    onlySwedish || !onlyGuessTier || filterMode !== 'alive_and_nearby' || search.trim().length > 0;

  useEffect(() => {
    const updateHeight = () => {
      if (listRef.current) {
        setViewportHeight(listRef.current.clientHeight);
      }
    };
    updateHeight();
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, []);

  const jumpToFirstLiving = (smooth = true) => {
    const el = listRef.current;
    if (!el) return;
    const targetTop = firstLivingIndex >= 0 ? Math.max(0, firstLivingIndex * MOBILE_ROW_HEIGHT - 8) : 0;
    el.scrollTo({ top: targetTop, behavior: smooth ? 'smooth' : 'auto' });
  };

  const handleStepOrPreset = (year: number) => {
    onSelectYear(year);
    setTimeout(() => jumpToFirstLiving(true), 20);
  };

  const totalRows = filteredPeople.length;
  const startRow = Math.max(0, Math.floor(scrollTop / MOBILE_ROW_HEIGHT) - MOBILE_BUFFER_ROWS);
  const endRow = Math.min(totalRows, Math.ceil((scrollTop + viewportHeight) / MOBILE_ROW_HEIGHT) + MOBILE_BUFFER_ROWS);
  const visibleRows = filteredPeople.slice(startRow, endRow);

  const windowHalf = 75;
  const windowStart = selectedYear - windowHalf;
  const windowSpan = windowHalf * 2;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minHeight: 0,
        width: '100%',
        overflow: 'hidden',
        background: 'var(--bg-primary)',
      }}
    >
      {/* Kompakt klistrig toppkontroll med årsskrubber */}
      <div
        style={{
          flexShrink: 0,
          background: '#fff',
          borderBottom: '1px solid var(--border-color)',
          padding: '10px 12px 8px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        {/* Rad 1: Play + Årtal + Filter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? (isSv ? 'Pausa' : 'Pause') : isSv ? 'Spela framåt' : 'Play forward'}
            style={{
              width: '42px',
              height: '42px',
              flexShrink: 0,
              borderRadius: '50%',
              background: isPlaying ? '#9b2c2c' : '#c59b27',
              color: '#fff',
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.16)',
            }}
          >
            {isPlaying ? <Pause size={17} /> : <Play size={17} style={{ marginLeft: '2px' }} />}
          </button>

          <div style={{ flex: 1, minWidth: 0, textAlign: 'center' }}>
            <div
              className="serif-font"
              style={{
                fontSize: '1.42rem',
                fontWeight: 900,
                color: 'var(--text-primary)',
                lineHeight: 1.1,
                letterSpacing: '0.03em',
              }}
            >
              {selectedYear < 0
                ? `${Math.abs(selectedYear)} ${isSv ? 'f.Kr.' : 'BC'}`
                : `${isSv ? 'År' : 'Year'} ${selectedYear}`}
            </div>
            <div style={{ fontSize: '0.75rem', color: '#1E3A5F', fontWeight: 700, marginTop: '2px' }}>
              {aliveCount} {isSv ? 'personer levde då' : 'people alive'}
            </div>
          </div>

          <button
            type="button"
            aria-label={isSv ? 'Filter & teckenförklaring' : 'Filters & legend'}
            onClick={() => setIsFilterOpen(true)}
            style={{
              position: 'relative',
              width: '42px',
              height: '42px',
              flexShrink: 0,
              borderRadius: '11px',
              border: hasCustomFilters ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
              background: hasCustomFilters ? '#eff6ff' : '#f8fafc',
              color: hasCustomFilters ? 'var(--accent-blue)' : 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <SlidersHorizontal size={18} />
            {hasCustomFilters && (
              <span
                style={{
                  position: 'absolute',
                  top: '5px',
                  right: '5px',
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: 'var(--accent-blue)',
                }}
              />
            )}
          </button>
        </div>

        {/* Rad 2: Skrubber med -10 / -1 / reglage / +1 / +10 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
          <button
            type="button"
            onClick={() => handleStepOrPreset(Math.max(minYear, selectedYear - 10))}
            style={{
              minWidth: '38px',
              height: '38px',
              padding: '0 6px',
              borderRadius: '9px',
              border: '1px solid var(--border-color)',
              background: '#fff',
              fontSize: '0.76rem',
              fontWeight: 700,
              color: 'var(--text-primary)',
              flexShrink: 0,
            }}
          >
            -10
          </button>
          <button
            type="button"
            aria-label={isSv ? 'Föregående år' : 'Previous year'}
            onClick={() => handleStepOrPreset(Math.max(minYear, selectedYear - 1))}
            style={{
              width: '36px',
              height: '38px',
              borderRadius: '9px',
              border: '1px solid var(--border-color)',
              background: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <ChevronLeft size={16} />
          </button>

          <input
            type="range"
            aria-label={isSv ? 'Välj årtal' : 'Select year'}
            min={minYear}
            max={maxYear}
            value={selectedYear}
            onChange={(e) => onSetYearDirect(Number(e.target.value))}
            onPointerUp={() => jumpToFirstLiving(true)}
            style={{
              flex: 1,
              minWidth: 0,
              height: '32px',
              accentColor: '#1E3A5F',
              cursor: 'pointer',
            }}
          />

          <button
            type="button"
            aria-label={isSv ? 'Nästa år' : 'Next year'}
            onClick={() => handleStepOrPreset(Math.min(maxYear, selectedYear + 1))}
            style={{
              width: '36px',
              height: '38px',
              borderRadius: '9px',
              border: '1px solid var(--border-color)',
              background: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            onClick={() => handleStepOrPreset(Math.min(maxYear, selectedYear + 10))}
            style={{
              minWidth: '38px',
              height: '38px',
              padding: '0 6px',
              borderRadius: '9px',
              border: '1px solid var(--border-color)',
              background: '#fff',
              fontSize: '0.76rem',
              fontWeight: 700,
              color: 'var(--text-primary)',
              flexShrink: 0,
            }}
          >
            +10
          </button>
        </div>

        {/* Rad 3: Horisontella epok-chips */}
        <div
          style={{
            display: 'flex',
            gap: '6px',
            overflowX: 'auto',
            alignItems: 'center',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {presets.map((p) => {
            const active = selectedYear === p.year;
            return (
              <button
                key={p.year}
                type="button"
                onClick={() => handleStepOrPreset(p.year)}
                style={{
                  minHeight: '36px',
                  padding: '5px 12px',
                  borderRadius: '999px',
                  background: active ? '#1E3A5F' : 'var(--bg-subtle)',
                  color: active ? '#fff' : 'var(--text-primary)',
                  border: active ? '1px solid #1E3A5F' : '1px solid var(--border-color)',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {isSv ? p.label : p.labelEn}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1D vertikal virtualiserad lista med proportionella livslinjer */}
      <div
        ref={listRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
          WebkitOverflowScrolling: 'touch',
          position: 'relative',
        }}
      >
        {filteredPeople.length === 0 ? (
          <div style={{ padding: '3rem 1.25rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            {isSv
              ? 'Inga personer matchar dina filter för detta år.'
              : 'No people match your filters for this year.'}
          </div>
        ) : (
          <div style={{ height: `${totalRows * MOBILE_ROW_HEIGHT + 16}px`, position: 'relative' }}>
            {visibleRows.map((p, offsetIdx) => {
              const rowIndex = startRow + offsetIdx;
              const birth = p.birthDate.year;
              const death = p.deathDate?.year ?? currentYear;
              const isAlive = birth <= selectedYear && death >= selectedYear;
              const isDeadBefore = death < selectedYear;

              let barColor = '#1E3A5F';
              let statusBg = '#dbeafe';
              let statusColor = '#1e3a8a';
              let statusText = `${selectedYear - birth} ${isSv ? 'år' : 'yr'}`;

              if (isDeadBefore) {
                barColor = '#96614F';
                statusBg = '#f5ebe8';
                statusColor = '#7c4334';
                statusText = isSv ? `Död -${selectedYear - death} år` : `Died ${selectedYear - death}y ago`;
              } else if (!isAlive) {
                barColor = '#635374';
                statusBg = '#f1eef5';
                statusColor = '#4c3d5c';
                statusText = isSv ? `Om +${birth - selectedYear} år` : `In +${birth - selectedYear}y`;
              }

              const startPct = Math.max(0, Math.min(100, ((birth - windowStart) / windowSpan) * 100));
              const endPct = Math.max(0, Math.min(100, ((death - windowStart) / windowSpan) * 100));
              const barWidthPct = Math.max(3, endPct - startPct);

              const name = loc(p.name, lang, isSv ? 'Okänd' : 'Unknown');

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onInspect(p)}
                  style={{
                    position: 'absolute',
                    top: `${8 + rowIndex * MOBILE_ROW_HEIGHT}px`,
                    left: '10px',
                    right: '10px',
                    width: 'calc(100% - 20px)',
                    height: '72px',
                    padding: '8px 10px',
                    borderRadius: '12px',
                    background: isAlive ? '#f0f7ff' : '#fff',
                    border: isAlive ? '1.5px solid #93c5fd' : '1px solid var(--border-color)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    textAlign: 'left',
                    boxShadow: isAlive ? '0 2px 8px rgba(30, 58, 95, 0.08)' : 'none',
                  }}
                >
                  {p.image?.thumb ? (
                    <img
                      src={p.image.thumb}
                      alt=""
                      loading="lazy"
                      style={{
                        width: '42px',
                        height: '42px',
                        borderRadius: '50%',
                        objectFit: 'cover',
                        objectPosition: 'center 20%',
                        border: `2px solid ${barColor}`,
                        flexShrink: 0,
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '42px',
                        height: '42px',
                        borderRadius: '50%',
                        background: '#e2d8c7',
                        border: `2px solid ${barColor}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '1rem',
                        flexShrink: 0,
                      }}
                    >
                      👤
                    </div>
                  )}

                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, flex: 1 }}>
                        <span
                          style={{
                            fontWeight: isAlive ? 800 : 700,
                            fontSize: '0.88rem',
                            color: isAlive ? '#1E3A5F' : 'var(--text-primary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {name}
                        </span>
                        {p.swedish && <span style={{ fontSize: '0.72rem', flexShrink: 0 }}>🇸🇪</span>}
                      </div>

                      <span
                        style={{
                          flexShrink: 0,
                          fontSize: '0.7rem',
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: '999px',
                          background: statusBg,
                          color: statusColor,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {statusText}
                      </span>
                    </div>

                    {/* Proportionell livslinjerep inom ±75 år runt valt år */}
                    <div
                      style={{
                        position: 'relative',
                        height: '15px',
                        borderRadius: '999px',
                        background: '#f1ede4',
                        overflow: 'hidden',
                        display: 'flex',
                        alignItems: 'center',
                      }}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          left: `${startPct}%`,
                          width: `${barWidthPct}%`,
                          top: '2px',
                          bottom: '2px',
                          borderRadius: '999px',
                          background: barColor,
                          opacity: isAlive ? 0.92 : 0.7,
                        }}
                      />
                      {/* Röd tidsnål i mitten (selectedYear) */}
                      <div
                        style={{
                          position: 'absolute',
                          left: '50%',
                          top: 0,
                          bottom: 0,
                          width: '2px',
                          background: '#b91c1c',
                          transform: 'translateX(-50%)',
                          zIndex: 2,
                        }}
                      />
                      <span
                        style={{
                          position: 'relative',
                          zIndex: 3,
                          marginLeft: '7px',
                          fontSize: '0.66rem',
                          fontWeight: 700,
                          color: startPct < 15 && barWidthPct > 28 ? '#fff' : '#334155',
                          textShadow: startPct < 15 && barWidthPct > 28 ? '0 1px 2px rgba(0,0,0,0.45)' : 'none',
                        }}
                      >
                        {formatYearShort(birth, isSv)}–{p.deathDate ? formatYearShort(death, isSv) : isSv ? 'nu' : 'now'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Filter & Färgkoder bottom sheet */}
      <ModalShell
        isOpen={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        isMobile
        alignBottomOnMobile
        zIndex={3000}
        ariaLabel={isSv ? 'Tidslinjefilter' : 'Timeline filters'}
      >
        <div
          style={{
            padding: '8px 16px 12px',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
            {isSv ? 'Tidslinjefilter & Färger' : 'Timeline Filters & Key'}
          </h3>
          <button
            type="button"
            aria-label={isSv ? 'Stäng' : 'Close'}
            onClick={() => setIsFilterOpen(false)}
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '50%',
              border: 'none',
              background: '#f1f5f9',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ padding: '14px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Sök person på tidslinjen */}
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {isSv ? 'Sök namn eller yrke' : 'Search name or role'}
            </label>
            <div style={{ position: 'relative' }}>
              <Search
                size={16}
                style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => onSetSearch(e.target.value)}
                placeholder={isSv ? 'T.ex. Da Vinci, författare...' : 'E.g. Da Vinci, writer...'}
                style={{
                  width: '100%',
                  minHeight: '44px',
                  padding: '9px 38px 9px 36px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-color)',
                  fontSize: '16px',
                  outline: 'none',
                }}
              />
              {search && (
                <button
                  type="button"
                  aria-label={isSv ? 'Rensa' : 'Clear'}
                  onClick={() => onSetSearch('')}
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    width: '40px',
                    height: '40px',
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={16} />
                </button>
              )}
            </div>
          </div>

          {/* Visningsläge */}
          <div>
            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {isSv ? 'Visningsläge' : 'Display mode'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {(
                [
                  { id: 'alive_and_nearby' as const, label: isSv ? 'Levande + Grannar (±35 år)' : 'Living + Neighbors (±35 yr)' },
                  { id: 'only_alive' as const, label: isSv ? 'Endast levande valt år' : 'Only alive in selected year' },
                  { id: 'all' as const, label: isSv ? 'Alla historiska tider' : 'All history' },
                ]
              ).map((m) => {
                const active = filterMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSetFilterMode(m.id)}
                    style={{
                      minHeight: '44px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: active ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
                      background: active ? '#eff6ff' : '#fff',
                      color: active ? 'var(--accent-blue)' : 'var(--text-primary)',
                      fontWeight: active ? 800 : 600,
                      fontSize: '0.84rem',
                      textAlign: 'left',
                    }}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Snabbfilter */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <button
              type="button"
              onClick={() => onSetOnlySwedish(!onlySwedish)}
              style={{
                minHeight: '44px',
                padding: '10px 12px',
                borderRadius: '10px',
                border: onlySwedish ? '1.5px solid #137333' : '1px solid var(--border-color)',
                background: onlySwedish ? '#e6f4ea' : '#fff',
                color: onlySwedish ? '#137333' : 'var(--text-primary)',
                fontWeight: 700,
                fontSize: '0.84rem',
                textAlign: 'left',
              }}
            >
              🇸🇪 {isSv ? 'Endast svenska personer' : 'Only Swedish figures'}
            </button>
            <button
              type="button"
              onClick={() => onSetOnlyGuessTier(!onlyGuessTier)}
              style={{
                minHeight: '44px',
                padding: '10px 12px',
                borderRadius: '10px',
                border: onlyGuessTier ? '1.5px solid var(--accent-blue)' : '1px solid var(--border-color)',
                background: onlyGuessTier ? '#eff6ff' : '#fff',
                color: onlyGuessTier ? 'var(--accent-blue)' : 'var(--text-primary)',
                fontWeight: 700,
                fontSize: '0.84rem',
                textAlign: 'left',
              }}
            >
              🎯 {isSv ? 'Endast kända (Lätt + Standard + Svår)' : 'Only famous (Easy + Standard + Hard)'}
            </button>
          </div>

          {/* Färgförklaring */}
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              background: '#faf6ed',
              border: '1px solid var(--border-color)',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              fontSize: '0.8rem',
            }}
          >
            <div style={{ fontWeight: 800, color: 'var(--text-secondary)' }}>
              {isSv ? 'Färgkoder' : 'Color key'}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '14px', height: '10px', borderRadius: '3px', background: '#1E3A5F', flexShrink: 0 }} />
              <span>{isSv ? 'Levde under valt år' : 'Alive in selected year'}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '14px', height: '10px', borderRadius: '3px', background: '#96614F', flexShrink: 0 }} />
              <span>{isSv ? 'Dog före valt år' : 'Died before selected year'}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '14px', height: '10px', borderRadius: '3px', background: '#635374', flexShrink: 0 }} />
              <span>{isSv ? 'Föddes efter valt år' : 'Born after selected year'}</span>
            </div>
          </div>
        </div>

        <div
          style={{
            padding: '12px 16px calc(14px + env(safe-area-inset-bottom, 0px))',
            borderTop: '1px solid var(--border-color)',
            background: '#fcfaf6',
          }}
        >
          <button
            type="button"
            onClick={() => setIsFilterOpen(false)}
            style={{
              width: '100%',
              minHeight: '46px',
              borderRadius: '11px',
              border: 'none',
              background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
              color: '#fff',
              fontWeight: 800,
              fontSize: '0.88rem',
            }}
          >
            {isSv ? `Visa ${filteredPeople.length} personer` : `Show ${filteredPeople.length} people`}
          </button>
        </div>
      </ModalShell>
    </div>
  );
};
