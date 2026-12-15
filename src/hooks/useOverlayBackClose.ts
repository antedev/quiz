import { useEffect, useRef } from 'react';

interface OverlayEntry {
  id: number;
  onClose: () => void;
}

const activeStack: OverlayEntry[] = [];
let nextOverlayId = 1;
let historySentinelActive = false;
let ignoringPopCount = 0;
let listenerAttached = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;

function isOverlaySentinelState(state: unknown): boolean {
  return Boolean(
    state &&
      typeof state === 'object' &&
      (state as { __overlaySentinel?: boolean }).__overlaySentinel === true
  );
}

function pushOverlaySentinel(): void {
  if (typeof window === 'undefined') return;
  const base =
    window.history.state && typeof window.history.state === 'object'
      ? (window.history.state as Record<string, unknown>)
      : {};
  window.history.pushState({ ...base, __overlaySentinel: true }, '', window.location.href);
  historySentinelActive = true;
}

function handleGlobalPopState(): void {
  if (ignoringPopCount > 0) {
    ignoringPopCount--;
    return;
  }
  if (activeStack.length === 0) {
    historySentinelActive = false;
    return;
  }
  const top = activeStack.pop()!;
  if (activeStack.length > 0) {
    pushOverlaySentinel();
  } else {
    historySentinelActive = false;
  }
  top.onClose();
}

function ensureGlobalListener(): void {
  if (typeof window === 'undefined' || listenerAttached) return;
  window.addEventListener('popstate', handleGlobalPopState);
  listenerAttached = true;
}

function scheduleHistorySync(): void {
  if (typeof window === 'undefined') return;
  if (syncTimer !== null) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    if (activeStack.length > 0 && !historySentinelActive) {
      pushOverlaySentinel();
    } else if (activeStack.length === 0 && historySentinelActive) {
      historySentinelActive = false;
      if (isOverlaySentinelState(window.history.state)) {
        ignoringPopCount++;
        window.history.back();
      }
    }
  }, 0);
}

/**
 * Stänger aktiva mobila overlays/modaler vid webbläsarens Tillbaka-knapp istället för att lämna sidan.
 */
export function useOverlayBackClose(
  isOpen: boolean,
  onClose: () => void,
  enabled = true
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!enabled || !isOpen || typeof window === 'undefined') return;

    ensureGlobalListener();
    const id = nextOverlayId++;
    const entry: OverlayEntry = {
      id,
      onClose: () => onCloseRef.current(),
    };
    activeStack.push(entry);
    scheduleHistorySync();

    return () => {
      const idx = activeStack.findIndex((e) => e.id === id);
      if (idx !== -1) {
        activeStack.splice(idx, 1);
      }
      scheduleHistorySync();
    };
  }, [isOpen, enabled]);
}
