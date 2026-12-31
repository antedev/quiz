import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical } from 'lucide-react';

/**
 * Flyttar ett element från `fromIndex` till insättningspositionen `insertIndex` (0 .. list.length).
 * Returnerar en ny array (oförändrad ordning om index är ogiltigt eller en no-op).
 */
export function reorderListByInsertIndex<T>(
  list: readonly T[],
  fromIndex: number,
  insertIndex: number
): T[] {
  const len = list.length;
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(insertIndex) ||
    fromIndex < 0 ||
    fromIndex >= len ||
    insertIndex < 0 ||
    insertIndex > len
  ) {
    return [...list];
  }
  if (insertIndex === fromIndex || insertIndex === fromIndex + 1) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  const targetIndex = insertIndex > fromIndex ? insertIndex - 1 : insertIndex;
  next.splice(targetIndex, 0, moved!);
  return next;
}

interface DragState {
  fromIndex: number;
  insertIndex: number;
  clientX: number;
  clientY: number;
  label: string;
}

interface UseDragReorderOptions<T> {
  items: readonly T[];
  onReorder: (nextItems: T[]) => void;
  getLabel: (item: T, index: number) => string;
  isSv: boolean;
}

function findScrollContainer(el: HTMLElement | null): HTMLElement | null {
  let node: HTMLElement | null = el;
  while (node) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 1) {
      return node;
    }
    node = node.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) ?? null;
}

/**
 * Beroendefri drag-and-drop med Pointer Events (fungerar för både mus och touch)
 * inklusive automatisk scrollning i långa listor och tydlig blå insättningslinje.
 */
export function useDragReorder<T>({
  items,
  onReorder,
  getLabel,
  isSv,
}: UseDragReorderOptions<T>) {
  const containerRef = useRef<HTMLElement | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const getLabelRef = useRef(getLabel);
  getLabelRef.current = getLabel;

  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const rafRef = useRef<number | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const setContainerEl = useCallback((el: HTMLElement | null) => {
    containerRef.current = el;
  }, []);

  const computeInsertIndex = useCallback((clientY: number): number => {
    const container = containerRef.current;
    if (!container) return 0;
    const rows = Array.from(container.querySelectorAll<HTMLElement>(':scope > [data-reorder-idx]'));
    for (let i = 0; i < rows.length; i++) {
      const rect = rows[i]!.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        return i;
      }
    }
    return rows.length;
  }, []);

  const stopDrag = useCallback((commit: boolean) => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (cleanupRef.current) {
      cleanupRef.current();
      cleanupRef.current = null;
    }
    const active = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (commit && active) {
      if (active.insertIndex !== active.fromIndex && active.insertIndex !== active.fromIndex + 1) {
        const next = reorderListByInsertIndex(itemsRef.current, active.fromIndex, active.insertIndex);
        onReorderRef.current(next);
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (cleanupRef.current) {
        cleanupRef.current();
        cleanupRef.current = null;
      }
    };
  }, []);

  const handlePointerDown = useCallback(
    (index: number, e: React.PointerEvent<HTMLButtonElement>) => {
      if (itemsRef.current.length <= 1) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      e.preventDefault();
      e.stopPropagation();

      if (dragRef.current) {
        stopDrag(false);
      }

      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Vissa miljöer/syntetiska events stöder inte pointer capture
      }

      const item = itemsRef.current[index];
      const label = item !== undefined ? getLabelRef.current(item, index) : `#${index + 1}`;
      const initial: DragState = {
        fromIndex: index,
        insertIndex: computeInsertIndex(e.clientY),
        clientX: e.clientX,
        clientY: e.clientY,
        label,
      };
      dragRef.current = initial;
      setDrag(initial);

      const onPointerMove = (ev: PointerEvent) => {
        const cur = dragRef.current;
        if (!cur) return;
        const next: DragState = {
          ...cur,
          clientX: ev.clientX,
          clientY: ev.clientY,
          insertIndex: computeInsertIndex(ev.clientY),
        };
        dragRef.current = next;
        setDrag(next);
      };

      const onPointerUp = () => stopDrag(true);
      const onPointerCancel = () => stopDrag(false);
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          stopDrag(false);
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
      window.addEventListener('keydown', onKeyDown);

      cleanupRef.current = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        window.removeEventListener('keydown', onKeyDown);
      };

      const autoScrollLoop = () => {
        const cur = dragRef.current;
        if (!cur) {
          rafRef.current = null;
          return;
        }
        const scroller = findScrollContainer(containerRef.current);
        if (scroller) {
          const isDoc =
            scroller === document.scrollingElement ||
            scroller === document.documentElement ||
            scroller === document.body;
          const topEdge = isDoc ? 0 : scroller.getBoundingClientRect().top;
          const bottomEdge = isDoc ? window.innerHeight : scroller.getBoundingClientRect().bottom;
          const threshold = 46;
          let delta = 0;
          if (cur.clientY < topEdge + threshold) {
            const strength = Math.min(1, (topEdge + threshold - cur.clientY) / threshold);
            delta = -Math.ceil(4 + strength * 12);
          } else if (cur.clientY > bottomEdge - threshold) {
            const strength = Math.min(1, (cur.clientY - (bottomEdge - threshold)) / threshold);
            delta = Math.ceil(4 + strength * 12);
          }
          if (delta !== 0) {
            const prevTop = scroller.scrollTop;
            scroller.scrollTop += delta;
            if (scroller.scrollTop !== prevTop) {
              const nextInsert = computeInsertIndex(cur.clientY);
              if (nextInsert !== cur.insertIndex) {
                const updated = { ...cur, insertIndex: nextInsert };
                dragRef.current = updated;
                setDrag(updated);
              }
            }
          }
        }
        rafRef.current = window.requestAnimationFrame(autoScrollLoop);
      };
      rafRef.current = window.requestAnimationFrame(autoScrollLoop);
    },
    [computeInsertIndex, stopDrag]
  );

  const renderHandle = useCallback(
    (index: number) => {
      const disabled = items.length <= 1;
      const isActiveRow = drag?.fromIndex === index;
      return (
        <button
          type="button"
          disabled={disabled}
          data-testid={`drag-handle-${index}`}
          onPointerDown={(e) => handlePointerDown(index, e)}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          title={isSv ? 'Dra för att ändra ordning' : 'Drag to reorder'}
          aria-label={isSv ? 'Dra för att ändra ordning' : 'Drag to reorder'}
          style={{
            border: 'none',
            background: isActiveRow ? '#dbeafe' : 'transparent',
            color: disabled ? '#cbd5e1' : isActiveRow ? '#1d4ed8' : '#94a3b8',
            padding: '3px 1px',
            borderRadius: '6px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: disabled ? 'default' : drag ? 'grabbing' : 'grab',
            touchAction: 'none',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            flexShrink: 0,
          }}
        >
          <GripVertical size={15} />
        </button>
      );
    },
    [drag, handlePointerDown, isSv, items.length]
  );

  const getRowStyle = useCallback(
    (index: number, count: number): React.CSSProperties => {
      if (!drag) return {};
      if (drag.fromIndex === index) {
        return {
          opacity: 0.45,
          outline: '1.5px dashed #60a5fa',
        };
      }
      const isNoOp = drag.insertIndex === drag.fromIndex || drag.insertIndex === drag.fromIndex + 1;
      if (isNoOp) return {};
      if (drag.insertIndex === index) {
        return {
          boxShadow: '0 -3px 0 0 #2563eb',
        };
      }
      if (index === count - 1 && drag.insertIndex === count) {
        return {
          boxShadow: '0 3px 0 0 #2563eb',
        };
      }
      return {};
    },
    [drag]
  );

  const dragOverlay =
    drag && typeof document !== 'undefined'
      ? createPortal(
          <div
            style={{
              position: 'fixed',
              left: `${Math.min(window.innerWidth - 220, Math.max(12, drag.clientX + 14))}px`,
              top: `${Math.min(window.innerHeight - 48, Math.max(12, drag.clientY - 18))}px`,
              zIndex: 10000,
              pointerEvents: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              maxWidth: '280px',
              padding: '6px 11px',
              borderRadius: '10px',
              background: '#0f172a',
              color: '#fff',
              fontSize: '0.8rem',
              fontWeight: 800,
              boxShadow: '0 10px 28px rgba(15, 23, 42, 0.35)',
              border: '1.5px solid #60a5fa',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            <GripVertical size={14} style={{ color: '#93c5fd', flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {drag.label}
            </span>
            {drag.insertIndex !== drag.fromIndex && drag.insertIndex !== drag.fromIndex + 1 && (
              <span
                style={{
                  fontSize: '0.7rem',
                  padding: '1px 6px',
                  borderRadius: '999px',
                  background: '#2563eb',
                  color: '#fff',
                  flexShrink: 0,
                }}
              >
                #{drag.insertIndex > drag.fromIndex ? drag.insertIndex : drag.insertIndex + 1}
              </span>
            )}
          </div>,
          document.body
        )
      : null;

  return {
    isDragging: drag !== null,
    draggingIndex: drag?.fromIndex ?? null,
    setContainerEl,
    renderHandle,
    getRowStyle,
    dragOverlay,
  };
}
