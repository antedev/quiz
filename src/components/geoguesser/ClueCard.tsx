import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

export interface ClueCardProps {
  title: string;
  cost: number;
  isPurchased: boolean;
  isExpanded: boolean;
  isRoundEnded: boolean;
  isSv: boolean;
  borderColor: string;
  iconBg: string;
  icon: React.ReactNode;
  /** Visas som en diskret etikett när ledtråden ges gratis (t.ex. för nu levande personer). */
  freeLabel?: string | null;
  /** Visar laddningsindikator medan servern låser upp ledtråden i Live-läge. */
  isLoading?: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

export const ClueCard: React.FC<ClueCardProps> = ({
  title,
  cost,
  isPurchased,
  isExpanded,
  isRoundEnded,
  isSv,
  borderColor,
  iconBg,
  icon,
  freeLabel,
  isLoading = false,
  onToggle,
  children,
}) => {
  const isUnlocked = isPurchased || isRoundEnded;
  const showBody = isExpanded && isUnlocked;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={showBody}
      aria-busy={isLoading || undefined}
      onClick={() => {
        if (!isLoading) onToggle();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!isLoading) onToggle();
        }
      }}
      className={`clue-row${showBody ? ' is-expanded' : ''}${isUnlocked ? ' is-unlocked' : ''}`}
      style={{
        borderTop: showBody ? `1.5px solid ${borderColor}` : '1px solid #e2e8f0',
        borderRight: showBody ? `1.5px solid ${borderColor}` : '1px solid #e2e8f0',
        borderBottom: showBody ? `1.5px solid ${borderColor}` : '1px solid #e2e8f0',
        borderLeft: showBody ? `3.5px solid ${borderColor}` : '1px solid #e2e8f0',
        borderRadius: '10px',
        padding: '9px 12px',
        background: showBody ? '#ffffff' : isUnlocked ? '#fcfcfd' : '#f8fafc',
        boxShadow: showBody ? '0 2px 8px rgba(15, 23, 42, 0.06)' : 'none',
        cursor: isLoading ? 'wait' : 'pointer',
        opacity: isLoading ? 0.72 : 1,
        transition: 'background 0.15s ease, border-color 0.15s ease, opacity 0.15s ease',
        minHeight: '44px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
          <div
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '7px',
              background: isUnlocked ? iconBg : '#eef2f6',
              color: isUnlocked ? undefined : '#64748b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {icon}
          </div>

          <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span
              style={{
                fontWeight: isUnlocked ? 700 : 600,
                fontSize: '0.88rem',
                color: isUnlocked ? '#0f172a' : '#334155',
                lineHeight: 1.2,
              }}
            >
              {title}
            </span>
            {freeLabel && (
              <span
                style={{
                  padding: '1px 7px',
                  borderRadius: '999px',
                  background: '#fef9c3',
                  color: '#854d0e',
                  border: '1px solid #fde047',
                  fontSize: '0.7rem',
                  fontWeight: 700,
                }}
              >
                {freeLabel}
              </span>
            )}
          </div>
        </div>

        <div
          style={{
            padding: isUnlocked ? '4px 9px' : '4px 10px',
            borderRadius: '999px',
            fontWeight: 700,
            fontSize: '0.78rem',
            background: showBody
              ? '#f1f5f9'
              : isUnlocked
              ? '#eff6ff'
              : '#eef2f6',
            color: showBody ? '#475569' : isUnlocked ? '#1e40af' : '#334155',
            border: isUnlocked ? 'none' : '1px solid #cbd5e1',
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          {isLoading ? (
            <span>{isSv ? 'Öppnar...' : 'Opening...'}</span>
          ) : showBody ? (
            <>
              <span>{isSv ? 'Dölj' : 'Hide'}</span>
              <ChevronUp size={14} />
            </>
          ) : isUnlocked ? (
            <>
              <span>{isSv ? 'Visa' : 'Show'}</span>
              <ChevronDown size={14} />
            </>
          ) : (
            <span>-{cost} p</span>
          )}
        </div>
      </div>

      {showBody && (
        <div
          style={{ marginTop: '9px', paddingTop: '9px', borderTop: '1px solid #f1f5f9' }}
          onClick={(e) => e.stopPropagation()}
        >
          {children}
        </div>
      )}
    </div>
  );
};
