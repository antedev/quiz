import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  ChevronRight,
  Eye,
  Image as ImageIcon,
  Link2,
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
  Trophy,
  X,
} from 'lucide-react';
import {
  PORTRAIT_STEPS,
  computeNewYearStatusSummary,
  formatNyarNumber,
  type NewYearPhase,
} from '../../../shared/newYearQuiz.ts';
import {
  getNyarUrl,
  loadAdminAuth,
  rememberRecentGame,
  saveAdminAuth,
  sendNyarAdminAction,
  useNewYearSession,
  verifyNyarAdminAuth,
  type StoredNyarAdminAuth,
} from '../nyarClient.ts';

const PHASES: { value: NewYearPhase; label: string }[] = [
  { value: 'lobby', label: 'Lobby' },
  { value: 'active', label: 'Pågår' },
  { value: 'paused', label: 'Paus' },
  { value: 'finished', label: 'Avslutad' },
];

interface AdminViewProps {
  code: string;
  onNavigate: (path: string) => void;
}

export const AdminView: React.FC<AdminViewProps> = ({ code, onNavigate }) => {
  const [auth, setAuth] = useState<StoredNyarAdminAuth | null>(() => loadAdminAuth(code));
  const [pinInput, setPinInput] = useState<string>(() => loadAdminAuth(code)?.pin ?? '');
  const [unlocked, setUnlocked] = useState<boolean>(false);
  const [verifyingSaved, setVerifyingSaved] = useState<boolean>(() => Boolean(loadAdminAuth(code)));
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [announcementText, setAnnouncementText] = useState('');
  const [timeLimitSec, setTimeLimitSec] = useState<number | null>(45);
  const [matchTimeLimitSec, setMatchTimeLimitSec] = useState<number | null>(60);
  const [newPrompt, setNewPrompt] = useState('');
  const [newUnit, setNewUnit] = useState('st');
  const [newAnswer, setNewAnswer] = useState('');
  const [newExplanation, setNewExplanation] = useState('');
  const [busy, setBusy] = useState(false);

  // Auto-lås upp om vi redan har sparat hostToken/PIN för just detta spel
  useEffect(() => {
    const saved = loadAdminAuth(code);
    setAuth(saved);
    setPinInput(saved?.pin ?? '');
    setUnlocked(false);
    setAuthError(null);
    if (!saved || (!saved.hostToken && !saved.pin)) {
      setVerifyingSaved(false);
      return;
    }
    let active = true;
    setVerifyingSaved(true);
    verifyNyarAdminAuth(code, saved)
      .then((res) => {
        if (!active) return;
        setUnlocked(true);
        rememberRecentGame({ code: res.snapshot.code, title: res.snapshot.title, role: 'admin' });
      })
      .catch(() => {
        if (!active) return;
        setUnlocked(false);
      })
      .finally(() => {
        if (active) setVerifyingSaved(false);
      });
    return () => {
      active = false;
    };
  }, [code]);

  const { snapshot, connected } = useNewYearSession(code, 'admin', {
    adminAuth: auth,
    enabled: unlocked,
  });

  const statusSummary = useMemo(
    () =>
      snapshot
        ? computeNewYearStatusSummary(snapshot.teams, snapshot.roundHistory ?? [])
        : null,
    [snapshot]
  );

  const playedIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of snapshot?.roundHistory ?? []) {
      set.add(r.questionId);
    }
    return set;
  }, [snapshot?.roundHistory]);

  const hasRevealedRound = Boolean(
    snapshot?.activeConfidenceRound?.status === 'revealed' ||
      snapshot?.activePortraitRound?.status === 'revealed' ||
      snapshot?.activeMatchRound?.status === 'revealed'
  );

  const hasAnyActiveRound = Boolean(
    snapshot?.activeConfidenceRound ||
      snapshot?.activePortraitRound ||
      snapshot?.activeMatchRound
  );

  const suggestedNext = useMemo(() => {
    if (!snapshot || hasAnyActiveRound) return null;
    const last = statusSummary?.lastRound;
    if (!last) return null;

    if (last.kind === 'portrait') {
      const list = snapshot.portraitQuestions ?? [];
      const curIdx = list.findIndex((q) => q.id === last.questionId);
      const next =
        (curIdx >= 0 ? list.slice(curIdx + 1).find((q) => !playedIds.has(q.id)) : undefined) ??
        list.find((q) => !playedIds.has(q.id));
      if (next) {
        return {
          label: `Nästa porträtt: ${next.name}`,
          action: { type: 'start_portrait_round' as const, questionId: next.id },
        };
      }
    } else if (last.kind === 'confidence') {
      const list = snapshot.confidenceQuestions ?? [];
      const curIdx = list.findIndex((q) => q.id === last.questionId);
      const next =
        (curIdx >= 0 ? list.slice(curIdx + 1).find((q) => !playedIds.has(q.id)) : undefined) ??
        list.find((q) => !playedIds.has(q.id));
      if (next) {
        const shortPrompt = next.prompt.length > 42 ? `${next.prompt.slice(0, 39).trimEnd()}…` : next.prompt;
        return {
          label: `Nästa intervallfråga: ${shortPrompt}`,
          action: {
            type: 'start_confidence_round' as const,
            questionId: next.id,
            timeLimitSec,
          },
        };
      }
    } else if (last.kind === 'match') {
      const list = snapshot.matchSets ?? [];
      const curIdx = list.findIndex((s) => s.id === last.questionId);
      const next =
        (curIdx >= 0 ? list.slice(curIdx + 1).find((s) => !playedIds.has(s.id)) : undefined) ??
        list.find((s) => !playedIds.has(s.id));
      if (next) {
        return {
          label: `Nästa: ${next.title}`,
          action: {
            type: 'start_match_round' as const,
            setId: next.id,
            timeLimitSec: matchTimeLimitSec,
          },
        };
      }
    }
    return null;
  }, [snapshot, hasAnyActiveRound, statusSummary?.lastRound, playedIds, timeLimitSec, matchTimeLimitSec]);

  useEffect(() => {
    if (snapshot) {
      rememberRecentGame({ code: snapshot.code, title: snapshot.title, role: 'admin' });
    }
  }, [snapshot?.code, snapshot?.title]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      const nextAuth: StoredNyarAdminAuth = { pin: pinInput.trim() };
      const res = await verifyNyarAdminAuth(code, nextAuth);
      saveAdminAuth(code, nextAuth);
      setAuth(nextAuth);
      setUnlocked(true);
      rememberRecentGame({ code: res.snapshot.code, title: res.snapshot.title, role: 'admin' });
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Fel PIN');
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (action: Parameters<typeof sendNyarAdminAction>[2]) => {
    if (!auth) return;
    setActionError(null);
    setBusy(true);
    try {
      await sendNyarAdminAction(code, auth, action);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Kunde inte utföra åtgärden');
    } finally {
      setBusy(false);
    }
  };

  if (verifyingSaved) {
    return (
      <div className="nyar-main nyar-main--narrow">
        <div className="nyar-card nyar-card--hero" style={{ textAlign: 'center', padding: '2rem' }}>
          Öppnar kontrollpanelen för <strong>{code.toUpperCase()}</strong>...
        </div>
      </div>
    );
  }

  if (!unlocked) {
    return (
      <div className="nyar-main nyar-main--narrow">
        <form className="nyar-card nyar-card--hero" onSubmit={handleUnlock} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Lock size={20} style={{ color: 'var(--nyar-gold)' }} />
            <h1 className="nyar-title" style={{ fontSize: '1.5rem' }}>Quizmaster — {code.toUpperCase()}</h1>
          </div>
          <p className="nyar-subtitle" style={{ margin: 0 }}>
            Ange spelets admin-PIN för att styra rum <strong>{code.toUpperCase()}</strong>.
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
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button className="nyar-btn nyar-btn--primary" type="submit" disabled={busy || !pinInput.trim()} style={{ flex: 1 }}>
              {busy ? 'Verifierar...' : 'Lås upp kontrollpanelen'}
            </button>
            <button type="button" className="nyar-btn" onClick={() => onNavigate('/nyar')}>
              Byt spel
            </button>
          </div>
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
            Rumskod: <strong style={{ color: 'var(--nyar-gold-soft)', fontFamily: 'monospace' }}>{code.toUpperCase()}</strong>
            {snapshot?.adminPin && (
              <>
                {' · '}PIN: <strong style={{ color: '#fff', fontFamily: 'monospace' }}>{snapshot.adminPin}</strong>
              </>
            )}
            {' · '}{snapshot?.connectedScreens ?? 0} storskärm(ar) · {snapshot?.teams.length ?? 0} lag
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="nyar-pill">
            <span className={`nyar-dot ${connected ? 'nyar-dot--online' : ''}`} />
            {connected ? 'Live' : 'Frånkopplad'}
          </span>
          <button
            type="button"
            className={`nyar-btn ${hasRevealedRound ? 'nyar-btn--primary' : ''}`}
            disabled={busy || (!hasAnyActiveRound && snapshot?.phase === 'active')}
            onClick={() => runAction({ type: 'show_standings' })}
            title="Visa statusskärm med ställning och statistik på TV:n"
          >
            <BarChart3 size={15} />
            {!hasAnyActiveRound && snapshot?.phase === 'active'
              ? 'Statusskärm visas'
              : 'Visa statusskärm'}
          </button>
          <a className="nyar-btn" href={getNyarUrl('tv', code)} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
            <Monitor size={15} />
            Öppna TV-vy
          </a>
          <a className="nyar-btn" href={`${getNyarUrl('team', code)}?fresh=1`} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
            <Smartphone size={15} />
            Öppna ny Lag-flik
          </a>
        </div>
      </div>

      {actionError && <div className="nyar-error">{actionError}</div>}

      {/* Statusskärm / Nästa steg-banner längst upp så flödet Resultat → Statusskärm → Nästa fråga alltid är ett klick bort */}
      {hasRevealedRound && (
        <div className="nyar-card nyar-admin-status-banner">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--nyar-gold-soft)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Resultat visas på TV:n
            </div>
            <div style={{ fontWeight: 700, fontSize: '1.05rem', marginTop: '0.15rem' }}>
              Redo för statusskärmen med ställning & rolig statistik?
            </div>
          </div>
          <button
            type="button"
            className="nyar-btn nyar-btn--primary"
            disabled={busy}
            onClick={() => runAction({ type: 'show_standings' })}
          >
            <BarChart3 size={16} />
            Visa statusskärm (ställning & statistik)
          </button>
        </div>
      )}

      {!hasAnyActiveRound && snapshot && snapshot.phase !== 'lobby' && (
        <div className="nyar-card nyar-admin-status-banner">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--nyar-gold-soft)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              {snapshot.phase === 'finished'
                ? 'Slutresultat visas på TV:n'
                : snapshot.phase === 'paused'
                  ? 'Paus & statusskärm visas på TV:n'
                  : 'Statusskärm visas på TV:n'}
              {statusSummary && statusSummary.roundsPlayed > 0
                ? ` · ${statusSummary.roundsPlayed} ${statusSummary.roundsPlayed === 1 ? 'fråga' : 'frågor'} spelade`
                : ''}
            </div>
            <div style={{ fontWeight: 700, fontSize: '1.02rem', marginTop: '0.18rem' }}>
              {statusSummary && statusSummary.standings.length > 0 && statusSummary.standings[0]!.team.score > 0
                ? statusSummary.isTiedForLead
                  ? `Delad ledning på ${statusSummary.standings[0]!.team.score} p`
                  : `Leder: ${statusSummary.standings[0]!.team.name} (${statusSummary.standings[0]!.team.score} p)`
                : 'Välj nästa fråga nedan när alla är redo!'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {suggestedNext && snapshot.phase !== 'finished' && (
              <button
                type="button"
                className="nyar-btn nyar-btn--primary"
                disabled={busy}
                onClick={() => runAction(suggestedNext.action)}
              >
                <Play size={15} />
                {suggestedNext.label}
              </button>
            )}
            {snapshot.phase !== 'finished' && (statusSummary?.roundsPlayed ?? 0) > 0 && (
              <button
                type="button"
                className="nyar-btn"
                disabled={busy}
                onClick={() => runAction({ type: 'set_phase', phase: 'finished' })}
              >
                <Trophy size={15} />
                Visa slutresultat
              </button>
            )}
          </div>
        </div>
      )}

      {/* Para ihop (Ansikte <-> Verk) – styrning */}
      <div className="nyar-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <Link2 size={18} style={{ color: 'var(--nyar-gold)' }} />
            Para ihop (Ansikte ↔ Verk · 2p/par + 2p full pott)
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>Timer:</span>
            {[
              { label: 'Av', value: null },
              { label: '45 s', value: 45 },
              { label: '60 s', value: 60 },
              { label: '90 s', value: 90 },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                className={`nyar-btn ${matchTimeLimitSec === opt.value ? 'nyar-btn--primary' : ''}`}
                style={{ padding: '0.3rem 0.6rem', fontSize: '0.8rem' }}
                onClick={() => setMatchTimeLimitSec(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {snapshot?.activeMatchRound && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
              padding: '0.95rem 1.05rem',
              borderRadius: '14px',
              background: 'rgba(251, 191, 36, 0.09)',
              border: '1px solid var(--nyar-border-strong)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '0.8rem', color: 'var(--nyar-gold-soft)', fontWeight: 700, textTransform: 'uppercase' }}>
                  Aktiv matchningsrunda ·{' '}
                  {snapshot.activeMatchRound.status === 'intro'
                    ? 'Intro visas (redo att starta)'
                    : snapshot.activeMatchRound.status === 'answering'
                      ? 'Svar öppna'
                      : snapshot.activeMatchRound.status === 'locked'
                        ? 'Låst'
                        : 'Avslöjad'}
                </div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem', marginTop: '0.2rem' }}>
                  {snapshot.activeMatchRound.title}
                </div>
                <div style={{ fontSize: '0.85rem', color: 'var(--nyar-text-muted)', marginTop: '0.2rem' }}>
                  {snapshot.activeMatchRound.status === 'intro'
                    ? 'Läs upp reglerna — klicka sedan Starta för att visa bilderna och dra igång timern.'
                    : `${snapshot.activeMatchRound.answeredTeamIds.length} / ${snapshot.teams.length} lag har skickat in`}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {snapshot.activeMatchRound.status === 'intro' && (
                  <button
                    type="button"
                    className="nyar-btn nyar-btn--primary"
                    disabled={busy}
                    onClick={() => runAction({ type: 'begin_match_answering' })}
                  >
                    <Play size={15} />
                    Starta runda (visa bilder & timer)
                  </button>
                )}
                {snapshot.activeMatchRound.status === 'answering' && (
                  <button
                    type="button"
                    className="nyar-btn"
                    disabled={busy}
                    onClick={() => runAction({ type: 'lock_match_round' })}
                  >
                    <Lock size={15} />
                    Lås svar
                  </button>
                )}
                {snapshot.activeMatchRound.status !== 'intro' && snapshot.activeMatchRound.status !== 'revealed' ? (
                  <button
                    type="button"
                    className="nyar-btn nyar-btn--primary"
                    disabled={busy}
                    onClick={() => runAction({ type: 'reveal_match_round' })}
                  >
                    <Eye size={15} />
                    Avslöja på TV & ge poäng
                  </button>
                ) : snapshot.activeMatchRound.status === 'revealed' ? (
                  <>
                    <button
                      type="button"
                      className="nyar-btn nyar-btn--primary"
                      disabled={busy}
                      onClick={() => runAction({ type: 'show_standings' })}
                    >
                      <BarChart3 size={15} />
                      Visa statusskärm
                    </button>
                    <button
                      type="button"
                      className="nyar-btn"
                      disabled={busy}
                      onClick={() => runAction({ type: 'reveal_match_round' })}
                    >
                      <RotateCcw size={15} />
                      Spela upp reveal igen
                    </button>
                  </>
                ) : null}
                {snapshot.activeMatchRound.status !== 'revealed' && (
                  <button
                    type="button"
                    className="nyar-btn nyar-btn--ghost"
                    disabled={busy}
                    onClick={() => runAction({ type: 'close_match_round' })}
                  >
                    <X size={15} />
                    Stäng
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="nyar-team-list">
          {(snapshot?.matchSets ?? []).map((set) => {
            const isCurrent = snapshot?.activeMatchRound?.setId === set.id;
            return (
              <div
                key={set.id}
                className="nyar-team-row"
                style={{ borderColor: isCurrent ? 'var(--nyar-gold)' : undefined }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', flexWrap: 'wrap' }}>
                    <span>{set.title}</span>
                    {playedIds.has(set.id) && (
                      <span className="nyar-played-badge">
                        <Check size={11} />
                        Spelad
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>
                    {set.pairs.map((p) => p.name).join(' · ')}
                  </div>
                </div>
                <button
                  type="button"
                  className={`nyar-btn ${isCurrent ? '' : 'nyar-btn--primary'}`}
                  style={{ flexShrink: 0, padding: '0.45rem 0.85rem', fontSize: '0.84rem' }}
                  disabled={busy}
                  onClick={() =>
                    runAction({
                      type: 'start_match_round',
                      setId: set.id,
                      timeLimitSec: matchTimeLimitSec,
                    })
                  }
                >
                  <Play size={14} />
                  Starta
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Porträtt-klarnaren (3 steg) – styrning */}
      <div className="nyar-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <ImageIcon size={18} style={{ color: 'var(--nyar-gold)' }} />
            Porträtt-klarnaren (3 steg · 10p / 6p / 3p)
          </h2>
          <span style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>
            {snapshot?.portraitQuestions?.length ?? 0} ikoner redo
          </span>
        </div>

        {snapshot?.activePortraitRound && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
              padding: '0.95rem 1.05rem',
              borderRadius: '14px',
              background: 'rgba(251, 191, 36, 0.09)',
              border: '1px solid var(--nyar-border-strong)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '0.8rem', color: 'var(--nyar-gold-soft)', fontWeight: 700, textTransform: 'uppercase' }}>
                  Aktivt porträtt ·{' '}
                  {snapshot.activePortraitRound.status === 'revealed'
                    ? 'Avslöjad'
                    : `Steg ${snapshot.activePortraitRound.step} av 3 (${PORTRAIT_STEPS[snapshot.activePortraitRound.step - 1]?.points ?? 0} p)`}
                </div>
                <div style={{ fontWeight: 700, fontSize: '1.08rem', marginTop: '0.2rem' }}>
                  {snapshot.activePortraitRound.answerName} ({snapshot.activePortraitRound.lifespan})
                </div>
                <div style={{ fontSize: '0.85rem', color: 'var(--nyar-text-muted)', marginTop: '0.2rem' }}>
                  {snapshot.activePortraitRound.lockedTeams.length} / {snapshot.teams.length} lag har låst in svar
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {snapshot.activePortraitRound.status === 'active' && snapshot.activePortraitRound.step < 3 && (
                  <button
                    type="button"
                    className="nyar-btn nyar-btn--primary"
                    disabled={busy}
                    onClick={() => runAction({ type: 'advance_portrait_step' })}
                  >
                    <ChevronRight size={15} />
                    Nästa steg → Steg {snapshot.activePortraitRound.step + 1} ({PORTRAIT_STEPS[snapshot.activePortraitRound.step]?.points} p)
                  </button>
                )}
                {snapshot.activePortraitRound.status === 'active' && (
                  <button
                    type="button"
                    className={`nyar-btn ${snapshot.activePortraitRound.step === 3 ? 'nyar-btn--primary' : ''}`}
                    disabled={busy}
                    onClick={() => runAction({ type: 'reveal_portrait_round' })}
                  >
                    <Eye size={15} />
                    Avslöja & ge poäng
                  </button>
                )}
                {snapshot.activePortraitRound.status === 'revealed' && (
                  <button
                    type="button"
                    className="nyar-btn nyar-btn--primary"
                    disabled={busy}
                    onClick={() => runAction({ type: 'show_standings' })}
                  >
                    <BarChart3 size={15} />
                    Visa statusskärm
                  </button>
                )}
                {snapshot.activePortraitRound.status !== 'revealed' && (
                  <button
                    type="button"
                    className="nyar-btn nyar-btn--ghost"
                    disabled={busy}
                    onClick={() => runAction({ type: 'close_portrait_round' })}
                  >
                    <X size={15} />
                    Stäng
                  </button>
                )}
              </div>
            </div>

            {(snapshot.activePortraitRound.results ?? []).length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                {(snapshot.activePortraitRound.results ?? []).map((r) => (
                  <span
                    key={r.teamId}
                    className="nyar-pill"
                    style={{
                      fontSize: '0.8rem',
                      borderColor: r.correct ? '#10e89b' : 'rgba(255, 77, 121, 0.5)',
                    }}
                  >
                    <span className="nyar-team-swatch" style={{ background: r.teamColor, width: 10, height: 10 }} />
                    {r.teamName}: “{r.guess}” ({r.correct ? `+${r.points}p` : 'fel'})
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="nyar-portrait-admin-grid">
          {(snapshot?.portraitQuestions ?? []).map((q) => {
            const isCurrent = snapshot?.activePortraitRound?.questionId === q.id;
            return (
              <div
                key={q.id}
                className="nyar-team-row"
                style={{
                  borderColor: isCurrent ? 'var(--nyar-gold)' : undefined,
                  padding: '0.55rem 0.7rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                  <img
                    src={q.imageUrl}
                    alt={q.name}
                    style={{ width: 38, height: 38, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center' }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{q.name}</span>
                      {playedIds.has(q.id) && (
                        <span className="nyar-played-badge" style={{ flexShrink: 0 }}>
                          <Check size={10} />
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--nyar-text-muted)' }}>{q.lifespan}</div>
                  </div>
                </div>
                <button
                  type="button"
                  className={`nyar-btn ${isCurrent ? '' : 'nyar-btn--primary'}`}
                  style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem', flexShrink: 0 }}
                  disabled={busy}
                  onClick={() => runAction({ type: 'start_portrait_round', questionId: q.id })}
                >
                  <Play size={13} />
                  Starta
                </button>
              </div>
            );
          })}
        </div>
      </div>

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
                  <>
                    <button
                      type="button"
                      className="nyar-btn nyar-btn--primary"
                      disabled={busy}
                      onClick={() => runAction({ type: 'show_standings' })}
                    >
                      <BarChart3 size={15} />
                      Visa statusskärm
                    </button>
                    <button
                      type="button"
                      className="nyar-btn"
                      disabled={busy}
                      onClick={() => runAction({ type: 'reveal_confidence_round' })}
                    >
                      <RotateCcw size={15} />
                      Spela upp reveal igen
                    </button>
                  </>
                )}
                {snapshot.activeConfidenceRound.status !== 'revealed' && (
                  <button
                    type="button"
                    className="nyar-btn nyar-btn--ghost"
                    disabled={busy}
                    onClick={() => runAction({ type: 'close_confidence_round' })}
                  >
                    <X size={15} />
                    Stäng fråga
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: '0.88rem', color: 'var(--nyar-text-muted)' }}>
            Välj en fråga nedan för att skicka ut den till alla lag och storskärmen.
          </div>
        )}

        <div className="nyar-team-list" style={{ maxHeight: '420px', overflowY: 'auto', paddingRight: '0.2rem' }}>
          {(snapshot?.confidenceQuestions ?? []).map((q, idx) => {
            const isCurrent = snapshot?.activeConfidenceRound?.questionId === q.id;
            return (
              <div
                key={q.id}
                className="nyar-team-row"
                style={{ borderColor: isCurrent ? 'var(--nyar-gold)' : undefined }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>
                    <span style={{ color: 'var(--nyar-text-muted)', marginRight: '0.4rem' }}>{idx + 1}.</span>
                    {q.prompt}
                    {playedIds.has(q.id) && (
                      <span className="nyar-played-badge">
                        <Check size={11} />
                        Spelad
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>
                    Facit: {formatNyarNumber(q.answer)} {q.unit}
                  </div>
                </div>
                <button
                  type="button"
                  className={`nyar-btn ${isCurrent ? '' : 'nyar-btn--primary'}`}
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
            );
          })}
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
