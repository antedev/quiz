import React, { useEffect, useState } from 'react';
import type { LiveRoomSnapshot } from '../../../shared/liveRoom.ts';

/**
 * Returnerar kvarvarande sekunder (1..10) när ronden är aktiv, opausad och
 * har 10 sekunder eller mindre kvar — annars `null`.
 */
export function getUrgentCountdownSeconds(
  snapshot: LiveRoomSnapshot | null,
  serverNowMs: number
): number | null {
  if (!snapshot) return null;

  let endAt: number | null = null;

  switch (snapshot.phase) {
    case 'confidence': {
      const r = snapshot.activeConfidenceRound;
      if (!r || r.status !== 'answering' || r.pausedRemainingMs != null || r.endsAt === null) {
        return null;
      }
      endAt = r.endsAt;
      break;
    }
    case 'match': {
      const r = snapshot.activeMatchRound;
      if (!r || r.status !== 'answering' || r.pausedRemainingMs != null || r.endsAt === null) {
        return null;
      }
      endAt = r.endsAt;
      break;
    }
    case 'true_false': {
      const r = snapshot.activeTrueFalseRound;
      if (!r || r.status !== 'answering' || r.pausedRemainingMs != null || r.endsAt === null) {
        return null;
      }
      endAt = r.endsAt;
      break;
    }
    case 'portrait': {
      const r = snapshot.activePortraitRound;
      if (
        !r ||
        r.status !== 'active' ||
        r.pausedRemainingMs != null ||
        r.stepEndsAt === null
      ) {
        return null;
      }
      endAt = r.stepEndsAt;
      break;
    }
    case 'music_part1':
    case 'music_part2': {
      if (snapshot.pausedAt !== null || snapshot.roundEndsAt === null) {
        return null;
      }
      endAt = snapshot.roundEndsAt;
      break;
    }
    case 'question': {
      if (snapshot.pausedAt !== null) return null;
      if (snapshot.roundStartedAt !== null && serverNowMs < snapshot.roundStartedAt) {
        return null;
      }
      if (
        snapshot.role === 'team' &&
        snapshot.selfTeam &&
        (snapshot.selfTeam.currentRound.status === 'solved' ||
          snapshot.selfTeam.currentRound.status === 'surrendered')
      ) {
        return null;
      }
      const candidates = [snapshot.roundEndsAt, snapshot.autoEndAt].filter(
        (t): t is number => t !== null
      );
      if (candidates.length === 0) return null;
      endAt = Math.min(...candidates);
      break;
    }
    default:
      return null;
  }

  const remainingSec = Math.ceil((endAt - serverNowMs) / 1000);
  return remainingSec >= 1 && remainingSec <= 10 ? remainingSec : null;
}

interface CountdownEdgePulseProps {
  snapshot: LiveRoomSnapshot | null;
  clockOffsetMs: number;
}

const ACTIVE_TIMED_PHASES = new Set([
  'confidence',
  'match',
  'true_false',
  'portrait',
  'music_part1',
  'music_part2',
  'question',
]);

/**
 * Röd pulserande kantglöd runt hela skärmen under de sista 10 sekunderna
 * på alla frågetyper (Storskärm och Mobil).
 */
export const CountdownEdgePulse: React.FC<CountdownEdgePulseProps> = ({
  snapshot,
  clockOffsetMs,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isActivePhase = Boolean(snapshot && ACTIVE_TIMED_PHASES.has(snapshot.phase));

  useEffect(() => {
    if (!isActivePhase) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [isActivePhase, snapshot?.phase, snapshot?.roundIndex, snapshot?.activePortraitRound?.step]);

  const urgentSec = getUrgentCountdownSeconds(snapshot, nowMs + clockOffsetMs);
  if (urgentSec === null) return null;

  return (
    <div
      key={
        snapshot?.phase === 'portrait'
          ? `portrait-${snapshot.activePortraitRound?.step}`
          : snapshot?.phase
      }
      aria-hidden="true"
      data-testid="urgent-edge-pulse"
      className="live-urgent-edge-pulse"
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 1850,
      }}
    />
  );
};
