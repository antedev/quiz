import React from 'react';
import { ArrowLeft, Home, Monitor, Shield, Smartphone, Sparkles } from 'lucide-react';
import type { NewYearRoute } from './nyarClient.ts';
import { HubView } from './views/HubView.tsx';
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
  const showTopbar = route.view === 'admin';

  return (
    <div className="nyar-root">
      {showTopbar && (
        <header className="nyar-topbar">
          <div className="nyar-brand">
            <Sparkles size={18} style={{ color: 'var(--nyar-gold)' }} />
            <span>Nyårsquiz</span>
            <span
              className="nyar-pill nyar-pill--gold"
              style={{
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontWeight: 900,
                letterSpacing: '0.14em',
              }}
            >
              {route.code}
            </span>
          </div>

          <nav style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="nyar-btn nyar-btn--ghost"
              style={{ padding: '0.4rem 0.7rem', fontSize: '0.82rem' }}
              onClick={() => onNavigate('/nyar')}
              title="Byt eller starta nytt spel"
            >
              <Home size={14} />
              Spel
            </button>
            <button
              type="button"
              className="nyar-btn nyar-btn--ghost"
              style={{ padding: '0.4rem 0.7rem', fontSize: '0.82rem' }}
              onClick={() => onNavigate(`/nyar/${route.code}`)}
            >
              <Smartphone size={14} />
              Lag
            </button>
            <button
              type="button"
              className="nyar-btn nyar-btn--ghost"
              style={{ padding: '0.4rem 0.7rem', fontSize: '0.82rem' }}
              onClick={() => window.open(`/nyar/${route.code}/tv`, '_blank', 'noopener,noreferrer')}
              title="Öppna TV-skärm i ny flik"
            >
              <Monitor size={14} />
              TV
            </button>
            <button
              type="button"
              className="nyar-btn nyar-btn--primary"
              style={{ padding: '0.4rem 0.7rem', fontSize: '0.82rem' }}
              onClick={() => onNavigate(`/nyar/${route.code}/admin`)}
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

      {route.view === 'hub' && <HubView onNavigate={onNavigate} />}
      {route.view === 'team' && <TeamView code={route.code} onNavigate={onNavigate} />}
      {route.view === 'tv' && <TvView code={route.code} />}
      {route.view === 'admin' && <AdminView code={route.code} onNavigate={onNavigate} />}
    </div>
  );
};
