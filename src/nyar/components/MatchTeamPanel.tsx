import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Lock, Monitor, Send, Sparkles } from 'lucide-react';
import type { NewYearMatchRoundView } from '../../../shared/newYearQuiz.ts';
import { submitMatchAnswer, type StoredNyarTeamSession } from '../nyarClient.ts';

interface MatchTeamPanelProps {
  code: string;
  round: NewYearMatchRoundView;
  session: StoredNyarTeamSession;
}

const PAIR_BADGE_COLORS = [
  '#fbbf24',
  '#00d4ff',
  '#ff4d79',
  '#10e89b',
  '#b37cff',
  '#ff8c2b',
  '#38bdf8',
  '#f472b6',
] as const;

export const MatchTeamPanel: React.FC<MatchTeamPanelProps> = ({ code, round, session }) => {
  const [mapping, setMapping] = useState<Record<string, string>>(
    () => round.mySubmission?.mapping ?? {}
  );
  const [selectedPortraitId, setSelectedPortraitId] = useState<string | null>(null);
  const [selectedWorkId, setSelectedWorkId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setMapping(round.mySubmission?.mapping ?? {});
    setSelectedPortraitId(null);
    setSelectedWorkId(null);
    setFeedback(null);
    setError(null);
  }, [round.setId, round.startedAt]);

  useEffect(() => {
    const needsTimer = Boolean(round.endsAt && round.status === 'answering');
    const needsRevealWait = Boolean(
      round.status === 'revealed' && round.revealAnswerAt && Date.now() < round.revealAnswerAt
    );
    if (!needsTimer && !needsRevealWait) return;

    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [round.endsAt, round.status, round.revealAnswerAt, round.revealNonce]);

  const remainingSec = round.endsAt ? Math.max(0, Math.ceil((round.endsAt - now) / 1000)) : null;
  const timerExpired = remainingSec !== null && remainingSec <= 0;
  const hasSubmitted = Boolean(round.mySubmission);
  const isLockedForTeam =
    round.status !== 'answering' || (timerExpired && hasSubmitted);

  const isWaitingForTvReveal =
    round.status === 'revealed' &&
    round.revealAnswerAt !== null &&
    now < round.revealAnswerAt;
  const canShowMobileResult = round.status === 'revealed' && !isWaitingForTvReveal;

  const myResult = useMemo(() => {
    if (!canShowMobileResult || !round.results) return null;
    return round.results.find((r) => r.teamId === session.teamId) ?? null;
  }, [canShowMobileResult, round.results, session.teamId]);

  const workIndexById = useMemo(() => {
    const map = new Map<string, number>();
    round.works.forEach((w, idx) => map.set(w.workId, idx));
    return map;
  }, [round.works]);

  const portraitByWork = useMemo(() => {
    const map = new Map<string, string>();
    for (const [pId, wId] of Object.entries(mapping)) {
      map.set(wId, pId);
    }
    return map;
  }, [mapping]);

  const linkPair = (portraitId: string, workId: string) => {
    setMapping((prev) => {
      const next = { ...prev };
      // Frigör om verket redan var kopplat till ett annat porträtt
      for (const [k, v] of Object.entries(next)) {
        if (v === workId) delete next[k];
      }
      next[portraitId] = workId;
      return next;
    });
    setSelectedPortraitId(null);
    setSelectedWorkId(null);
    setFeedback(null);
  };

  const handlePortraitClick = (portraitId: string) => {
    if (isLockedForTeam) return;
    if (selectedWorkId) {
      linkPair(portraitId, selectedWorkId);
      return;
    }
    if (selectedPortraitId === portraitId) {
      setSelectedPortraitId(null);
      return;
    }
    setSelectedPortraitId(portraitId);
  };

  const handleWorkClick = (workId: string) => {
    if (isLockedForTeam) return;
    if (selectedPortraitId) {
      linkPair(selectedPortraitId, workId);
      return;
    }
    if (selectedWorkId === workId) {
      setSelectedWorkId(null);
      return;
    }
    setSelectedWorkId(workId);
  };

  const pairedCount = Object.keys(mapping).length;
  const totalPairs = round.portraits.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pairedCount === 0 || isLockedForTeam) return;
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await submitMatchAnswer(code, session.teamToken, {
        teamId: session.teamId,
        mapping,
      });
      setFeedback('Ihopparning sparad!');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Kunde inte spara svar');
    } finally {
      setSubmitting(false);
    }
  };

  const distractorCount = Math.max(0, round.workCount - round.pairCount);

  const workLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const w of round.works) {
      map.set(w.workId, w.workLabel);
    }
    for (const p of round.solutionPairs ?? []) {
      map.set(p.id, p.workLabel);
    }
    return map;
  }, [round.works, round.solutionPairs]);

  if (round.status === 'intro') {
    return (
      <div className="nyar-card nyar-card--hero nyar-conf-mobile-card" style={{ gap: '0.85rem', padding: '1.25rem 1.05rem', textAlign: 'center' }}>
        <div style={{ fontSize: '0.76rem', fontWeight: 800, letterSpacing: '0.09em', color: 'var(--nyar-gold)' }}>
          PARA IHOP · 2026
        </div>
        <h2 className="nyar-conf-prompt" style={{ fontSize: '1.25rem' }}>
          {round.title}
        </h2>
        <p style={{ margin: 0, fontSize: '0.96rem', lineHeight: 1.5, color: '#e2e8f0' }}>
          Följande personer lämnade oss under 2026. Kan du para ihop rätt person med rätt verk? Det är{' '}
          <strong style={{ color: '#fbbf24' }}>{round.pairCount} personer</strong> och{' '}
          <strong style={{ color: '#fbbf24' }}>{round.workCount} olika verk</strong>
          {distractorCount > 0 ? (
            <>
              , så <strong style={{ color: '#fbbf24' }}>{distractorCount} är villospår</strong>
            </>
          ) : null}
          . Varje rätt svar ger <strong style={{ color: '#10e89b' }}>2 p</strong>.
        </p>
        <div style={{ fontSize: '0.84rem', color: 'var(--nyar-gold-soft)', fontWeight: 700, paddingTop: '0.2rem' }}>
          Gör er redo — spelet startar strax!
        </div>
      </div>
    );
  }

  return (
    <div className="nyar-card nyar-card--hero nyar-conf-mobile-card nyar-match-mobile-card">
      <div className="nyar-conf-toprow">
        <h2 className="nyar-conf-prompt" style={{ fontSize: '1rem' }}>{round.title}</h2>
        {remainingSec !== null && round.status === 'answering' && (
          <span
            className="nyar-pill"
            style={{
              padding: '0.18rem 0.55rem',
              fontSize: '0.76rem',
              borderColor: remainingSec <= 10 ? 'rgba(255, 77, 121, 0.8)' : undefined,
              color: remainingSec <= 10 ? '#ffd6e0' : 'var(--nyar-gold-soft)',
            }}
          >
            <Clock size={13} />
            {timerExpired ? 'Tiden ute!' : `${remainingSec} s`}
          </span>
        )}
        {round.status === 'locked' && (
          <span className="nyar-pill" style={{ padding: '0.18rem 0.55rem', fontSize: '0.74rem' }}>
            <Lock size={12} />
            Låst
          </span>
        )}
        {isWaitingForTvReveal && (
          <span className="nyar-pill nyar-pill--gold" style={{ padding: '0.18rem 0.55rem', fontSize: '0.74rem' }}>
            <Monitor size={12} />
            Titta på TV:n!
          </span>
        )}
        {canShowMobileResult && (
          <span className="nyar-pill nyar-pill--gold" style={{ padding: '0.18rem 0.55rem', fontSize: '0.74rem' }}>
            <Sparkles size={12} />
            Facit
          </span>
        )}
      </div>

      {!isWaitingForTvReveal && !canShowMobileResult && (
        <p className="nyar-conf-hint" style={{ margin: '-0.3rem 0 0' }}>
          Tryck ansikte → verk{distractorCount > 0 ? ` (${distractorCount} villospår)` : ''}
        </p>
      )}

      {isWaitingForTvReveal ? (
        <div className="nyar-tv-watch-card">
          <Monitor size={30} style={{ color: 'var(--nyar-gold)' }} />
          <div style={{ fontWeight: 800, fontSize: '1.08rem', color: '#fffaf0' }}>
            Titta på storskärmen!
          </div>
          <div style={{ fontSize: '0.86rem', color: 'var(--nyar-text-muted)' }}>
            Paren avslöjas ett efter ett på TV:n — ert resultat visas här direkt efteråt.
          </div>
        </div>
      ) : canShowMobileResult ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {myResult ? (
            <div
              className="nyar-team-row"
              style={{
                borderColor: myResult.points > 0 ? 'rgba(16, 232, 155, 0.75)' : 'rgba(255, 77, 121, 0.45)',
                background: myResult.points > 0 ? 'rgba(16, 232, 155, 0.14)' : 'rgba(255, 77, 121, 0.08)',
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                  {myResult.fullSweep
                    ? '★ Full pott! (+2 p bonus)'
                    : `${myResult.correctCount} av ${myResult.totalPairs} rätt par!`}
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--nyar-text-muted)' }}>
                  2 p per rätt par{myResult.fullSweep ? ' + 2 p fullpott' : ''}
                </div>
              </div>
              <span className="nyar-pill nyar-pill--gold" style={{ fontSize: '1rem' }}>
                +{myResult.points} p
              </span>
            </div>
          ) : (
            <div className="nyar-subtitle" style={{ fontSize: '0.86rem' }}>
              Ert lag hann inte skicka in någon ihopparning.
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            {(round.solutionPairs ?? []).map((pair) => {
              const hit = myResult?.correctPairIds.includes(pair.id);
              const myWorkId = round.mySubmission?.mapping?.[pair.id];
              const myWorkLabel = myWorkId ? workLabelById.get(myWorkId) : undefined;
              return (
                <div
                  key={pair.id}
                  className="nyar-team-row"
                  style={{
                    padding: '0.45rem 0.6rem',
                    borderColor: hit ? 'rgba(16, 232, 155, 0.6)' : undefined,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
                    <img
                      src={pair.imageUrl}
                      alt={pair.name}
                      style={{ width: 38, height: 48, borderRadius: 8, objectFit: 'cover', objectPosition: 'center 20%', flexShrink: 0 }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{pair.name}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--nyar-gold-soft)' }}>{pair.workLabel}</div>
                      {!hit && myWorkLabel && (
                        <div style={{ fontSize: '0.72rem', color: '#fda4af' }}>
                          Ert val: {myWorkLabel}
                        </div>
                      )}
                    </div>
                  </div>
                  <span style={{ fontSize: '0.84rem', fontWeight: 800, color: hit ? '#10e89b' : '#94a3b8' }}>
                    {hit ? '✓ +2p' : '–'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="nyar-conf-form">
          {timerExpired && !hasSubmitted && round.status === 'answering' && (
            <div className="nyar-announcement" style={{ padding: '0.55rem 0.75rem', fontSize: '0.82rem' }}>
              Tiden är ute — skicka in snabbt innan rundan låses!
            </div>
          )}

          {/* Porträtt-rutor */}
          <div className={`nyar-match-mobile-portraits ${totalPairs > 4 ? 'nyar-match-mobile-portraits--4col' : ''}`}>
            {round.portraits.map((p, idx) => {
              const linkedWorkId = mapping[p.id];
              const linkedWorkIdx = linkedWorkId !== undefined ? workIndexById.get(linkedWorkId) : undefined;
              const badgeColor =
                linkedWorkIdx !== undefined
                  ? PAIR_BADGE_COLORS[linkedWorkIdx % PAIR_BADGE_COLORS.length]
                  : undefined;
              const selected = selectedPortraitId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={isLockedForTeam}
                  className={`nyar-match-portrait-btn ${selected ? 'nyar-match-portrait-btn--selected' : ''}`}
                  style={badgeColor && !selected ? { borderColor: badgeColor } : undefined}
                  onClick={() => handlePortraitClick(p.id)}
                >
                  <img
                    src={p.imageUrl}
                    alt={`Porträtt ${idx + 1}`}
                    className="nyar-match-portrait-thumb"
                  />
                  <span className="nyar-match-num-tag">{idx + 1}</span>
                  {linkedWorkIdx !== undefined && (
                    <span
                      className="nyar-match-link-badge"
                      style={{ background: badgeColor, color: '#080d1e' }}
                    >
                      {String.fromCharCode(65 + linkedWorkIdx)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Verkkort i kompakt 2-kolumns rutnät */}
          <div className="nyar-match-works-grid">
            {round.works.map((w, idx) => {
              const letter = String.fromCharCode(65 + idx);
              const linkedPortraitId = portraitByWork.get(w.workId);
              const linkedPortraitNum =
                linkedPortraitId !== undefined
                  ? round.portraits.findIndex((p) => p.id === linkedPortraitId) + 1
                  : null;
              const badgeColor = PAIR_BADGE_COLORS[idx % PAIR_BADGE_COLORS.length]!;
              const selected = selectedWorkId === w.workId;

              return (
                <button
                  key={w.workId}
                  type="button"
                  disabled={isLockedForTeam}
                  className={`nyar-match-work-btn ${selected ? 'nyar-match-work-btn--selected' : ''}`}
                  style={linkedPortraitNum ? { borderColor: badgeColor } : undefined}
                  onClick={() => handleWorkClick(w.workId)}
                >
                  <span
                    className="nyar-match-letter-pill"
                    style={{ background: badgeColor, color: '#080d1e' }}
                  >
                    {letter}
                  </span>
                  <span className="nyar-match-work-text">{w.workLabel}</span>
                  {linkedPortraitNum && (
                    <span className="nyar-match-work-num" style={{ borderColor: badgeColor }}>
                      #{linkedPortraitNum}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {error && <div className="nyar-error" style={{ padding: '0.45rem 0.7rem', fontSize: '0.84rem' }}>{error}</div>}

          <div className="nyar-conf-submit-row">
            <button
              className="nyar-btn nyar-btn--primary"
              type="submit"
              disabled={isLockedForTeam || submitting || pairedCount === 0}
              style={{ width: '100%', padding: '0.68rem 0.9rem', fontSize: '0.94rem' }}
            >
              {feedback && !submitting ? <Check size={16} /> : <Send size={16} />}
              {isLockedForTeam
                ? 'Svaret är låst'
                : submitting
                  ? 'Sparar...'
                  : hasSubmitted
                    ? `Uppdatera (${pairedCount}/${totalPairs} parade)`
                    : `Skicka in (${pairedCount}/${totalPairs} parade)`}
            </button>
            {feedback && (
              <div className="nyar-conf-saved-note">
                <Check size={14} />
                <span>{feedback} Du kan ändra tills rundan låses.</span>
              </div>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
