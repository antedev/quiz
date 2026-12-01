import React from 'react';
import { Clock, Compass, LayoutGrid } from 'lucide-react';
import type { Lang } from '../../types/person.ts';

export type AppViewMode = 'geoguesser' | 'timeline' | 'cards';

interface MobileBottomNavProps {
  viewMode: AppViewMode;
  lang: Lang;
  onChangeView: (mode: AppViewMode) => void;
}

/**
 * Fast bottennavigering för mobilvyer med tydliga ikoner, aktiv kapsel och safe-area-marginal.
 */
export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  viewMode,
  lang,
  onChangeView,
}) => {
  const isSv = lang === 'sv';

  const tabs: { id: AppViewMode; label: string; icon: React.ReactNode }[] = [
    { id: 'geoguesser', label: isSv ? 'Spela' : 'Play', icon: <Compass size={20} /> },
    { id: 'timeline', label: isSv ? 'Tidslinje' : 'Timeline', icon: <Clock size={20} /> },
    { id: 'cards', label: isSv ? 'Arkiv' : 'Archive', icon: <LayoutGrid size={20} /> },
  ];

  return (
    <nav
      aria-label={isSv ? 'Huvudnavigering' : 'Main navigation'}
      style={{
        flexShrink: 0,
        width: '100%',
        background: 'rgba(255, 255, 255, 0.97)',
        backdropFilter: 'blur(14px)',
        borderTop: '1px solid var(--border-color)',
        padding: '4px 8px calc(4px + env(safe-area-inset-bottom, 0px))',
        zIndex: 1200,
        boxShadow: '0 -2px 12px rgba(15, 23, 42, 0.06)',
        display: 'grid',
        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
        gap: '4px',
      }}
    >
      {tabs.map((tab) => {
        const active = viewMode === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={() => onChangeView(tab.id)}
            style={{
              minHeight: '50px',
              padding: '4px 6px',
              border: 'none',
              borderRadius: '12px',
              background: 'transparent',
              color: active ? 'var(--accent-blue)' : 'var(--text-secondary)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              cursor: 'pointer',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '3px 16px',
                borderRadius: '999px',
                background: active ? '#eff6ff' : 'transparent',
                transition: 'background 0.18s ease',
              }}
            >
              {tab.icon}
            </span>
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: active ? 800 : 600,
                lineHeight: 1.1,
              }}
            >
              {tab.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
