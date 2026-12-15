import React, { useEffect, useRef, useState } from 'react';
import { useOverlayBackClose } from '../../hooks/useOverlayBackClose.ts';

export interface ModalShellProps {
  isOpen: boolean;
  onClose: () => void;
  zIndex?: number;
  isMobile?: boolean;
  alignBottomOnMobile?: boolean;
  showMobileHandle?: boolean;
  maxWidth?: string;
  maxHeight?: string;
  borderRadius?: string;
  backdropBg?: string;
  padding?: string;
  ariaLabel?: string;
  contentStyle?: React.CSSProperties;
  children: React.ReactNode;
}

/**
 * Gemensamt modalfönster med bakgrundsklick, Escape-stängning, ARIA-attribut och svepstängning på mobil.
 */
export const ModalShell: React.FC<ModalShellProps> = ({
  isOpen,
  onClose,
  zIndex = 2000,
  isMobile = false,
  alignBottomOnMobile = false,
  showMobileHandle = true,
  maxWidth = '620px',
  maxHeight = '90vh',
  borderRadius = '18px',
  backdropBg = 'rgba(15, 23, 42, 0.6)',
  padding,
  ariaLabel,
  contentStyle,
  children,
}) => {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const touchStartYRef = useRef<number | null>(null);

  useOverlayBackClose(isOpen, onClose, isMobile);

  useEffect(() => {
    if (!isOpen) {
      setDragY(0);
      setIsDragging(false);
      touchStartYRef.current = null;
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const bottomSheet = alignBottomOnMobile && isMobile;

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!bottomSheet) return;
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!bottomSheet || touchStartYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? 0;
    const delta = Math.max(0, currentY - touchStartYRef.current);
    setDragY(delta);
  };

  const handleTouchEnd = () => {
    if (!bottomSheet) return;
    setIsDragging(false);
    if (dragY > 90) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
    touchStartYRef.current = null;
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex,
        background: backdropBg,
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: bottomSheet ? 'flex-end' : 'center',
        justifyContent: 'center',
        padding: padding ?? (bottomSheet ? '0' : '16px'),
        animation: bottomSheet ? 'backdropFadeIn 0.18s ease-out' : undefined,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#fff',
          borderRadius: bottomSheet ? '22px 22px 0 0' : borderRadius,
          width: '100%',
          maxWidth,
          maxHeight: bottomSheet ? '92dvh' : maxHeight,
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.3)',
          overflow: 'hidden',
          transform: bottomSheet && dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: isDragging ? 'none' : 'transform 0.2s ease',
          animation: bottomSheet ? 'sheetSlideUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)' : undefined,
          ...contentStyle,
        }}
      >
        {bottomSheet && showMobileHandle && (
          <div
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            style={{
              width: '100%',
              padding: '10px 0 4px',
              display: 'flex',
              justifyContent: 'center',
              flexShrink: 0,
              cursor: 'grab',
              touchAction: 'none',
            }}
          >
            <div style={{ width: '42px', height: '4px', borderRadius: '2px', background: '#cbd5e1' }} />
          </div>
        )}
        {children}
      </div>
    </div>
  );
};
