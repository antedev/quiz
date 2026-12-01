import React from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Shuffle,
  SlidersHorizontal,
  Trophy,
} from 'lucide-react';
import { type Lang } from '../../types/person.ts';
import type { SetupModalMode } from './GameSetupModal.tsx';

interface JourneyHudProps {
  lang: Lang;
  isMobile: boolean;
  isSidebarOpen: boolean;
  birthYear: number;
  deathYear?: number;
  isLiving: boolean;
  lifespan: number;
  distanceKm: number | null;
  safeBirthPlaceLabel: string;
  safeDeathPlaceLabel: string;
  hasBirthCoord: boolean;
  hasDeathCoord: boolean;
  isMatchActive: boolean;
  currentRoundIndex: number;
  matchLength: number;
  confirmingCancelMatch: boolean;
  filterSummaryText: string;
  onOpenSetup: (mode: SetupModalMode) => void;
  onNextPerson: () => void;
  onCancelMatch: () => void;
  onSetConfirmingCancelMatch: (confirming: boolean) => void;
}

export const JourneyHud: React.FC<JourneyHudProps> = ({
  lang,
  isMobile,
  isSidebarOpen,
  birthYear,
  deathYear,
  isLiving,
  lifespan,
  distanceKm,
  safeBirthPlaceLabel,
  safeDeathPlaceLabel,
  hasBirthCoord,
  hasDeathCoord,
  isMatchActive,
  currentRoundIndex,
  matchLength,
  confirmingCancelMatch,
  filterSummaryText,
  onOpenSetup,
  onNextPerson,
  onCancelMatch,
  onSetConfirmingCancelMatch,
}) => {
  const isSv = lang === 'sv';
  const missingCoords = !hasBirthCoord || (!hasDeathCoord && !isLiving);
  const missingCoordsText =
    !hasBirthCoord && !hasDeathCoord
      ? isSv
        ? 'Inga koordinater'
        : 'No coordinates'
      : !hasBirthCoord
      ? isSv
        ? `"${safeBirthPlaceLabel}" saknar koordinater`
        : `"${safeBirthPlaceLabel}" lacks coords`
      : isSv
      ? `"${safeDeathPlaceLabel}" saknar koordinater`
      : `"${safeDeathPlaceLabel}" lacks coords`;

  if (isMobile) {
    return (
      <div
        style={{
          position: 'absolute',
          top: '8px',
          left: '10px',
          right: '10px',
          zIndex: 1050,
          pointerEvents: 'none',
          display: 'flex',
          flexDirection: 'column',
          gap: '5px',
        }}
      >
        <div
          style={{
            pointerEvents: 'auto',
            background: 'rgba(255, 255, 255, 0.94)',
            backdropFilter: 'blur(14px)',
            border: '1px solid rgba(226, 232, 240, 0.95)',
            borderRadius: '16px',
            padding: '7px 8px 7px 11px',
            boxShadow: '0 4px 18px rgba(15, 23, 42, 0.13)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          {/* Vänster: 2-radigt resekort som inte klipper städer eller livslängd */}
          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: '3px',
            }}
          >
            {/* Rad 1: Födelse + Livslängd */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
              <span style={{ fontSize: '0.86rem', flexShrink: 0 }}>🐣</span>
              <strong style={{ color: '#166534', fontWeight: 900, fontSize: '0.84rem', flexShrink: 0 }}>
                {birthYear}
              </strong>
              <span
                style={{
                  color: '#0f172a',
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  flex: 1,
                  minWidth: 0,
                }}
              >
                {safeBirthPlaceLabel}
              </span>
              <span
                style={{
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1e40af',
                  padding: '1px 7px',
                  borderRadius: '999px',
                  fontWeight: 800,
                  fontSize: '0.72rem',
                  flexShrink: 0,
                }}
              >
                {lifespan} {isSv ? 'år' : 'yr'}
              </span>
            </div>

            {/* Rad 2: Död / Nu levande + Avstånd */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
              <span style={{ fontSize: '0.86rem', flexShrink: 0 }}>{isLiving ? '❤️' : '🪦'}</span>
              {isLiving ? (
                <strong style={{ color: '#be123c', fontWeight: 800, fontSize: '0.82rem' }}>
                  {isSv ? 'Nu levande' : 'Living'}
                </strong>
              ) : (
                <>
                  <strong style={{ color: '#991b1b', fontWeight: 900, fontSize: '0.84rem', flexShrink: 0 }}>
                    {deathYear}
                  </strong>
                  <span
                    style={{
                      color: '#0f172a',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      flex: 1,
                      minWidth: 0,
                    }}
                  >
                    {safeDeathPlaceLabel}
                  </span>
                  {distanceKm !== null && (
                    <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700, flexShrink: 0 }}>
                      {distanceKm === 0 ? (isSv ? 'Samma ort' : 'Same city') : `${distanceKm.toLocaleString('sv-SE')} km`}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Höger: Snabbknappar med full touch-storlek */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
            {isMatchActive ? (
              confirmingCancelMatch ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <button
                    type="button"
                    onClick={onCancelMatch}
                    style={{
                      minHeight: '38px',
                      padding: '4px 10px',
                      borderRadius: '10px',
                      border: 'none',
                      background: '#dc2626',
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: '0.76rem',
                    }}
                  >
                    {isSv ? 'Avbryt?' : 'Quit?'}
                  </button>
                  <button
                    type="button"
                    aria-label={isSv ? 'Fortsätt match' : 'Keep playing'}
                    onClick={() => onSetConfirmingCancelMatch(false)}
                    style={{
                      minHeight: '38px',
                      minWidth: '34px',
                      padding: '4px 8px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color)',
                      background: '#fff',
                      color: 'var(--text-secondary)',
                      fontWeight: 700,
                      fontSize: '0.78rem',
                    }}
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onSetConfirmingCancelMatch(true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    minHeight: '42px',
                    padding: '6px 10px',
                    borderRadius: '11px',
                    background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                    color: '#fff',
                    border: 'none',
                    fontWeight: 800,
                    fontSize: '0.78rem',
                  }}
                  title={isSv ? 'Match pågår – tryck för att avbryta' : 'Match active – tap to cancel'}
                >
                  <Trophy size={14} style={{ color: '#fbbf24' }} />
                  <span>
                    {currentRoundIndex + 1}/{matchLength}
                  </span>
                </button>
              )
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenSetup('freeplay')}
                  aria-label={isSv ? 'Spelläge & filter' : 'Game mode & filters'}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '42px',
                    height: '42px',
                    borderRadius: '11px',
                    background: '#f8fafc',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-color)',
                  }}
                  title={isSv ? 'Spelläge & filter' : 'Game mode & filters'}
                >
                  <SlidersHorizontal size={17} />
                </button>

                <button
                  type="button"
                  onClick={onNextPerson}
                  aria-label={isSv ? 'Ny gåta' : 'New puzzle'}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '42px',
                    height: '42px',
                    borderRadius: '11px',
                    background: '#f8fafc',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-color)',
                  }}
                  title={isSv ? 'Ny gåta' : 'New puzzle'}
                >
                  <Shuffle size={17} style={{ color: 'var(--accent-gold-dark)' }} />
                </button>
              </>
            )}
          </div>
        </div>

        {missingCoords && (
          <div
            style={{
              pointerEvents: 'auto',
              alignSelf: 'flex-start',
              background: 'rgba(254, 243, 199, 0.96)',
              backdropFilter: 'blur(8px)',
              color: '#92400e',
              border: '1px solid #fde68a',
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '0.72rem',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
            }}
          >
            <AlertTriangle size={12} />
            <span>{missingCoordsText}</span>
          </div>
        )}
      </div>
    );
  }

  // Desktop Topp-overlay
  return (
    <div
      style={{
        position: 'absolute',
        top: '14px',
        left: '14px',
        right: isSidebarOpen ? '413px' : '14px',
        zIndex: 1000,
        pointerEvents: 'none',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: '12px',
      }}
    >
      {!isMatchActive ? (
        <div
          style={{
            pointerEvents: 'auto',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            background: 'rgba(255, 255, 255, 0.95)',
            backdropFilter: 'blur(12px)',
            padding: '5px',
            borderRadius: '999px',
            border: '1px solid var(--border-color)',
            boxShadow: '0 4px 14px rgba(0,0,0,0.12)',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={() => onOpenSetup('freeplay')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 11px',
              borderRadius: '999px',
              border: 'none',
              background: '#f8fafc',
              color: 'var(--text-primary)',
              fontWeight: 700,
              fontSize: '0.78rem',
              cursor: 'pointer',
            }}
            title={isSv ? 'Ändra svårighetsgrad, epok eller land' : 'Change difficulty, era or country'}
          >
            <span>{filterSummaryText}</span>
            <ChevronDown size={13} style={{ color: 'var(--text-muted)' }} />
          </button>

          <button
            type="button"
            onClick={onNextPerson}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '5px 11px',
              borderRadius: '999px',
              background: 'var(--accent-gold)',
              color: '#fff',
              border: 'none',
              fontWeight: 800,
              fontSize: '0.78rem',
              cursor: 'pointer',
            }}
            title={isSv ? 'Slumpa en ny person' : 'New random mystery person'}
          >
            <Shuffle size={13} />
            <span>{isSv ? 'Ny gåta' : 'New'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenSetup('match')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '5px 11px',
              borderRadius: '999px',
              background: '#eff6ff',
              color: '#1e3a8a',
              border: '1px solid #bfdbfe',
              fontWeight: 800,
              fontSize: '0.78rem',
              cursor: 'pointer',
            }}
            title={isSv ? 'Starta en 5-ronders match' : 'Start a 5-round match'}
          >
            <Trophy size={13} style={{ color: '#d97706' }} />
            <span>Match</span>
          </button>
        </div>
      ) : (
        <div />
      )}

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '4px',
          margin: '0 auto',
        }}
      >
        <div
          style={{
            pointerEvents: 'auto',
            background: '#ffffff',
            padding: '6px 14px',
            borderRadius: '999px',
            border: '1.5px solid #cbd5e1',
            boxShadow: '0 4px 18px rgba(0, 0, 0, 0.18)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            fontSize: '0.84rem',
            whiteSpace: 'nowrap',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              background: '#f0fdf4',
              border: '1px solid #86efac',
              padding: '3px 9px',
              borderRadius: '999px',
            }}
          >
            <span style={{ fontSize: '0.9rem' }}>🐣</span>
            <strong style={{ color: '#166534', fontWeight: 900 }}>{birthYear}</strong>
            <span style={{ color: '#0f172a', fontWeight: 700 }}>{safeBirthPlaceLabel}</span>
          </div>

          <span style={{ color: '#94a3b8', fontWeight: 900 }}>➔</span>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              background: isLiving ? '#fff1f2' : '#fef2f2',
              border: isLiving ? '1px solid #fecdd3' : '1px solid #fecaca',
              padding: '3px 9px',
              borderRadius: '999px',
            }}
          >
            <span style={{ fontSize: '0.9rem' }}>{isLiving ? '❤️' : '🪦'}</span>
            <strong style={{ color: isLiving ? '#be123c' : '#991b1b', fontWeight: 900 }}>
              {isLiving ? (isSv ? 'Levande' : 'Alive') : deathYear}
            </strong>
            {!isLiving && <span style={{ color: '#0f172a', fontWeight: 700 }}>{safeDeathPlaceLabel}</span>}
          </div>

          <div style={{ width: '1px', height: '14px', background: '#cbd5e1', flexShrink: 0 }} />

          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
            <span
              style={{
                background: '#eff6ff',
                border: '1px solid #bfdbfe',
                color: '#1e40af',
                padding: '2px 8px',
                borderRadius: '999px',
                fontWeight: 800,
                fontSize: '0.78rem',
              }}
            >
              {lifespan} {isSv ? 'år' : 'yr'}
            </span>
            {distanceKm !== null && (
              <span style={{ fontSize: '0.76rem', color: '#475569', fontWeight: 700 }}>
                {distanceKm === 0 ? (isSv ? 'Samma ort' : 'Same city') : `${distanceKm.toLocaleString('sv-SE')} km`}
              </span>
            )}
          </div>
        </div>

        {missingCoords && (
          <div
            style={{
              pointerEvents: 'auto',
              background: 'rgba(254, 243, 199, 0.95)',
              color: '#92400e',
              border: '1px solid #fde68a',
              padding: '3px 11px',
              borderRadius: '999px',
              fontSize: '0.72rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
            }}
          >
            <AlertTriangle size={12} />
            <span>{missingCoordsText}</span>
          </div>
        )}
      </div>
    </div>
  );
};
