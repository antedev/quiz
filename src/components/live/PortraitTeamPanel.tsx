import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Lock, Search, Send, Sparkles, X } from 'lucide-react';
import { loc, type Lang, type Person } from '../../types/person.ts';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import {
  PORTRAIT_STEPS,
  getPortraitStepPoints,
  normalizePortraitGuess,
} from '../../../shared/partyMechanics.ts';
import { createPersonSearchIndex, searchPeopleForgiving } from '../../engine/fuzzySearch.ts';
import { formatLiveActionError, sendTeamPortraitAnswer } from '../../engine/liveClient.ts';
import { PixelatedPortrait } from './PixelatedPortrait.tsx';

interface PortraitTeamPanelProps {
  snapshot: LiveRoomSnapshot;
  teamToken: string;
  allPeople: Person[];
  lang: Lang;
  clockOffsetMs: number;
  onSnapshotUpdate: (next: LiveRoomSnapshot) => void;
}

export const PortraitTeamPanel: React.FC<PortraitTeamPanelProps> = ({
  snapshot,
  teamToken,
  allPeople,
  lang,
  clockOffsetMs,
  onSnapshotUpdate,
}) => {
  const isSv = lang === 'sv';
  const round = snapshot.activePortraitRound;
  const [query, setQuery] = useState('');
  const [selectedPersonId, setSelectedPersonId] = useState<string | undefined>(undefined);
  const [showDropdown, setShowDropdown] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);

  // Slå ihop alla 8 072 personer i Livslinjen med eventuella egna namn från frågebatteriet
  const searchIndex = useMemo(() => {
    const customNames = snapshot.customSearchNames ?? [];
    if (customNames.length === 0) return createPersonSearchIndex(allPeople);
    const existingNames = new Set(
      allPeople.map((p) => normalizePortraitGuess(loc(p.name, lang)))
    );
    const extras: Person[] = [];
    customNames.forEach((name, idx) => {
      const norm = normalizePortraitGuess(name);
      if (!norm || existingNames.has(norm)) return;
      extras.push({
        id: `custom-name-${idx}`,
        name: { sv: name, en: name },
        description: { sv: '', en: '' },
        tier: 'standard',
        swedish: false,
        gender: 'unknown',
        birthDate: { year: 2000, precision: 'year' },
        deathDate: null,
        birthPlace: null,
        deathPlace: null,
        citizenships: [],
        occupations: [],
        notableWorks: [],
        categories: [],
        image: null,
      } as unknown as Person);
    });
    return createPersonSearchIndex([...allPeople, ...extras]);
  }, [allPeople, snapshot.customSearchNames, lang]);

  useEffect(() => {
    setQuery('');
    setSelectedPersonId(undefined);
    setShowDropdown(false);
    setError(null);
    setSavedMsg(null);
  }, [round?.questionId, round?.startedAt]);

  useEffect(() => {
    if (!round || round.status !== 'active' || !round.stepEndsAt) return;
    setNow(Date.now() + clockOffsetMs);
    const id = window.setInterval(() => setNow(Date.now() + clockOffsetMs), 200);
    return () => window.clearInterval(id);
  }, [round?.status, round?.step, round?.stepEndsAt, clockOffsetMs]);

  const suggestions = useMemo(() => {
    if (query.trim().length < 2) return [];
    // Spoiler-fritt: visa ENBART namnen i listan (inga årtal eller yrken!)
    return searchPeopleForgiving(query, searchIndex, 8).map((p) => ({
      id: p.id.startsWith('custom-name-') ? undefined : p.id,
      name: loc(p.name, lang),
    }));
  }, [query, searchIndex, lang]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query, suggestions.length]);

  if (!round) return null;

  const stepConfig = PORTRAIT_STEPS.find((s) => s.step === round.step) ?? PORTRAIT_STEPS[0]!;
  const isRevealed = round.status === 'revealed';
  const isLocked = round.status === 'locked';
  const isPaused = round.pausedRemainingMs !== null;
  const remainingSec = isPaused
    ? Math.max(0, Math.ceil((round.pausedRemainingMs ?? 0) / 1000))
    : round.stepEndsAt !== null
      ? Math.max(0, Math.ceil((round.stepEndsAt - now) / 1000))
      : null;

  const mySub = round.mySubmission ?? null;
  const myResult = useMemo(() => {
    if (!isRevealed || !round.results || !snapshot.selfTeam) return null;
    return round.results.find((r) => r.teamId === snapshot.selfTeam!.id) ?? null;
  }, [isRevealed, round.results, snapshot.selfTeam]);

  const trimmedQuery = query.trim();
  const activeSuggestion =
    !selectedPersonId && showDropdown && suggestions.length > 0
      ? (suggestions[highlightedIndex] ?? suggestions[0] ?? null)
      : null;
  const effectiveName = activeSuggestion ? activeSuggestion.name : trimmedQuery;
  const effectivePersonId = activeSuggestion ? activeSuggestion.id : selectedPersonId;
  const isSameAsActive = Boolean(
    mySub &&
      effectiveName &&
      ((effectivePersonId && mySub.personId && effectivePersonId === mySub.personId) ||
        normalizePortraitGuess(effectiveName) === normalizePortraitGuess(mySub.guess))
  );

  const handleSubmit = async (guessName: string, personId?: string) => {
    const clean = guessName.trim();
    if (!clean || round.status !== 'active' || isPaused) return;
    setSubmitting(true);
    setError(null);
    setSavedMsg(null);
    try {
      const next = await sendTeamPortraitAnswer(snapshot.code, teamToken, clean, personId);
      onSnapshotUpdate(next);
      setQuery('');
      setSelectedPersonId(undefined);
      setShowDropdown(false);
      setSavedMsg(isSv ? 'Svar sparat!' : 'Answer saved!');
    } catch (err) {
      setError(formatLiveActionError(err, isSv));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main style={{ flex: 1, padding: '14px', maxWidth: '520px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div
        style={{
          background: '#fff',
          border: '1.5px solid var(--border-color)',
          borderRadius: '18px',
          padding: '16px',
          boxShadow: 'var(--shadow-md)',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <span
            style={{
              padding: '4px 10px',
              borderRadius: '999px',
              background: '#eff6ff',
              color: '#1d4ed8',
              fontWeight: 800,
              fontSize: '0.76rem',
            }}
          >
            🖼️ {isSv ? 'Vem är det?' : 'Who is it?'}
          </span>

          {isRevealed ? (
            <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#fef3c7', color: '#92400e', fontWeight: 800, fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Sparkles size={13} />
              {isSv ? 'Facit avslöjat' : 'Revealed'}
            </span>
          ) : isLocked ? (
            <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#f1f5f9', color: '#334155', fontWeight: 800, fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Lock size={13} />
              {isSv ? 'Låst' : 'Locked'}
            </span>
          ) : (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0f172a' }}>
                {stepConfig.label}/3 · <strong style={{ color: '#2563eb' }}>{stepConfig.points} p</strong>
              </span>
              {remainingSec !== null && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: '3px 8px',
                    borderRadius: '8px',
                    background: isPaused ? '#fef3c7' : (round.step === 3 ? remainingSec <= 10 : remainingSec <= 5) ? '#fef2f2' : '#0f172a',
                    color: isPaused ? '#92400e' : (round.step === 3 ? remainingSec <= 10 : remainingSec <= 5) ? '#b91c1c' : '#fff',
                    fontFamily: 'ui-monospace, monospace',
                    fontWeight: 900,
                    fontSize: '0.8rem',
                  }}
                >
                  <Clock size={12} />
                  {isPaused ? (isSv ? 'PAUS' : 'PAUSE') : `${remainingSec}s`}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Porträtt + ledtrådar */}
        <div style={{ display: 'grid', gridTemplateColumns: '104px 1fr', gap: '12px', alignItems: 'start' }}>
          <div
            style={{
              width: '104px',
              aspectRatio: '3 / 4',
              borderRadius: '12px',
              overflow: 'hidden',
              border: `2px solid ${isRevealed ? '#f59e0b' : '#cbd5e1'}`,
            }}
          >
            <PixelatedPortrait
              key={round.questionId}
              src={round.imageUrl}
              alt={isRevealed && round.answerName ? round.answerName : 'Hemligt porträtt'}
              stepConfig={stepConfig}
              revealed={isRevealed}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {round.visibleClues.map((clue, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '7px',
                  padding: '7px 9px',
                  borderRadius: '10px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  fontSize: '0.8rem',
                  lineHeight: 1.32,
                  color: '#1e293b',
                }}
              >
                <span
                  style={{
                    padding: '1px 6px',
                    borderRadius: '6px',
                    background: '#dbeafe',
                    color: '#1e3a8a',
                    fontWeight: 900,
                    fontSize: '0.7rem',
                    flexShrink: 0,
                  }}
                >
                  {PORTRAIT_STEPS[idx]!.points}p
                </span>
                <span>{clue}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Aktivt svar-banner (pågår eller låst) */}
        {!isRevealed && mySub && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '12px',
              background: '#eff6ff',
              border: '1.5px solid #93c5fd',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ fontWeight: 800, fontSize: '0.88rem', color: '#1e3a8a' }}>
                <Check size={14} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
                {isSv ? 'Aktivt svar:' : 'Active answer:'} <strong>{mySub.guess}</strong>
              </span>
              <span style={{ fontWeight: 900, fontSize: '0.78rem', color: '#1d4ed8', whiteSpace: 'nowrap' }}>
                S{mySub.submittedStep} · {getPortraitStepPoints(mySub.submittedStep)} p
              </span>
            </div>
            {round.status === 'active' && (
              <div style={{ fontSize: '0.74rem', color: '#3b82f6', fontWeight: 600 }}>
                {isSv
                  ? `Låt stå för ${getPortraitStepPoints(mySub.submittedStep)} p — eller byt namn nedan för ${stepConfig.points} p. Bara ert sista svar gäller!`
                  : `Keep for ${getPortraitStepPoints(mySub.submittedStep)} pts — or pick a new name below for ${stepConfig.points} pts. Only your last answer counts!`}
              </div>
            )}
          </div>
        )}

        {isRevealed ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div
              style={{
                padding: '14px',
                borderRadius: '14px',
                background: '#fffbeb',
                border: '1.5px solid #fcd34d',
              }}
            >
              <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#92400e' }}>
                {round.memorialLabel ? `${round.memorialLabel} · ${round.lifespan}` : round.lifespan}
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#0f172a', marginTop: '2px' }}>
                {round.answerName}
              </div>
              {round.summary && (
                <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: '#475569' }}>{round.summary}</p>
              )}
            </div>

            {myResult ? (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '12px',
                  background: myResult.correct ? '#f0fdf4' : '#fef2f2',
                  border: `1.5px solid ${myResult.correct ? '#86efac' : '#fecaca'}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: '0.94rem', color: myResult.correct ? '#166534' : '#991b1b' }}>
                    {myResult.correct ? (
                      <>
                        <Check size={15} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
                        {isSv ? 'Rätt person!' : 'Correct!'}
                      </>
                    ) : (
                      <>
                        <X size={15} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
                        {isSv ? 'Inte rätt denna gång' : 'Not right this time'}
                      </>
                    )}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#475569' }}>
                    “{myResult.guess}” ({isSv ? 'Steg' : 'Step'} {myResult.submittedStep})
                  </div>
                </div>
                <span style={{ fontWeight: 900, fontSize: '1.08rem', color: myResult.correct ? '#166534' : '#64748b' }}>
                  +{myResult.points} p
                </span>
              </div>
            ) : (
              <div style={{ fontSize: '0.86rem', color: '#64748b', textAlign: 'center' }}>
                {isSv ? 'Ert lag skickade inte in något svar.' : 'Your team did not submit an answer.'}
              </div>
            )}
          </div>
        ) : isLocked ? (
          <div style={{ textAlign: 'center', padding: '12px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #cbd5e1', color: '#334155', fontWeight: 700, fontSize: '0.88rem' }}>
            {isSv ? 'Tiden är ute — titta på storskärmen för avslöjandet!' : 'Time is up — watch the big screen for the reveal!'}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!effectiveName || isSameAsActive) return;
              void handleSubmit(effectiveName, effectivePersonId);
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '8px', position: 'relative' }}
          >
            <div style={{ position: 'relative' }}>
              <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#64748b', pointerEvents: 'none' }} />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelectedPersonId(undefined);
                  setShowDropdown(true);
                  setError(null);
                  setSavedMsg(null);
                }}
                onFocus={() => setShowDropdown(true)}
                onKeyDown={(e) => {
                  if (showDropdown && suggestions.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setHighlightedIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
                      return;
                    }
                  }
                  if (e.key === 'Escape') {
                    setShowDropdown(false);
                  }
                }}
                placeholder={mySub ? (isSv ? 'Byt gissning — sök nytt namn...' : 'Change guess — search name...') : isSv ? 'Sök personens namn...' : 'Search name...'}
                autoComplete="off"
                disabled={isPaused || submitting}
                style={{
                  width: '100%',
                  minHeight: '46px',
                  padding: '10px 12px 10px 38px',
                  borderRadius: '12px',
                  border: '1.5px solid #cbd5e1',
                  background: '#fff',
                  fontSize: '0.96rem',
                  fontWeight: 700,
                  color: '#0f172a',
                  outline: 'none',
                }}
              />
            </div>

            {/* Spoiler-fri förslagslista: bara namn */}
            {showDropdown && suggestions.length > 0 && (
              <div
                role="listbox"
                style={{
                  background: '#fff',
                  border: '1.5px solid #93c5fd',
                  borderRadius: '12px',
                  boxShadow: '0 10px 26px rgba(15, 23, 42, 0.14)',
                  overflow: 'hidden',
                  maxHeight: '220px',
                  overflowY: 'auto',
                }}
              >
                {suggestions.map((s, idx) => {
                  const isHighlighted = idx === highlightedIndex && !selectedPersonId;
                  const rowIsSameAsActive = Boolean(
                    mySub &&
                      ((s.id && mySub.personId && s.id === mySub.personId) ||
                        normalizePortraitGuess(s.name) === normalizePortraitGuess(mySub.guess))
                  );
                  return (
                    <button
                      key={`${s.id ?? s.name}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        if (rowIsSameAsActive) {
                          setQuery(s.name);
                          setSelectedPersonId(s.id);
                          setShowDropdown(false);
                          return;
                        }
                        void handleSubmit(s.name, s.id);
                      }}
                      style={{
                        width: '100%',
                        padding: '11px 14px',
                        textAlign: 'left',
                        border: 'none',
                        borderBottom: idx < suggestions.length - 1 ? '1px solid #f1f5f9' : 'none',
                        background: isHighlighted ? '#eff6ff' : '#fff',
                        color: '#0f172a',
                        fontWeight: isHighlighted ? 800 : 700,
                        fontSize: '0.92rem',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {s.name}
                      </span>
                      {rowIsSameAsActive ? (
                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', flexShrink: 0 }}>
                          {isSv ? 'Vald' : 'Active'}
                        </span>
                      ) : isHighlighted ? (
                        <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#1d4ed8', background: '#dbeafe', padding: '2px 7px', borderRadius: '999px', flexShrink: 0 }}>
                          {isSv ? '↵ Gissa' : '↵ Guess'}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}

            {error && (
              <div style={{ padding: '7px 10px', borderRadius: '9px', background: '#fef2f2', color: '#991b1b', fontSize: '0.8rem', fontWeight: 700 }}>
                {error}
              </div>
            )}
            {savedMsg && !error && (
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#166534', textAlign: 'center' }}>
                ✓ {savedMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || isPaused || !effectiveName || isSameAsActive}
              style={{
                minHeight: '46px',
                borderRadius: '12px',
                border: 'none',
                background:
                  !effectiveName || isSameAsActive || isPaused
                    ? '#94a3b8'
                    : 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                color: '#fff',
                fontWeight: 800,
                fontSize: '0.96rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '7px',
                padding: '0 14px',
                cursor: !effectiveName || isSameAsActive || isPaused ? 'default' : 'pointer',
              }}
            >
              <Send size={15} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {isSameAsActive
                  ? isSv
                    ? `Redan ert svar (Steg ${mySub!.submittedStep})`
                    : 'Already selected'
                  : activeSuggestion
                    ? mySub
                      ? isSv
                        ? `Byt till "${activeSuggestion.name}" (${stepConfig.points} p)`
                        : `Switch to "${activeSuggestion.name}" (${stepConfig.points} pts)`
                      : isSv
                        ? `Skicka "${activeSuggestion.name}" (${stepConfig.points} p)`
                        : `Submit "${activeSuggestion.name}" (${stepConfig.points} pts)`
                    : mySub
                      ? isSv
                        ? `Byt svar (Steg ${round.step} · ${stepConfig.points} p)`
                        : `Change answer (${stepConfig.points} pts)`
                      : isSv
                        ? `Skicka svar (${stepConfig.points} p)`
                        : `Submit (${stepConfig.points} pts)`}
              </span>
            </button>
          </form>
        )}
      </div>
    </main>
  );
};
