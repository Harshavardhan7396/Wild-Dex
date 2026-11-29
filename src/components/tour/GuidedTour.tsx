import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TourMenuMode, useTour } from '../../contexts/TourContext';

type Placement = 'bottom' | 'top' | 'left' | 'right' | 'center';

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

interface CardGeometry {
  top: number;
  left: number;
  width: number;
  placement: Placement;
  arrowOffset: number;
}

const VIEWPORT_MARGIN = 12;
const SPOTLIGHT_PADDING = 6;
const SPOTLIGHT_RADIUS = 14;
const CARD_GAP = 14;

function getRequiredMenuForTarget(
  targetKey: string | null,
  viewportWidth: number
): TourMenuMode {
  if (!targetKey) return 'none';

  if (targetKey === 'nav-health') {
    return viewportWidth < 768 ? 'drawer' : 'none';
  }

  if (
    targetKey === 'nav-collection' ||
    targetKey === 'nav-life-list' ||
    targetKey === 'nav-care' ||
    targetKey === 'nav-ask' ||
    targetKey === 'nav-groups'
  ) {
    if (viewportWidth < 768) return 'drawer';
    if (viewportWidth < 1024) return 'more';
    return 'none';
  }

  return 'none';
}

function findVisibleTourTarget(targetKey: string): HTMLElement | null {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-tour="${targetKey}"]`)
  );
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      continue;
    }
    return el;
  }
  return null;
}

function toSpotlightRect(el: HTMLElement): RectBox {
  const r = el.getBoundingClientRect();
  const top = Math.max(4, r.top - SPOTLIGHT_PADDING);
  const left = Math.max(4, r.left - SPOTLIGHT_PADDING);
  const right = Math.min(window.innerWidth - 4, r.right + SPOTLIGHT_PADDING);
  const bottom = Math.min(window.innerHeight - 4, r.bottom + SPOTLIGHT_PADDING);
  const width = Math.max(24, right - left);
  const height = Math.max(24, bottom - top);
  return {
    top,
    left,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

function computeCardGeometry(
  spotlight: RectBox | null,
  cardWidth: number,
  cardHeight: number
): CardGeometry {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const safeW = Math.min(cardWidth, vw - VIEWPORT_MARGIN * 2);
  const safeH = Math.min(cardHeight, vh - VIEWPORT_MARGIN * 2);

  if (!spotlight) {
    return {
      top: Math.max(VIEWPORT_MARGIN, Math.round((vh - safeH) / 2)),
      left: Math.max(VIEWPORT_MARGIN, Math.round((vw - safeW) / 2)),
      width: safeW,
      placement: 'center',
      arrowOffset: 0,
    };
  }

  const spaceBelow = vh - VIEWPORT_MARGIN - (spotlight.bottom + CARD_GAP);
  const spaceAbove = spotlight.top - CARD_GAP - VIEWPORT_MARGIN;
  const spaceRight = vw - VIEWPORT_MARGIN - (spotlight.right + CARD_GAP);
  const spaceLeft = spotlight.left - CARD_GAP - VIEWPORT_MARGIN;

  let placement: Placement = 'bottom';
  if (spaceBelow >= safeH) {
    placement = 'bottom';
  } else if (spaceAbove >= safeH) {
    placement = 'top';
  } else if (vw >= 640 && spaceRight >= safeW) {
    placement = 'right';
  } else if (vw >= 640 && spaceLeft >= safeW) {
    placement = 'left';
  } else {
    placement = spaceBelow >= spaceAbove ? 'bottom' : 'top';
  }

  const targetCenterX = spotlight.left + spotlight.width / 2;
  const targetCenterY = spotlight.top + spotlight.height / 2;

  if (placement === 'bottom') {
    const rawTop = spotlight.bottom + CARD_GAP;
    const clampedTop = Math.max(
      spotlight.bottom + 8,
      Math.min(vh - VIEWPORT_MARGIN - safeH, rawTop)
    );
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(vw - VIEWPORT_MARGIN - safeW, Math.round(targetCenterX - safeW / 2))
    );
    const arrowOffset = Math.max(22, Math.min(safeW - 22, Math.round(targetCenterX - left)));
    return { top: clampedTop, left, width: safeW, placement, arrowOffset };
  }

  if (placement === 'top') {
    const rawTop = spotlight.top - CARD_GAP - safeH;
    const clampedTop = Math.max(
      VIEWPORT_MARGIN,
      Math.min(spotlight.top - safeH - 8, rawTop)
    );
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(vw - VIEWPORT_MARGIN - safeW, Math.round(targetCenterX - safeW / 2))
    );
    const arrowOffset = Math.max(22, Math.min(safeW - 22, Math.round(targetCenterX - left)));
    return { top: clampedTop, left, width: safeW, placement, arrowOffset };
  }

  if (placement === 'right') {
    const left = Math.min(vw - VIEWPORT_MARGIN - safeW, spotlight.right + CARD_GAP);
    const top = Math.max(
      VIEWPORT_MARGIN,
      Math.min(vh - VIEWPORT_MARGIN - safeH, Math.round(targetCenterY - safeH / 2))
    );
    const arrowOffset = Math.max(22, Math.min(safeH - 22, Math.round(targetCenterY - top)));
    return { top, left, width: safeW, placement, arrowOffset };
  }

  // left
  const left = Math.max(VIEWPORT_MARGIN, spotlight.left - CARD_GAP - safeW);
  const top = Math.max(
    VIEWPORT_MARGIN,
    Math.min(vh - VIEWPORT_MARGIN - safeH, Math.round(targetCenterY - safeH / 2))
  );
  const arrowOffset = Math.max(22, Math.min(safeH - 22, Math.round(targetCenterY - top)));
  return { top, left, width: safeW, placement, arrowOffset };
}

export const GuidedTour: React.FC = () => {
  const {
    isTourOpen,
    stepIndex,
    direction,
    totalSteps,
    currentStep,
    requestedMenu,
    setRequestedMenu,
    nextStep,
    prevStep,
    jumpToStep,
    skipTour,
    completeTour,
  } = useTour();

  const cardRef = useRef<HTMLDivElement | null>(null);
  const prevMenuRef = useRef<TourMenuMode>('none');

  const [spotlightRect, setSpotlightRect] = useState<RectBox | null>(null);
  const [cardGeom, setCardGeom] = useState<CardGeometry>(() =>
    computeCardGeometry(null, 336, 210)
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  // Subscribe to prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const remeasure = useCallback(() => {
    if (!isTourOpen) return;
    const vw = window.innerWidth;
    const targetCardW = Math.min(340, vw - VIEWPORT_MARGIN * 2);
    const measuredH = cardRef.current?.getBoundingClientRect().height || 210;

    if (!currentStep.targetKey) {
      setSpotlightRect(null);
      setCardGeom(computeCardGeometry(null, targetCardW, measuredH));
      return;
    }

    const el = findVisibleTourTarget(currentStep.targetKey);
    if (!el) return;

    const spot = toSpotlightRect(el);
    setSpotlightRect(spot);
    setCardGeom(computeCardGeometry(spot, targetCardW, measuredH));
  }, [isTourOpen, currentStep.targetKey]);

  // Step resolution: open required menu/drawer, scroll target into view, measure or skip silently if missing
  useEffect(() => {
    if (!isTourOpen) {
      prevMenuRef.current = 'none';
      setSpotlightRect(null);
      return;
    }

    const targetKey = currentStep.targetKey;
    const neededMenu = getRequiredMenuForTarget(targetKey, window.innerWidth);
    const drawerTransitioning =
      neededMenu === 'drawer' && prevMenuRef.current !== 'drawer';
    prevMenuRef.current = neededMenu;

    if (requestedMenu !== neededMenu) {
      setRequestedMenu(neededMenu);
    }

    if (!targetKey) {
      setSpotlightRect(null);
      const vw = window.innerWidth;
      const targetCardW = Math.min(340, vw - VIEWPORT_MARGIN * 2);
      const measuredH = cardRef.current?.getBoundingClientRect().height || 210;
      setCardGeom(computeCardGeometry(null, targetCardW, measuredH));
      const focusTimer = window.setTimeout(() => {
        cardRef.current?.focus({ preventScroll: true });
      }, 40);
      return () => window.clearTimeout(focusTimer);
    }

    let cancelled = false;
    const settleDelay = drawerTransitioning
      ? prefersReducedMotion
        ? 40
        : 340
      : 45;

    const extraTimers: number[] = [];

    const resolveTimer = window.setTimeout(() => {
      if (cancelled) return;
      const el = findVisibleTourTarget(targetKey);
      if (!el) {
        // Silently skip missing target step without error
        const nextIdx = stepIndex + direction;
        if (nextIdx >= 0 && nextIdx < totalSteps) {
          jumpToStep(nextIdx, direction);
        } else {
          jumpToStep(totalSteps - 1, 1);
        }
        return;
      }

      try {
        el.scrollIntoView({
          block: neededMenu === 'drawer' ? 'center' : 'nearest',
          inline: 'nearest',
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      } catch {}

      remeasure();
      cardRef.current?.focus({ preventScroll: true });

      extraTimers.push(window.setTimeout(remeasure, 90));
      extraTimers.push(window.setTimeout(remeasure, 240));
    }, settleDelay);

    return () => {
      cancelled = true;
      window.clearTimeout(resolveTimer);
      extraTimers.forEach((t) => window.clearTimeout(t));
    };
  }, [
    isTourOpen,
    stepIndex,
    currentStep.targetKey,
    direction,
    totalSteps,
    prefersReducedMotion,
    requestedMenu,
    setRequestedMenu,
    jumpToStep,
    remeasure,
  ]);

  // Refine card vertical placement once card renders with exact text height
  useLayoutEffect(() => {
    if (!isTourOpen) return;
    const vw = window.innerWidth;
    const targetCardW = Math.min(340, vw - VIEWPORT_MARGIN * 2);
    const measuredH = cardRef.current?.getBoundingClientRect().height;
    if (!measuredH) return;
    setCardGeom(computeCardGeometry(spotlightRect, targetCardW, measuredH));
  }, [isTourOpen, stepIndex, spotlightRect?.top, spotlightRect?.left, spotlightRect?.width, spotlightRect?.height]);

  // Reposition on window resize & scroll (including inner drawer scroll)
  useEffect(() => {
    if (!isTourOpen) return;

    const handleResize = () => {
      const nextMenu = getRequiredMenuForTarget(
        currentStep.targetKey,
        window.innerWidth
      );
      if (nextMenu !== requestedMenu) {
        setRequestedMenu(nextMenu);
        window.setTimeout(remeasure, prefersReducedMotion ? 30 : 320);
      } else {
        remeasure();
      }
    };

    const handleScroll = () => {
      remeasure();
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, { capture: true });
    };
  }, [
    isTourOpen,
    currentStep.targetKey,
    requestedMenu,
    setRequestedMenu,
    prefersReducedMotion,
    remeasure,
  ]);

  // Keyboard navigation: Escape, Left, Right, Enter
  useEffect(() => {
    if (!isTourOpen) return;
    const isLast = stepIndex >= totalSteps - 1;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        skipTour();
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (isLast) {
          completeTour();
        } else {
          nextStep();
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (stepIndex > 0) {
          prevStep();
        }
        return;
      }

      if (e.key === 'Enter') {
        const activeTag = (document.activeElement?.tagName || '').toUpperCase();
        if (
          activeTag === 'BUTTON' ||
          activeTag === 'A' ||
          activeTag === 'INPUT' ||
          activeTag === 'SELECT' ||
          activeTag === 'TEXTAREA'
        ) {
          return;
        }
        e.preventDefault();
        if (isLast) {
          completeTour();
        } else {
          nextStep();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isTourOpen, stepIndex, totalSteps, nextStep, prevStep, skipTour, completeTour]);

  if (!isTourOpen) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= totalSteps - 1;
  const transitionClass = prefersReducedMotion ? '' : 'transition-all duration-200 ease-out';

  return (
    <div className="fixed inset-0 z-[90]" aria-hidden={false}>
      {/* Click blocker over dimmed area so stray clicks don't trigger underlying elements */}
      <div className="fixed inset-0 bg-transparent" aria-hidden="true" />

      {/* SVG Dimmed Backdrop with Rounded Spotlight Cutout */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <mask id="wilddex-tour-spotlight-mask">
            <rect width="100%" height="100%" fill="white" />
            {spotlightRect && (
              <rect
                x={spotlightRect.left}
                y={spotlightRect.top}
                width={spotlightRect.width}
                height={spotlightRect.height}
                rx={SPOTLIGHT_RADIUS}
                ry={SPOTLIGHT_RADIUS}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          width="100%"
          height="100%"
          fill="rgba(12, 22, 16, 0.58)"
          mask="url(#wilddex-tour-spotlight-mask)"
        />
      </svg>

      {/* Spotlight Ring around Target */}
      {spotlightRect && (
        <div
          aria-hidden="true"
          className={`fixed pointer-events-none rounded-[14px] ring-2 ring-primary-fixed shadow-[0_0_0_3px_rgba(255,255,255,0.22)] ${transitionClass}`}
          style={{
            top: spotlightRect.top,
            left: spotlightRect.left,
            width: spotlightRect.width,
            height: spotlightRect.height,
          }}
        />
      )}

      {/* Floating Tour Card */}
      <div
        ref={cardRef}
        data-tour-card="true"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wilddex-tour-title"
        aria-describedby="wilddex-tour-desc"
        tabIndex={-1}
        style={{
          top: cardGeom.top,
          left: cardGeom.left,
          width: cardGeom.width,
        }}
        className={`fixed z-[95] rounded-2xl bg-surface-container-lowest text-on-surface border border-outline-variant/50 shadow-2xl p-4 sm:p-5 focus:outline-none ${transitionClass}`}
      >
        {/* Dynamic Arrow pointing to Target */}
        {spotlightRect && cardGeom.placement === 'bottom' && (
          <div
            aria-hidden="true"
            className="absolute -top-[7px] w-3.5 h-3.5 rotate-45 bg-surface-container-lowest border-t border-l border-outline-variant/50"
            style={{ left: cardGeom.arrowOffset - 7 }}
          />
        )}
        {spotlightRect && cardGeom.placement === 'top' && (
          <div
            aria-hidden="true"
            className="absolute -bottom-[7px] w-3.5 h-3.5 rotate-45 bg-surface-container-lowest border-b border-r border-outline-variant/50"
            style={{ left: cardGeom.arrowOffset - 7 }}
          />
        )}
        {spotlightRect && cardGeom.placement === 'right' && (
          <div
            aria-hidden="true"
            className="absolute -left-[7px] w-3.5 h-3.5 rotate-45 bg-surface-container-lowest border-b border-l border-outline-variant/50"
            style={{ top: cardGeom.arrowOffset - 7 }}
          />
        )}
        {spotlightRect && cardGeom.placement === 'left' && (
          <div
            aria-hidden="true"
            className="absolute -right-[7px] w-3.5 h-3.5 rotate-45 bg-surface-container-lowest border-t border-r border-outline-variant/50"
            style={{ top: cardGeom.arrowOffset - 7 }}
          />
        )}

        {/* Screen-reader live announcement */}
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          Step {stepIndex + 1} of {totalSteps}: {currentStep.title}.{' '}
          {currentStep.description}
        </div>

        {/* Step Counter & Title */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label-sm text-xs font-semibold text-primary tabular-nums">
              {stepIndex + 1} of {totalSteps}
            </span>
          </div>

          <h2
            id="wilddex-tour-title"
            className="font-headline-sm text-base sm:text-lg font-bold text-on-surface leading-snug"
          >
            {currentStep.title}
          </h2>

          <p
            id="wilddex-tour-desc"
            className="font-body-sm text-sm text-on-surface-variant leading-relaxed"
          >
            {currentStep.description}
          </p>
        </div>

        {/* Navigation Buttons */}
        <div className="mt-4 pt-3 border-t border-outline-variant/25 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={skipTour}
            className="px-2 py-2 min-h-[40px] rounded-full text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors motion-reduce:transition-none whitespace-nowrap"
          >
            Skip tour
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isFirst}
              onClick={prevStep}
              className="px-3.5 py-2 min-h-[40px] rounded-full border border-outline-variant/50 text-xs font-semibold text-on-surface hover:bg-surface-container disabled:opacity-40 disabled:cursor-not-allowed transition-colors motion-reduce:transition-none whitespace-nowrap"
            >
              Back
            </button>

            <button
              type="button"
              onClick={isLast ? completeTour : nextStep}
              className="px-4 py-2 min-h-[40px] rounded-full bg-primary text-on-primary text-xs font-semibold shadow-sm hover:opacity-95 transition-opacity motion-reduce:transition-none whitespace-nowrap"
            >
              {isLast ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
