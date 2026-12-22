/**
 * React-hooks för SSE-prenumeration (med automatisk REST-polling-fallback för företagsproxys)
 * och server-synkad nedräkning i Live Team Mode.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  normalizeRoomCode,
  type LiveRole,
  type LiveRoomSnapshot,
} from '../../shared/liveRoom.ts';

export type LiveConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

const SSE_WATCHDOG_MS = 2000;
const POLL_INTERVAL_MS = 1200;

export function useLiveRoom(code: string, role: LiveRole, token?: string | null) {
  const [snapshot, setSnapshotState] = useState<LiveRoomSnapshot | null>(null);
  const [status, setStatus] = useState<LiveConnectionStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

  const lastServerNowRef = useRef(0);
  const lastRevisionRef = useRef(-1);
  const activeCodeRef = useRef('');
  const needsToken = role === 'host' || role === 'team';

  const applySnapshot = useCallback((parsed: LiveRoomSnapshot) => {
    if (!parsed || normalizeRoomCode(parsed.code) !== activeCodeRef.current) return;
    if (typeof parsed.revision === 'number' && parsed.revision > 0) {
      if (parsed.revision < lastRevisionRef.current) return;
      lastRevisionRef.current = parsed.revision;
    } else if (parsed.serverNow < lastServerNowRef.current) {
      return;
    }
    lastServerNowRef.current = Math.max(lastServerNowRef.current, parsed.serverNow);
    setSnapshotState(parsed);
    setClockOffsetMs(parsed.serverNow - Date.now());
    setStatus('connected');
    setError(null);
  }, []);

  useEffect(() => {
    const normCode = normalizeRoomCode(code);
    activeCodeRef.current = normCode;
    lastServerNowRef.current = 0;
    lastRevisionRef.current = -1;

    if (!normCode || (needsToken && !token)) {
      setStatus('idle');
      setSnapshotState(null);
      return;
    }

    let cancelled = false;
    let sseReceiving = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
    let es: EventSource | null = null;

    setStatus('connecting');
    setError(null);

    const stopPolling = () => {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const safeApply = (parsed: LiveRoomSnapshot) => {
      if (cancelled) return;
      applySnapshot(parsed);
    };

    const fetchState = async () => {
      if (cancelled) return;
      try {
        const headers: Record<string, string> = {};
        if (token) headers['X-Live-Token'] = token;
        const res = await fetch(
          `/api/live/rooms/${encodeURIComponent(normCode)}/state?role=${encodeURIComponent(role)}`,
          { cache: 'no-store', headers }
        );
        if (cancelled) return;
        if (res.status === 404) {
          setError('not_found');
          setStatus('error');
          stopPolling();
          es?.close();
          return;
        }
        if (res.status === 401 || res.status === 403) {
          setError('unauthorized');
          setStatus('error');
          stopPolling();
          es?.close();
          return;
        }
        if (!res.ok) return;
        const parsed = (await res.json()) as LiveRoomSnapshot;
        safeApply(parsed);
      } catch {
        if (!cancelled && !sseReceiving) {
          setStatus((prev) => (prev === 'connected' ? 'reconnecting' : prev));
        }
      }
    };

    const startPolling = () => {
      if (cancelled || pollTimer !== null) return;
      pollTimer = setInterval(() => {
        void fetchState();
      }, POLL_INTERVAL_MS);
    };

    // 1. Omedelbar REST-hämtning så skärmen visas direkt även om SSE buffras av företagsproxy
    void fetchState();

    // 2. Starta SSE-strömmen parallellt
    const params = new URLSearchParams({ role });
    if (token) params.set('token', token);
    const streamUrl = `/api/live/rooms/${encodeURIComponent(normCode)}/stream?${params.toString()}`;
    es = new EventSource(streamUrl);

    es.addEventListener('state', (ev) => {
      if (cancelled) return;
      try {
        const parsed = JSON.parse((ev as MessageEvent<string>).data) as LiveRoomSnapshot;
        sseReceiving = true;
        stopPolling();
        safeApply(parsed);
      } catch {
        // Ignorera trasig frame
      }
    });

    es.onerror = () => {
      if (cancelled) return;
      sseReceiving = false;
      // Fall tillbaka direkt till vanlig HTTPS-polling om SSE bryts eller blockeras
      void fetchState();
      startPolling();
    };

    // 3. Watchdog: om ingen riktig SSE-frame kommit inom 2s (t.ex. buffrad 200 OK via Zscaler), aktivera polling
    watchdogTimer = setTimeout(() => {
      if (!cancelled && !sseReceiving) {
        startPolling();
      }
    }, SSE_WATCHDOG_MS);

    return () => {
      cancelled = true;
      if (watchdogTimer !== null) clearTimeout(watchdogTimer);
      stopPolling();
      es?.close();
    };
  }, [code, role, token, needsToken, applySnapshot]);

  return {
    snapshot,
    setSnapshot: applySnapshot,
    status,
    error,
    clockOffsetMs,
  };
}

export function useLiveCountdown(snapshot: LiveRoomSnapshot | null, clockOffsetMs: number) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isMusicTimedPhase = Boolean(
    snapshot &&
      (snapshot.phase === 'music_part1' || snapshot.phase === 'music_part2') &&
      snapshot.roundEndsAt !== null
  );
  const isTimedPhase = Boolean(snapshot && (snapshot.phase === 'question' || isMusicTimedPhase));
  const isRunning = Boolean(
    snapshot &&
      ((snapshot.phase === 'question' && !snapshot.pausedAt && snapshot.roundEndsAt !== null) ||
        isMusicTimedPhase)
  );

  useEffect(() => {
    if (!isRunning) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 120);
    return () => clearInterval(id);
  }, [isRunning, snapshot?.phase, snapshot?.roundStartedAt, snapshot?.roundEndsAt, snapshot?.roundIndex, snapshot?.autoEndAt]);

  if (!snapshot || !isTimedPhase) {
    return {
      remainingMs: 0,
      remainingSeconds: 0,
      isPaused: false,
      autoEndSeconds: null as number | null,
      isCountdownActive: false,
      isReadyCountdown: false,
      readyCountdownSeconds: 0,
    };
  }

  const isPaused = snapshot.phase === 'question' && snapshot.pausedAt !== null;
  const nowSynced = nowMs + clockOffsetMs;
  const preStartMs =
    snapshot.phase === 'question' && !isPaused && snapshot.roundStartedAt !== null
      ? Math.max(0, snapshot.roundStartedAt - nowSynced)
      : 0;
  const isReadyCountdown = preStartMs > 0;
  const readyCountdownSeconds = isReadyCountdown ? Math.ceil(preStartMs / 1000) : 0;

  const remainingMs = isPaused
    ? Math.max(0, snapshot.remainingMs)
    : isReadyCountdown
    ? snapshot.roundDurationSeconds * 1000
    : snapshot.roundEndsAt !== null
    ? Math.max(0, snapshot.roundEndsAt - nowSynced)
    : Math.max(0, snapshot.remainingMs);

  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const autoEndSeconds =
    snapshot.phase === 'question' && !isPaused && snapshot.autoEndAt !== null
      ? Math.max(0, Math.ceil((snapshot.autoEndAt - nowSynced) / 1000))
      : null;

  return {
    remainingMs,
    remainingSeconds,
    isPaused,
    autoEndSeconds,
    isCountdownActive: snapshot.roundEndsAt !== null,
    isReadyCountdown,
    readyCountdownSeconds,
  };
}
