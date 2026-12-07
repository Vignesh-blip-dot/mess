import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';

export interface GenieOrigin {
  x: number;
  y: number;
}

let lastPointerOrigin: { origin: GenieOrigin; timestamp: number } | null = null;
let pointerListenerAttached = false;

function ensurePointerTracker() {
  if (pointerListenerAttached || typeof window === 'undefined') return;
  pointerListenerAttached = true;

  const recordPointer = (e: PointerEvent) => {
    const target = e.target as HTMLElement | null;
    const interactive = target?.closest?.(
      'button, a, [role="button"], [role="menuitem"], input[type="submit"], summary',
    ) as HTMLElement | null;

    if (interactive) {
      const rect = interactive.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        lastPointerOrigin = {
          origin: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
          timestamp: Date.now(),
        };
        return;
      }
    }

    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
      lastPointerOrigin = {
        origin: { x: e.clientX, y: e.clientY },
        timestamp: Date.now(),
      };
    }
  };

  window.addEventListener('pointerdown', recordPointer, { capture: true, passive: true });
}

if (typeof window !== 'undefined') {
  ensurePointerTracker();
}

export function getElementGenieOrigin(el: Element | null | undefined): GenieOrigin | null {
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 && rect.height <= 0) return null;
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
}

function resolveGenieOrigin(explicitOrigin?: GenieOrigin | null): GenieOrigin {
  if (
    explicitOrigin &&
    Number.isFinite(explicitOrigin.x) &&
    Number.isFinite(explicitOrigin.y)
  ) {
    return explicitOrigin;
  }

  if (typeof document !== 'undefined') {
    if (lastPointerOrigin && Date.now() - lastPointerOrigin.timestamp < 900) {
      return lastPointerOrigin.origin;
    }

    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && active !== document.documentElement) {
      const activeOrigin = getElementGenieOrigin(active);
      if (activeOrigin) return activeOrigin;
    }
  }

  if (typeof window !== 'undefined') {
    return { x: window.innerWidth * 0.5, y: window.innerHeight * 0.92 };
  }
  return { x: 640, y: 680 };
}

function computeGenieGeometry(originProp?: GenieOrigin | null) {
  if (typeof window === 'undefined') {
    return { dx: 0, dy: 240, skew: 0, tilt: -14, reducedMotion: false };
  }

  const reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const vw = Math.max(window.innerWidth, 320);
  const vh = Math.max(window.innerHeight, 320);
  const origin = resolveGenieOrigin(originProp);

  const rawDx = origin.x - vw / 2;
  const rawDy = origin.y - vh / 2;
  const dx = Math.max(-vw * 0.46, Math.min(vw * 0.46, rawDx));
  const dy = Math.max(-vh * 0.46, Math.min(vh * 0.46, rawDy));
  const skew = Math.max(-8, Math.min(8, (-dx / vw) * 14));
  const tilt = dy >= 0 ? -16 : 16;

  return { dx, dy, skew, tilt, reducedMotion };
}

const GENIE_EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const GENIE_EASE_IN: [number, number, number, number] = [0.55, 0.06, 0.68, 0.19];

interface GenieDialogOverlayProps {
  onClose?: () => void;
  origin?: GenieOrigin | null;
  backdropClassName?: string;
  panelClassName?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  closeOnBackdropClick?: boolean;
  closeOnEscape?: boolean;
  zIndexClassName?: string;
  children: React.ReactNode;
}

/**
 * Animated macOS-style Genie modal overlay + dialog container.
 * Render directly as a child of `<AnimatePresence>` (when state-driven) or via `<GenieModal>`.
 */
export function GenieDialogOverlay({
  onClose,
  origin,
  backdropClassName = 'p-3 sm:p-4',
  panelClassName = 'w-full max-w-lg',
  ariaLabel,
  ariaLabelledBy,
  closeOnBackdropClick = true,
  closeOnEscape = true,
  zIndexClassName = 'z-50',
  children,
}: GenieDialogOverlayProps) {
  const [geom] = useState(() => computeGenieGeometry(origin));

  useEffect(() => {
    if (!closeOnEscape || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeOnEscape, onClose]);

  const panelInitial = geom.reducedMotion
    ? { opacity: 0, scale: 0.98 }
    : {
        x: geom.dx,
        y: geom.dy,
        scaleX: 0.12,
        scaleY: 0.07,
        skewX: geom.skew,
        rotateX: geom.tilt,
        opacity: 0,
      };

  const panelAnimate = geom.reducedMotion
    ? {
        opacity: 1,
        scale: 1,
        transition: { duration: 0.16, ease: 'easeOut' as const },
      }
    : {
        x: [geom.dx, geom.dx * 0.2, 0],
        y: [geom.dy, geom.dy * 0.18, 0],
        scaleX: [0.12, 0.64, 1],
        scaleY: [0.07, 0.95, 1],
        skewX: [geom.skew, geom.skew * 0.3, 0],
        rotateX: [geom.tilt, geom.tilt * 0.2, 0],
        opacity: [0, 0.98, 1],
        transition: {
          duration: 0.42,
          times: [0, 0.42, 1],
          ease: GENIE_EASE_OUT,
        },
      };

  const panelExit = geom.reducedMotion
    ? {
        opacity: 0,
        scale: 0.98,
        transition: { duration: 0.12, ease: 'easeIn' as const },
      }
    : {
        x: [0, geom.dx * 0.24, geom.dx],
        y: [0, geom.dy * 0.22, geom.dy],
        scaleX: [1, 0.46, 0.08],
        scaleY: [1, 0.86, 0.05],
        skewX: [0, geom.skew * 0.4, geom.skew],
        rotateX: [0, geom.tilt * 0.35, geom.tilt],
        opacity: [1, 0.9, 0],
        transition: {
          duration: 0.26,
          times: [0, 0.38, 1],
          ease: GENIE_EASE_IN,
        },
      };

  const overlayContent = (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.24, ease: 'easeOut' } }}
      exit={{
        opacity: 0,
        pointerEvents: 'none',
        transition: { duration: 0.22, ease: 'easeIn' },
      }}
      onClick={(e) => {
        if (closeOnBackdropClick && onClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
      style={{ perspective: 1200 }}
      className={`fixed inset-0 ${zIndexClassName} flex items-center justify-center bg-[#0d1612]/56 overflow-hidden overscroll-contain no-print ${backdropClassName}`}
    >
      <motion.div
        initial={panelInitial}
        animate={panelAnimate}
        exit={panelExit}
        onClick={(e) => e.stopPropagation()}
        style={{
          transformOrigin: '50% 50%',
          willChange: 'transform, opacity',
          backfaceVisibility: 'hidden',
        }}
        className={panelClassName}
      >
        {children}
      </motion.div>
    </motion.div>
  );

  if (typeof document === 'undefined') {
    return overlayContent;
  }

  return createPortal(overlayContent, document.body);
}

interface GenieModalProps extends GenieDialogOverlayProps {
  isOpen: boolean;
}

/**
 * Portal-based macOS Genie dialog controlled by an `isOpen` boolean.
 */
export function GenieModal({ isOpen, ...rest }: GenieModalProps) {
  return (
    <AnimatePresence>
      {isOpen && <GenieDialogOverlay key="genie-modal" {...rest} />}
    </AnimatePresence>
  );
}
