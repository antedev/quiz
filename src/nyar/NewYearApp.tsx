import React from 'react';
import { ArrowLeft, Monitor, Shield, Smartphone, Sparkles } from 'lucide-react';
import type { NewYearRoute } from './nyarClient.ts';
import { TeamView } from './views/TeamView.tsx';
import { TvView } from './views/TvView.tsx';
import { AdminView } from './views/AdminView.tsx';
import './nyar.css';

interface NewYearAppProps {
  route: NewYearRoute;
  onNavigate: (path: string) => void;
  onExit: () => void;
}

export const NewYearApp: React.FC<NewYearAppProps> = ({ route, onNavigate, onExit }) => {
  const showTopbar = route.view !== 'team';

  return (
    <div className="nyar-root">
      {showTopbar && (
        <header className="nyar-topbar">
          <div className="nyar-brand">
            <Sparkles size={18} style={{ color: 'var(--nyar-gold)' }} />
            <span>Nyårsquiz</span>
          </div>

          <nav style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="nyar-btn nyar-btn--ghost"
              style={{ padding: '0.4rem 0.7rem', fontSize: '0.82rem' }}
              onClick={() => onNavigate('/nyar')}
            >
              <Smartphone size={14} />
              Lag
            </button>
            <button
              type="button"
              className={`nyar-btn ${route.view === 'tv' ? 'nyar-btn--primary' : 'nyar-btn--ghost'}`}
              style={{ padding: '0.4rem 0.7rem', fontSize: '0.82rem' }}
              onClick={() => onNavigate('/nyar/tv')}
            >
              <Monitor size={14} />
              TV
            </button>
            <button
              type="button"
              className={`nyar-btn ${route.view === 'admin' ? 'nyar-btn--primary' : 'nyar-btn--ghost'}`}
              style={{ padding: '0.4rem 0.7rem', fontSize: '0.82rem' }}
              onClick={() => onNavigate('/nyar/admin')}
            >
              <Shield size={14} />
              Admin
            </button>
            <button
              type="button"
              className="nyar-btn nyar-btn--ghost"
              style={{ padding: '0.4rem 0.7rem', fontSize: '0.82rem' }}
              onClick={onExit}
              title="Tillbaka till ordinarie quiz"
            >
              <ArrowLeft size={14} />
            </button>
          </nav>
        </header>
      )}

      {route.view === 'team' && <TeamView />}
      {route.view === 'tv' && <TvView />}
      {route.view === 'admin' && <AdminView />}
    </div>
  );
};
