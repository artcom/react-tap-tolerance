import { useEffect, useRef } from "react"

export interface UseTapToleranceOptions {
  /**
   * Maximum distance in CSS pixels a pointer may travel from where it went
   * down and still count as a tap. Defaults to `100`.
   */
  threshold?: number
  /**
   * Maximum distance for a press inside a scroll area that the browser
   * turned into a scroll. Kept smaller than `threshold`, since a longer
   * movement there is a deliberate scroll. Defaults to `30`.
   */
  scrollThreshold?: number
  /** Allow two-finger pinch-zoom on the page. Defaults to `false`. */
  pinchZoom?: boolean
}

interface Press {
  target: Element
  startX: number
  startY: number
  maxDistance: number
  isTouch: boolean
  /** Identifier of the matching touch, if the press is a touch. */
  touchId?: number
  /** Another finger was down at the same time (e.g. a pinch). */
  multiTouch: boolean
  /** The browser cancelled the pointer to scroll; touch events continue. */
  scrolled: boolean
  handled: boolean
}

interface Point {
  clientX: number
  clientY: number
  screenX: number
  screenY: number
}

const DEFAULT_THRESHOLD = 100
const DEFAULT_SCROLL_THRESHOLD = 30

/**
 * Keeps taps clicking on imprecise touch hardware (IR touch frames, touch
 * foils, ...) that reports jitter while a finger rests on the screen. The
 * browser treats such a press as a tiny drag and drops its `click`.
 *
 * Call once near the app root. For every press that never moves more than
 * `threshold` pixels, the hook waits briefly after release; if the browser
 * delivered no click for it, it dispatches one on the element the press
 * started on. Clicks the browser does deliver are left untouched, so each
 * tap produces exactly one click.
 *
 * Inside scroll areas the browser cancels a jittering press to scroll. Such
 * a one-finger press still clicks if it stays within `scrollThreshold`.
 *
 * While mounted, `touch-action: none` (or `pinch-zoom` with `pinchZoom`) is
 * set on `document.body`, so jitter doesn't pan the page. Scroll areas
 * inside the page keep scrolling.
 */
export function useTapTolerance(options: UseTapToleranceOptions = {}): void {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD
  const scrollThreshold = options.scrollThreshold ?? DEFAULT_SCROLL_THRESHOLD
  const pinchZoom = options.pinchZoom ?? false
  const limitsRef = useRef({ threshold, scrollThreshold })

  useEffect(() => {
    limitsRef.current = { threshold, scrollThreshold }
  }, [threshold, scrollThreshold])

  useEffect(() => {
    const previousTouchAction = document.body.style.touchAction
    document.body.style.touchAction = pinchZoom ? "pinch-zoom" : "none"
    return () => {
      document.body.style.touchAction = previousTouchAction
    }
  }, [pinchZoom])

  useEffect(() => {
    const active = new Map<number, Press>()
    const touches = new Map<number, Press>()
    const pending = new Set<Press>()
    const ownClicks = new WeakSet<Event>()
    const frames = new Set<number>()
    const timeouts = new Set<number>()

    const track = (press: Press, point: Point) => {
      press.maxDistance = Math.max(
        press.maxDistance,
        Math.hypot(point.clientX - press.startX, point.clientY - press.startY),
      )
    }

    const release = (press: Press, point: Point) => {
      const { threshold, scrollThreshold } = limitsRef.current
      if (press.maxDistance > (press.scrolled ? scrollThreshold : threshold)) {
        return
      }

      const init: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: point.clientX,
        clientY: point.clientY,
        screenX: point.screenX,
        screenY: point.screenY,
        button: 0,
        detail: 1,
        view: window,
      }

      // The browser dispatches its own click (if any) right after
      // pointerup; wait a frame plus a task before deciding it dropped it.
      pending.add(press)
      const frame = requestAnimationFrame(() => {
        frames.delete(frame)
        const timeout = window.setTimeout(() => {
          timeouts.delete(timeout)
          pending.delete(press)
          if (!press.handled) dispatchClick(press.target, init)
        })
        timeouts.add(timeout)
      })
      frames.add(frame)
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return
      const press: Press = {
        target: event.target,
        startX: event.clientX,
        startY: event.clientY,
        maxDistance: 0,
        isTouch: event.pointerType === "touch",
        multiTouch: false,
        scrolled: false,
        handled: false,
      }
      if (press.isTouch) {
        for (const other of active.values()) {
          if (!other.isTouch) continue
          other.multiTouch = true
          press.multiTouch = true
        }
      }
      active.set(event.pointerId, press)
    }

    const onTouchStart = (event: TouchEvent) => {
      for (const touch of Array.from(event.changedTouches)) {
        // Chrome reports pointerdown first; link the touch to the unlinked
        // touch press that started closest to it.
        let closest: Press | undefined
        let closestDistance = Infinity
        for (const press of active.values()) {
          if (!press.isTouch || press.touchId !== undefined) continue
          const distance = Math.hypot(
            touch.clientX - press.startX,
            touch.clientY - press.startY,
          )
          if (distance < closestDistance) {
            closest = press
            closestDistance = distance
          }
        }
        if (!closest) continue
        closest.touchId = touch.identifier
        touches.set(touch.identifier, closest)
      }
    }

    const onPointerMove = (event: PointerEvent) => {
      const press = active.get(event.pointerId)
      if (press) track(press, event)
    }

    const onTouchMove = (event: TouchEvent) => {
      for (const touch of Array.from(event.changedTouches)) {
        const press = touches.get(touch.identifier)
        if (press) track(press, touch)
      }
    }

    const onPointerCancel = (event: PointerEvent) => {
      const press = active.get(event.pointerId)
      active.delete(event.pointerId)
      if (press?.touchId === undefined) return
      // A single finger cancelled by the browser is a scroll; follow it via
      // touch events. Multi-finger gestures (pinch) never click.
      if (press.multiTouch) touches.delete(press.touchId)
      else press.scrolled = true
    }

    const onTouchEnd = (event: TouchEvent) => {
      for (const touch of Array.from(event.changedTouches)) {
        const press = touches.get(touch.identifier)
        touches.delete(touch.identifier)
        if (press?.scrolled) release(press, touch)
      }
    }

    const onTouchCancel = (event: TouchEvent) => {
      for (const touch of Array.from(event.changedTouches)) {
        touches.delete(touch.identifier)
      }
    }

    const onPointerUp = (event: PointerEvent) => {
      const press = active.get(event.pointerId)
      active.delete(event.pointerId)
      if (!press) return
      if (press.touchId !== undefined) touches.delete(press.touchId)
      track(press, event)
      release(press, event)
    }

    const onClick = (event: MouseEvent) => {
      if (ownClicks.has(event) || !(event.target instanceof Node)) return
      for (const press of pending) {
        if (event.target === press.target) {
          press.handled = true
        } else if (event.target.contains(press.target)) {
          // The browser targets the common ancestor of the down and up
          // targets when they differ, so the pressed element would miss
          // its click. Swallow it; ours bubbles through the ancestor too.
          event.preventDefault()
          event.stopImmediatePropagation()
        }
      }
    }

    const dispatchClick = (target: Element, init: MouseEventInit) => {
      if (!target.isConnected || target.closest(":disabled")) return
      const click = new MouseEvent("click", init)
      ownClicks.add(click)
      target.dispatchEvent(click)
    }

    const listeners = [
      ["pointerdown", onPointerDown],
      ["pointermove", onPointerMove],
      ["pointerup", onPointerUp],
      ["pointercancel", onPointerCancel],
      ["touchstart", onTouchStart],
      ["touchmove", onTouchMove],
      ["touchend", onTouchEnd],
      ["touchcancel", onTouchCancel],
      ["click", onClick],
    ] as const

    for (const [type, listener] of listeners) {
      // Passive touch listeners keep scrolling smooth; click must stay
      // non-passive so a misdirected click can be cancelled.
      document.addEventListener(type, listener as EventListener, {
        capture: true,
        passive: type.startsWith("touch"),
      })
    }

    return () => {
      for (const [type, listener] of listeners) {
        document.removeEventListener(type, listener as EventListener, true)
      }
      frames.forEach(cancelAnimationFrame)
      timeouts.forEach(clearTimeout)
    }
  }, [])
}
