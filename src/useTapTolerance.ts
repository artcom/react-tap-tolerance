import { useEffect, useRef } from "react"

export interface UseTapToleranceOptions {
  /**
   * Maximum distance in CSS pixels a pointer may travel from where it went
   * down and still count as a tap. Defaults to `100`.
   */
  threshold?: number
}

interface Press {
  target: Element
  startX: number
  startY: number
  exceeded: boolean
  handled: boolean
}

const DEFAULT_THRESHOLD = 100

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
 * While mounted, `touch-action: none` is set on `document.body` so the
 * browser doesn't turn jitter into panning and cancel the pointer. This
 * disables native scrolling and pinch-zoom on the page.
 */
export function useTapTolerance(options: UseTapToleranceOptions = {}): void {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD
  const thresholdRef = useRef(threshold)

  useEffect(() => {
    thresholdRef.current = threshold
  }, [threshold])

  useEffect(() => {
    const active = new Map<number, Press>()
    const pending = new Set<Press>()
    const ownClicks = new WeakSet<Event>()
    const frames = new Set<number>()
    const timeouts = new Set<number>()

    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return
      active.set(event.pointerId, {
        target: event.target,
        startX: event.clientX,
        startY: event.clientY,
        exceeded: false,
        handled: false,
      })
    }

    const onPointerMove = (event: PointerEvent) => {
      const press = active.get(event.pointerId)
      if (!press || press.exceeded) return
      const distance = Math.hypot(
        event.clientX - press.startX,
        event.clientY - press.startY,
      )
      if (distance > thresholdRef.current) press.exceeded = true
    }

    const onPointerCancel = (event: PointerEvent) => {
      active.delete(event.pointerId)
    }

    const onPointerUp = (event: PointerEvent) => {
      const press = active.get(event.pointerId)
      active.delete(event.pointerId)
      if (!press || press.exceeded) return

      const init: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: event.clientX,
        clientY: event.clientY,
        screenX: event.screenX,
        screenY: event.screenY,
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

    const previousTouchAction = document.body.style.touchAction
    document.body.style.touchAction = "none"

    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("pointermove", onPointerMove, true)
    document.addEventListener("pointerup", onPointerUp, true)
    document.addEventListener("pointercancel", onPointerCancel, true)
    document.addEventListener("click", onClick, true)

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      document.removeEventListener("pointermove", onPointerMove, true)
      document.removeEventListener("pointerup", onPointerUp, true)
      document.removeEventListener("pointercancel", onPointerCancel, true)
      document.removeEventListener("click", onClick, true)
      frames.forEach(cancelAnimationFrame)
      timeouts.forEach(clearTimeout)
      document.body.style.touchAction = previousTouchAction
    }
  }, [])
}
