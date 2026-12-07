/**
 * React-hooks för SSE-prenumeration och server-synkad nedräkning i Live Team Mode.
 */

import { useEffect, useRef, useState } from 'react';
import {
  computeTimeBonus,
  normalizeRoomCode,
  type LiveRole,
  type LiveRoomSnapshot,
} from '../../shared/liveRoom.ts';

export type LiveConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export function useLiveRoom(code: string, role: LiveRole, token?: string | null) {
  const [snapshot, setSnapshot] = useState<LiveRoomSnapshot | null>(null);
  const [status, setStatus] = useState<LiveConnectionStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const hasConnectedOnceRef = useRef(false);

  const needsToken = role === 'host' || role === 'team';

  useEffect(() => {
    const normCode = normalizeRoomCode(code);
    if (!normCode || (needsToken && !token)) {
      setStatus('idle');
      setSnapshot(null);
      return;
    }

    let cancelled = false;
    hasConnectedOnceRef.current = false;
    setStatus('connecting');
    setError(null);

    const params = new URLSearchParams({ role });
    if (token) params.set('token', token);
    const url = `/api/live/rooms/${encodeURIComponent(normCode)}/stream?${params.toString()}`;

    const es = new EventSource(url);

    es.addEventListener('state', (ev) => {
      if (cancelled) return;
      try {
        const parsed = JSON.parse((ev as MessageEvent<string>).data) as LiveRoomSnapshot;
        hasConnectedOnceRef.current = true;
        setSnapshot(parsed);
        setClockOffsetMs(parsed.serverNow - Date.now());
        setStatus('connected');
        setError(null);
      } catch {
        // Ignorera trasig frame
      }
    });

    es.onopen = () => {
      if (cancelled) return;
      setStatus('connected');
    };

    es.onerror = () => {
      if (cancelled) return;
      if (!hasConnectedOnceRef.current) {
        // Kontrollera om rummet eller tokenet är ogiltigt så vi slipper snurra i reconnect-loop
        fetch(`/api/live/rooms/${encodeURIComponent(normCode)}`)
          .then((r) => {
            if (cancelled) return;
            if (r.status === 404) {
              setError('not_found');
              setStatus('error');
              es.close();
            } else if (needsToken) {
              setError('unauthorized');
              setStatus('error');
              es.close();
            } else {
              setStatus('reconnecting');
            }
          })
          .catch(() => {
            if (!cancelled) setStatus('reconnecting');
          });
      } else {
        setStatus('reconnecting');
      }
    };

    return () => {
      cancelled = true;
      es.close();
    };
  }, [code, role, token, needsToken]);

  return {
    snapshot,
    setSnapshot,
    status,
    error,
    clockOffsetMs,
  };
}

export function useLiveCountdown(snapshot: LiveRoomSnapshot | null, clockOffsetMs: number) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isRunning = Boolean(
    snapshot && snapshot.phase === 'question' && !snapshot.pausedAt && snapshot.roundEndsAt !== null
  );

  useEffect(() => {
    if (!isRunning) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 200);
    return () => clearInterval(id);
  }, [isRunning, snapshot?.roundEndsAt, snapshot?.roundIndex, snapshot?.autoEndAt]);

  if (!snapshot || snapshot.phase !== 'question') {
    return {
      remainingMs: 0,
      remainingSeconds: 0,
      liveTimeBonus: 0,
      isPaused: false,
      autoEndSeconds: null as number | null,
    };
  }

  const isPaused = snapshot.pausedAt !== null;
  const remainingMs = isPaused
    ? Math.max(0, snapshot.remainingMs)
    : snapshot.roundEndsAt !== null
    ? Math.max(0, snapshot.roundEndsAt - (nowMs + clockOffsetMs))
    : Math.max(0, snapshot.remainingMs);

  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const liveTimeBonus = computeTimeBonus(remainingMs);
  const autoEndSeconds =
    !isPaused && snapshot.autoEndAt !== null
      ? Math.max(0, Math.ceil((snapshot.autoEndAt - (nowMs + clockOffsetMs)) / 1000))
      : null;

  return {
    remainingMs,
    remainingSeconds,
    liveTimeBonus,
    isPaused,
    autoEndSeconds,
  };
}
