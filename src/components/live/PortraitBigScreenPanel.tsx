import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Lock, X } from 'lucide-react';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';
import { TestQuestionBanner } from './TestQuestionBanner.tsx';
import { PORTRAIT_STEPS, getPortraitStepPoints } from '../../../shared/partyMechanics.ts';
import { PixelatedPortrait } from './PixelatedPortrait.tsx';

interface PortraitBigScreenPanelProps {
  snapshot: LiveRoomSnapshot;
  isSv: boolean;
  clockOffsetMs: number;
  utilityBar: React.ReactNode;
}

export const PortraitBigScreenPanel: React.FC<PortraitBigScreenPanelProps> = ({
  snapshot,
  isSv,
  clockOffsetMs,
  utilityBar,
}) => {
  const round = snapshot.activePortraitRound;
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);

  useEffect(() => {
    if (!round || round.status !== 'active' || !round.stepEndsAt) return;
    setNow(Date.now() + clockOffsetMs);
    const id = window.setInterval(() => setNow(Date.now() + clockOffsetMs), 200);
    return () => window.clearInterval(id);
  }, [round?.status, round?.step, round?.stepEndsAt, clockOffsetMs]);

  const answeredMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const entry of round?.answeredTeams ?? []) {
      m.set(entry.teamId, entry.submittedStep);
    }
    return m;
  }, [round?.answeredTeams]);

  const resultMap = useMemo(() => {
    const m = new Map<string, NonNullable<NonNullable<LiveRoomSnapshot['activePortraitRound']>['results']>[number]>();
    for (const r of round?.results ?? []) {
      m.set(r.teamId, r);
    }
    return m;
  }, [round?.results]);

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

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
        color: '#fff',
        padding: '24px 36px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <span
            style={{
              padding: '6px 14px',
              borderRadius: '10px',
              background: isRevealed ? '#c59b27' : '#2563eb',
              color: '#fff',
              fontWeight: 900,
              fontSize: '0.94rem',
            }}
          >
            🖼️ {isSv ? 'VEM ÄR DET?' : 'WHO IS IT?'}
            {snapshot.currentRoundIsTest
              ? isSv ? ' · 🧪 TESTFRÅGA (0 P)' : ' · 🧪 TEST (0 PTS)'
              : snapshot.totalQuestions
                ? ` · ${snapshot.questionNumber}/${snapshot.totalQuestions}`
                : ''}
          </span>
          {snapshot.currentRoundIsTest && <TestQuestionBanner variant="tv" isSv={isSv} />}

          {round.status === 'active' && remainingSec !== null && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '999px',
                background: isPaused ? '#f59e0b' : (round.step === 3 ? remainingSec <= 10 : remainingSec <= 5) ? '#dc2626' : 'rgba(255,255,255,0.12)',
                color: isPaused ? '#0f172a' : '#fff',
                fontFamily: 'ui-monospace, monospace',
                fontWeight: 900,
                fontSize: '1.05rem',
              }}
            >
              <Clock size={17} />
              {isPaused ? (isSv ? 'PAUS' : 'PAUSED') : `${remainingSec} s`}
            </span>
          )}

          {isLocked && (
            <span style={{ padding: '6px 12px', borderRadius: '999px', background: 'rgba(251,191,36,0.2)', color: '#fde68a', fontWeight: 800, fontSize: '0.88rem' }}>
              <Lock size={14} style={{ verticalAlign: '-2px', marginRight: '5px' }} />
              {isSv ? 'Svaren är låsta!' : 'Answers locked!'}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ display: 'flex', gap: '6px' }}>
            {PORTRAIT_STEPS.map((s) => {
              const active = !isRevealed && !isLocked && s.step === round.step;
              const passed = isRevealed || isLocked || s.step < round.step;
              return (
                <div
                  key={s.step}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '10px',
                    background: active
                      ? '#2563eb'
                      : passed
                        ? 'rgba(255,255,255,0.14)'
                        : 'rgba(255,255,255,0.05)',
                    border: `1.5px solid ${active ? '#60a5fa' : passed ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.1)'}`,
                    fontSize: '0.86rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <span style={{ color: active ? '#dbeafe' : '#94a3b8', fontWeight: 700 }}>{s.label}</span>
                  <strong style={{ color: active ? '#fbbf24' : '#fff' }}>{s.points} p</strong>
                </div>
              );
            })}
          </div>
          {utilityBar}
        </div>
      </header>

      <main
        style={{
          flex: 1,
          maxWidth: '1320px',
          width: '100%',
          margin: '0 auto',
          display: 'grid',
          gridTemplateColumns: 'minmax(280px, 380px) minmax(0, 1fr)',
          gap: '34px',
          alignItems: 'center',
        }}
      >
        <div
          style={{
            position: 'relative',
            aspectRatio: '3 / 4',
            width: '100%',
            borderRadius: '22px',
            overflow: 'hidden',
            border: `3px solid ${isRevealed ? '#fbbf24' : 'rgba(96,165,250,0.45)'}`,
            boxShadow: '0 22px 55px rgba(0, 0, 0, 0.5)',
          }}
        >
          <PixelatedPortrait
            key={round.questionId}
            src={round.imageUrl}
            alt={isRevealed && round.answerName ? round.answerName : 'Hemligt porträtt'}
            stepConfig={stepConfig}
            revealed={isRevealed}
          />
          {!isRevealed && (
            <div
              style={{
                position: 'absolute',
                top: '14px',
                right: '14px',
                padding: '6px 14px',
                borderRadius: '999px',
                background: 'rgba(15, 23, 42, 0.88)',
                border: '1.5px solid #fbbf24',
                color: '#fbbf24',
                fontWeight: 900,
                fontSize: '1.1rem',
              }}
            >
              {stepConfig.points} p
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {isRevealed ? (
            <>
              <div
                style={{
                  padding: '22px 26px',
                  borderRadius: '20px',
                  background: 'rgba(251, 191, 36, 0.14)',
                  border: '1.5px solid rgba(251, 191, 36, 0.55)',
                }}
              >
                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#fbbf24', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                  {round.memorialLabel ? `${round.memorialLabel} · ${round.lifespan}` : round.lifespan}
                </div>
                <h2 style={{ margin: '4px 0 0', fontSize: 'clamp(2rem, 3.6vw, 2.9rem)', fontWeight: 900, color: '#fff' }}>
                  {round.answerName}
                </h2>
                {round.summary && (
                  <p style={{ margin: '8px 0 0', fontSize: '1.08rem', color: '#e2e8f0', lineHeight: 1.45 }}>
                    {round.summary}
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  {isSv ? 'Så svarade lagen' : 'How teams answered'}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns:
                      snapshot.teams.length <= 3 ? '1fr' : 'repeat(auto-fit, minmax(300px, 1fr))',
                    gap: '12px',
                  }}
                >
                  {[...snapshot.teams]
                    .sort((a, b) => {
                      const ra = resultMap.get(a.id);
                      const rb = resultMap.get(b.id);
                      const scoreDiff = (rb?.points ?? -1) - (ra?.points ?? -1);
                      if (scoreDiff !== 0) return scoreDiff;
                      return (rb ? 1 : 0) - (ra ? 1 : 0);
                    })
                    .map((t) => {
                      const res = resultMap.get(t.id);
                      return (
                        <div
                          key={t.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '14px',
                            padding: '14px 18px',
                            borderRadius: '14px',
                            background: res?.correct
                              ? 'rgba(22, 163, 74, 0.22)'
                              : res
                                ? 'rgba(239, 68, 68, 0.12)'
                                : 'rgba(255,255,255,0.06)',
                            borderTop: `1.5px solid ${res?.correct ? '#4ade80' : res ? 'rgba(248, 113, 113, 0.4)' : 'rgba(255,255,255,0.14)'}`,
                            borderRight: `1.5px solid ${res?.correct ? '#4ade80' : res ? 'rgba(248, 113, 113, 0.4)' : 'rgba(255,255,255,0.14)'}`,
                            borderBottom: `1.5px solid ${res?.correct ? '#4ade80' : res ? 'rgba(248, 113, 113, 0.4)' : 'rgba(255,255,255,0.14)'}`,
                            borderLeft: `5px solid ${t.color}`,
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 800, fontSize: '1.18rem', color: '#fff' }}>{t.name}</span>
                              {res && (
                                <span
                                  style={{
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    color: '#cbd5e1',
                                    background: 'rgba(15,23,42,0.55)',
                                    padding: '2px 8px',
                                    borderRadius: '999px',
                                  }}
                                >
                                  {isSv ? `Steg ${res.submittedStep}` : `Step ${res.submittedStep}`}
                                </span>
                              )}
                            </div>
                            <div
                              style={{
                                marginTop: '4px',
                                fontSize: '1.15rem',
                                fontWeight: 800,
                                color: res?.correct ? '#bbf7d0' : res ? '#fecaca' : '#94a3b8',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                              }}
                            >
                              {res?.correct ? (
                                <>
                                  <Check size={17} style={{ color: '#4ade80', flexShrink: 0 }} />
                                  <span>“{res.guess}”</span>
                                </>
                              ) : res ? (
                                <>
                                  <X size={17} style={{ color: '#f87171', flexShrink: 0 }} />
                                  <span>“{res.guess}”</span>
                                </>
                              ) : (
                                <span>{isSv ? 'Inget svar' : 'No answer'}</span>
                              )}
                            </div>
                          </div>
                          <div
                            style={{
                              fontWeight: 900,
                              fontSize: '1.45rem',
                              color: res?.correct ? '#4ade80' : '#94a3b8',
                              whiteSpace: 'nowrap',
                              flexShrink: 0,
                            }}
                          >
                            {res?.correct ? `+${res.points} p` : '0 p'}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <h2 style={{ margin: 0, fontSize: 'clamp(1.7rem, 3vw, 2.4rem)', fontWeight: 800, color: '#fff' }}>
                  {isSv ? 'Vem är personen på bilden?' : 'Who is the person in the photo?'}
                </h2>
                <p style={{ margin: '6px 0 0', color: '#93c5fd', fontSize: '1rem', fontWeight: 600 }}>
                  {isSv
                    ? 'Sök fram namnet i mobilen. Ni får byta svar — bara ert sista svar gäller!'
                    : 'Search on your phone. You may change your guess — only your last answer counts!'}
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {PORTRAIT_STEPS.map((s, idx) => {
                  const clue = round.visibleClues[idx];
                  return (
                    <div
                      key={s.step}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '14px',
                        padding: '14px 18px',
                        borderRadius: '14px',
                        background: clue ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)',
                        border: `1.5px solid ${clue ? 'rgba(96,165,250,0.4)' : 'rgba(255,255,255,0.08)'}`,
                        opacity: clue ? 1 : 0.45,
                        fontSize: 'clamp(1rem, 1.55vw, 1.2rem)',
                        lineHeight: 1.4,
                      }}
                    >
                      <span
                        style={{
                          padding: '4px 10px',
                          borderRadius: '8px',
                          background: clue ? '#fbbf24' : 'rgba(255,255,255,0.1)',
                          color: clue ? '#0f172a' : '#94a3b8',
                          fontWeight: 900,
                          fontSize: '0.88rem',
                          flexShrink: 0,
                        }}
                      >
                        {s.points} p
                      </span>
                      <span style={{ color: clue ? '#f8fafc' : '#94a3b8' }}>
                        {clue ?? (isSv ? 'Låses upp i nästa steg...' : 'Unlocks in next step...')}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div style={{ marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '0.86rem', color: '#94a3b8', fontWeight: 700 }}>
                  {`${round.answeredTeams.length} / ${snapshot.teams.length} ${isSv ? 'lag har skickat svar' : 'teams have answered'}`}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                  {snapshot.teams.map((t) => {
                    const subStep = answeredMap.get(t.id);
                    return (
                      <div
                        key={t.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '9px 15px',
                          borderRadius: '999px',
                          background: subStep ? 'rgba(37, 99, 235, 0.28)' : 'rgba(255,255,255,0.06)',
                          border: `1.5px solid ${subStep ? '#60a5fa' : 'rgba(255,255,255,0.14)'}`,
                          fontSize: '0.98rem',
                          fontWeight: 700,
                        }}
                      >
                        <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: t.color }} />
                        <span>{t.name}</span>
                        {subStep ? (
                          <span style={{ color: '#fde68a', fontSize: '0.84rem', fontWeight: 800 }}>
                            ✓ {isSv ? `Steg ${subStep}` : `Step ${subStep}`} ({getPortraitStepPoints(subStep as 1 | 2 | 3)} p)
                          </span>
                        ) : (
                          <span style={{ color: '#94a3b8', fontSize: '0.84rem' }}>
                            {isSv ? 'tittar...' : 'thinking...'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
