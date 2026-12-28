import React, { useState } from 'react';
import {
  Eye,
  Lock,
  Megaphone,
  Minus,
  Monitor,
  Play,
  Plus,
  RotateCcw,
  Smartphone,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatNyarNumber,
  type NewYearPhase,
} from '../../../shared/newYearQuiz.ts';
import {
  getNyarUrl,
  loadAdminPin,
  saveAdminPin,
  sendNyarAdminAction,
  useNewYearSession,
  verifyNyarAdminPin,
} from '../nyarClient.ts';

const PHASES: { value: NewYearPhase; label: string }[] = [
  { value: 'lobby', label: 'Lobby' },
  { value: 'active', label: 'Pågår' },
  { value: 'paused', label: 'Paus' },
  { value: 'finished', label: 'Avslutad' },
];

export const AdminView: React.FC = () => {
  const [pin, setPin] = useState<string>(() => loadAdminPin());
  const [pinInput, setPinInput] = useState<string>(() => loadAdminPin());
  const [unlocked, setUnlocked] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [announcementText, setAnnouncementText] = useState('');
  const [timeLimitSec, setTimeLimitSec] = useState<number | null>(45);
  const [newPrompt, setNewPrompt] = useState('');
  const [newUnit, setNewUnit] = useState('st');
  const [newAnswer, setNewAnswer] = useState('');
  const [newExplanation, setNewExplanation] = useState('');
  const [busy, setBusy] = useState(false);

  const { snapshot, connected } = useNewYearSession('admin', {
    adminPin: pin,
    enabled: unlocked,
  });

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      await verifyNyarAdminPin(pinInput);
      saveAdminPin(pinInput);
      setPin(pinInput);
      setUnlocked(true);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Fel PIN');
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (action: Parameters<typeof sendNyarAdminAction>[1]) => {
    setActionError(null);
    setBusy(true);
    try {
      await sendNyarAdminAction(pin, action);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Kunde inte utföra åtgärden');
    } finally {
      setBusy(false);
    }
  };

  if (!unlocked) {
    return (
      <div className="nyar-main nyar-main--narrow">
        <form className="nyar-card nyar-card--hero" onSubmit={handleUnlock} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Lock size={20} style={{ color: 'var(--nyar-gold)' }} />
            <h1 className="nyar-title" style={{ fontSize: '1.5rem' }}>Quizmaster-kontroll</h1>
          </div>
          <p className="nyar-subtitle" style={{ margin: 0 }}>
            Ange admin-PIN för att styra Nyårsquizet (standard: <code>2027</code>).
          </p>
          <input
            className="nyar-input"
            type="password"
            inputMode="numeric"
            placeholder="Admin-PIN"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            autoFocus
          />
          {authError && <div className="nyar-error">{authError}</div>}
          <button className="nyar-btn nyar-btn--primary" type="submit" disabled={busy || !pinInput.trim()}>
            {busy ? 'Verifierar...' : 'Lås upp kontrollpanelen'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="nyar-main">
      <div className="nyar-card nyar-card--hero" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 className="nyar-title" style={{ fontSize: '1.65rem' }}>Quizmaster — {snapshot?.title ?? 'Nyårsquiz'}</h1>
          <p className="nyar-subtitle" style={{ margin: '0.2rem 0 0' }}>
            {snapshot?.connectedScreens ?? 0} storskärm(ar) · {snapshot?.teams.length ?? 0} lag
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="nyar-pill">
            <span className={`nyar-dot ${connected ? 'nyar-dot--online' : ''}`} />
            {connected ? 'Live' : 'Frånkopplad'}
          </span>
          <a className="nyar-btn" href={getNyarUrl('tv')} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
            <Monitor size={15} />
            Öppna TV-vy
          </a>
          <a className="nyar-btn" href={`${getNyarUrl('team')}?fresh=1`} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
            <Smartphone size={15} />
            Öppna ny Lag-flik
          </a>
        </div>
      </div>

      {actionError && <div className="nyar-error">{actionError}</div>}

      {/* Intervallfråga – styrning */}
      <div className="nyar-card" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <Target size={18} style={{ color: 'var(--nyar-gold)' }} />
            Intervallgissning (Confidence Interval)
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>Timer:</span>
            {[
              { label: 'Av', value: null },
              { label: '30 s', value: 30 },
              { label: '45 s', value: 45 },
              { label: '60 s', value: 60 },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                className={`nyar-btn ${timeLimitSec === opt.value ? 'nyar-btn--primary' : ''}`}
                style={{ padding: '0.3rem 0.6rem', fontSize: '0.8rem' }}
                onClick={() => setTimeLimitSec(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {snapshot?.activeConfidenceRound ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.8rem',
              padding: '0.95rem 1.05rem',
              borderRadius: '14px',
              background: 'rgba(245, 196, 81, 0.08)',
              border: '1px solid var(--nyar-border-strong)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '0.8rem', color: 'var(--nyar-gold-soft)', fontWeight: 700, textTransform: 'uppercase' }}>
                  Aktiv fråga ·{' '}
                  {snapshot.activeConfidenceRound.status === 'answering'
                    ? 'Svar öppna'
                    : snapshot.activeConfidenceRound.status === 'locked'
                      ? 'Låst'
                      : snapshot.activeConfidenceRound.status === 'guesses_revealed'
                        ? 'Gissningar visade (paus före facit)'
                        : 'Facit avslöjat'}
                </div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem', marginTop: '0.2rem' }}>
                  {snapshot.activeConfidenceRound.prompt}
                </div>
                <div style={{ fontSize: '0.86rem', color: 'var(--nyar-text-muted)', marginTop: '0.25rem' }}>
                  Facit: <strong style={{ color: '#fff' }}>{snapshot.activeConfidenceRound.answer !== undefined ? formatNyarNumber(snapshot.activeConfidenceRound.answer) : '–'} {snapshot.activeConfidenceRound.unit}</strong> ·{' '}
                  {snapshot.activeConfidenceRound.answeredTeamIds.length} / {snapshot.teams.length} lag har svarat
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {snapshot.activeConfidenceRound.status === 'answering' && (
                  <button
                    type="button"
                    className="nyar-btn"
                    disabled={busy}
                    onClick={() => runAction({ type: 'lock_confidence_round' })}
                  >
                    <Lock size={15} />
                    Lås svar
                  </button>
                )}
                {snapshot.activeConfidenceRound.status !== 'revealed' && (
                  <button
                    type="button"
                    className={`nyar-btn ${snapshot.activeConfidenceRound.status !== 'guesses_revealed' ? 'nyar-btn--primary' : ''}`}
                    disabled={busy}
                    onClick={() => runAction({ type: 'reveal_confidence_guesses' })}
                  >
                    <Eye size={15} />
                    {snapshot.activeConfidenceRound.status === 'guesses_revealed'
                      ? 'Spela upp staplar igen'
                      : '1. Visa gissningar (paus före facit)'}
                  </button>
                )}
                {snapshot.activeConfidenceRound.status !== 'revealed' ? (
                  <button
                    type="button"
                    className={`nyar-btn ${snapshot.activeConfidenceRound.status === 'guesses_revealed' ? 'nyar-btn--primary' : ''}`}
                    disabled={busy}
                    onClick={() => runAction({ type: 'reveal_confidence_round' })}
                  >
                    <Eye size={15} />
                    2. Avslöja facit & ge poäng
                  </button>
                ) : (
                  <button
                    type="button"
                    className="nyar-btn"
                    disabled={busy}
                    onClick={() => runAction({ type: 'reveal_confidence_round' })}
                  >
                    <RotateCcw size={15} />
                    Spela upp reveal igen
                  </button>
                )}
                <button
                  type="button"
                  className="nyar-btn nyar-btn--ghost"
                  disabled={busy}
                  onClick={() => runAction({ type: 'close_confidence_round' })}
                >
                  <X size={15} />
                  Stäng fråga
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: '0.88rem', color: 'var(--nyar-text-muted)' }}>
            Välj en fråga nedan för att skicka ut den till alla lag och storskärmen.
          </div>
        )}

        <div className="nyar-team-list">
          {(snapshot?.confidenceQuestions ?? []).map((q) => (
            <div key={q.id} className="nyar-team-row">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{q.prompt}</div>
                <div style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>
                  Facit: {formatNyarNumber(q.answer)} {q.unit}
                </div>
              </div>
              <button
                type="button"
                className="nyar-btn nyar-btn--primary"
                style={{ flexShrink: 0, padding: '0.45rem 0.85rem', fontSize: '0.84rem' }}
                disabled={busy}
                onClick={() =>
                  runAction({
                    type: 'start_confidence_round',
                    questionId: q.id,
                    timeLimitSec,
                  })
                }
              >
                <Play size={14} />
                Starta
              </button>
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = Number(newAnswer.replace(/\s+/g, '').replace(',', '.'));
            if (!newPrompt.trim() || !Number.isFinite(parsed)) return;
            runAction({
              type: 'add_confidence_question',
              prompt: newPrompt,
              unit: newUnit,
              answer: parsed,
              explanation: newExplanation || undefined,
            }).then(() => {
              setNewPrompt('');
              setNewAnswer('');
              setNewExplanation('');
            });
          }}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '0.55rem',
            paddingTop: '0.5rem',
            borderTop: '1px solid var(--nyar-border)',
          }}
        >
          <input
            className="nyar-input"
            type="text"
            placeholder="Ny egen intervallfråga..."
            value={newPrompt}
            onChange={(e) => setNewPrompt(e.target.value)}
            style={{ gridColumn: '1 / -1' }}
          />
          <input
            className="nyar-input"
            type="text"
            inputMode="numeric"
            placeholder="Facit (tal)"
            value={newAnswer}
            onChange={(e) => setNewAnswer(e.target.value)}
          />
          <input
            className="nyar-input"
            type="text"
            placeholder="Enhet (t.ex. kr, km)"
            value={newUnit}
            onChange={(e) => setNewUnit(e.target.value)}
          />
          <input
            className="nyar-input"
            type="text"
            placeholder="Kort förklaring (valfritt)"
            value={newExplanation}
            onChange={(e) => setNewExplanation(e.target.value)}
          />
          <button
            className="nyar-btn"
            type="submit"
            disabled={busy || !newPrompt.trim() || !newAnswer.trim()}
          >
            <Plus size={15} />
            Lägg till fråga
          </button>
        </form>
      </div>

      <div className="nyar-grid-2">
        <div className="nyar-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Spelfas</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem' }}>
            {PHASES.map((p) => {
              const active = snapshot?.phase === p.value;
              return (
                <button
                  key={p.value}
                  type="button"
                  disabled={busy}
                  className={`nyar-btn ${active ? 'nyar-btn--primary' : ''}`}
                  onClick={() => runAction({ type: 'set_phase', phase: p.value })}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <hr style={{ border: 'none', borderTop: '1px solid var(--nyar-border)', width: '100%', margin: '0.25rem 0' }} />

          <h2 style={{ margin: 0, fontSize: '1.1rem', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <Megaphone size={16} style={{ color: 'var(--nyar-gold)' }} />
            Live-utrop till skärm & mobiler
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!announcementText.trim()) return;
              runAction({ type: 'announce', text: announcementText }).then(() => setAnnouncementText(''));
            }}
            style={{ display: 'flex', gap: '0.5rem' }}
          >
            <input
              className="nyar-input"
              type="text"
              placeholder="t.ex. Dags för Akt 1 om 2 minuter!"
              value={announcementText}
              onChange={(e) => setAnnouncementText(e.target.value)}
            />
            <button className="nyar-btn nyar-btn--primary" type="submit" disabled={busy || !announcementText.trim()}>
              Skicka
            </button>
          </form>
          {snapshot?.announcement && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.88rem', color: 'var(--nyar-gold-soft)' }}>
              <span>Aktivt utrop: “{snapshot.announcement.text}”</span>
              <button
                type="button"
                className="nyar-btn nyar-btn--ghost"
                disabled={busy}
                onClick={() => runAction({ type: 'clear_announcement' })}
              >
                <X size={15} />
                Rensa
              </button>
            </div>
          )}
        </div>

        <div className="nyar-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Lag ({snapshot?.teams.length ?? 0})</h2>
            <div style={{ display: 'flex', gap: '0.45rem' }}>
              <button
                type="button"
                className="nyar-btn"
                disabled={busy}
                onClick={() => runAction({ type: 'reset', keepTeams: true })}
                title="Nollställ poäng och gå tillbaka till lobbyn, behåll lagen"
              >
                <RotateCcw size={14} />
                Nollställ poäng
              </button>
              <button
                type="button"
                className="nyar-btn nyar-btn--danger"
                disabled={busy}
                onClick={() => {
                  if (window.confirm('Rensa alla lag och återställ Nyårsquizet?')) {
                    runAction({ type: 'reset', keepTeams: false });
                  }
                }}
              >
                Rensa allt
              </button>
            </div>
          </div>

          {!snapshot || snapshot.teams.length === 0 ? (
            <div style={{ color: 'var(--nyar-text-muted)', fontSize: '0.9rem', padding: '1rem 0' }}>
              Inga lag anslutna ännu.
            </div>
          ) : (
            <div className="nyar-team-list">
              {snapshot.teams.map((team) => (
                <div key={team.id} className="nyar-team-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
                    <span className="nyar-team-swatch" style={{ background: team.color }} />
                    <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {team.name}
                    </span>
                    <span className={`nyar-dot ${team.connected ? 'nyar-dot--online' : ''}`} />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                    <button
                      type="button"
                      className="nyar-btn"
                      style={{ padding: '0.35rem 0.5rem' }}
                      disabled={busy}
                      onClick={() => runAction({ type: 'adjust_score', teamId: team.id, delta: -1 })}
                      aria-label={`Minska poäng för ${team.name}`}
                    >
                      <Minus size={14} />
                    </button>
                    <span style={{ minWidth: '2.6rem', textAlign: 'center', fontWeight: 700 }}>{team.score} p</span>
                    <button
                      type="button"
                      className="nyar-btn"
                      style={{ padding: '0.35rem 0.5rem' }}
                      disabled={busy}
                      onClick={() => runAction({ type: 'adjust_score', teamId: team.id, delta: 1 })}
                      aria-label={`Öka poäng för ${team.name}`}
                    >
                      <Plus size={14} />
                    </button>
                    <button
                      type="button"
                      className="nyar-btn nyar-btn--danger"
                      style={{ padding: '0.35rem 0.5rem' }}
                      disabled={busy}
                      onClick={() => runAction({ type: 'remove_team', teamId: team.id })}
                      aria-label={`Ta bort ${team.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
