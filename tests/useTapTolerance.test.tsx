import { renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useTapTolerance } from "../src/useTapTolerance"

function mount(html: string): HTMLElement {
  const container = document.createElement("div")
  container.innerHTML = html
  document.body.appendChild(container)
  return container
}

function query(root: ParentNode, selector: string): Element {
  const element = root.querySelector(selector)
  if (!element) throw new Error(`No element matches ${selector}`)
  return element
}

function pointer(
  type: string,
  target: EventTarget,
  x: number,
  y: number,
  pointerId = 1,
): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      pointerId,
    }),
  )
}

/** Simulates the browser's own click after a press. */
function nativeClick(target: EventTarget): void {
  target.dispatchEvent(new MouseEvent("click", { bubbles: true }))
}

function countClicks(element: Element): () => number {
  let count = 0
  element.addEventListener("click", () => {
    count++
  })
  return () => count
}

async function flush(): Promise<void> {
  await vi.runAllTimersAsync()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "requestAnimationFrame"] })
})

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ""
  document.body.removeAttribute("style")
})

describe("useTapTolerance", () => {
  it("clicks when the browser dropped the click for a still press", async () => {
    const button = query(mount("<button>Go</button>"), "button")
    const clicks = countClicks(button)
    renderHook(() => {
      useTapTolerance()
    })

    pointer("pointerdown", button, 10, 10)
    pointer("pointerup", button, 10, 10)
    await flush()

    expect(clicks()).toBe(1)
  })

  it("clicks the pressed element after jitter within the threshold", async () => {
    const container = mount(
      "<button id='a'>A</button><button id='b'>B</button>",
    )
    const a = query(container, "#a")
    const b = query(container, "#b")
    const clicksA = countClicks(a)
    const clicksB = countClicks(b)
    renderHook(() => {
      useTapTolerance({ threshold: 20 })
    })

    pointer("pointerdown", a, 10, 10)
    pointer("pointermove", b, 25, 10)
    pointer("pointerup", b, 25, 10)
    await flush()

    expect(clicksA()).toBe(1)
    expect(clicksB()).toBe(0)
  })

  it("does not add a click when the browser already clicked", async () => {
    const button = query(mount("<button>Go</button>"), "button")
    const clicks = countClicks(button)
    renderHook(() => {
      useTapTolerance()
    })

    pointer("pointerdown", button, 10, 10)
    pointer("pointermove", button, 12, 10)
    pointer("pointerup", button, 12, 10)
    nativeClick(button)
    await flush()

    expect(clicks()).toBe(1)
  })

  it("moves an ancestor-targeted native click onto the pressed element", async () => {
    const container = mount(
      "<button id='a'>A</button><button id='b'>B</button>",
    )
    const a = query(container, "#a")
    const b = query(container, "#b")
    const clicksA = countClicks(a)
    const clicksContainer = countClicks(container)
    renderHook(() => {
      useTapTolerance()
    })

    pointer("pointerdown", a, 10, 10)
    pointer("pointermove", b, 60, 10)
    pointer("pointerup", b, 60, 10)
    nativeClick(container)
    await flush()

    expect(clicksA()).toBe(1)
    expect(clicksContainer()).toBe(1)
  })

  it("does not click once the press exceeded the threshold, even if it returns", async () => {
    const button = query(mount("<button>Go</button>"), "button")
    const clicks = countClicks(button)
    renderHook(() => {
      useTapTolerance({ threshold: 20 })
    })

    pointer("pointerdown", button, 10, 10)
    pointer("pointermove", button, 50, 10)
    pointer("pointermove", button, 10, 10)
    pointer("pointerup", button, 10, 10)
    await flush()

    expect(clicks()).toBe(0)
  })

  it("does not click a cancelled press", async () => {
    const button = query(mount("<button>Go</button>"), "button")
    const clicks = countClicks(button)
    renderHook(() => {
      useTapTolerance()
    })

    pointer("pointerdown", button, 10, 10)
    pointer("pointercancel", button, 10, 10)
    pointer("pointerup", button, 10, 10)
    await flush()

    expect(clicks()).toBe(0)
  })

  it("tracks simultaneous pointers independently", async () => {
    const container = mount(
      "<button id='a'>A</button><button id='b'>B</button>",
    )
    const a = query(container, "#a")
    const b = query(container, "#b")
    const clicksA = countClicks(a)
    const clicksB = countClicks(b)
    renderHook(() => {
      useTapTolerance({ threshold: 20 })
    })

    pointer("pointerdown", a, 10, 10, 1)
    pointer("pointerdown", b, 100, 100, 2)
    pointer("pointermove", b, 300, 100, 2)
    pointer("pointerup", a, 10, 10, 1)
    pointer("pointerup", b, 300, 100, 2)
    await flush()

    expect(clicksA()).toBe(1)
    expect(clicksB()).toBe(0)
  })

  it("does not click disabled elements", async () => {
    const container = mount("<fieldset disabled><button>Go</button></fieldset>")
    const button = query(container, "button")
    const clicks = countClicks(container)
    renderHook(() => {
      useTapTolerance()
    })

    pointer("pointerdown", button, 10, 10)
    pointer("pointerup", button, 10, 10)
    await flush()

    expect(clicks()).toBe(0)
  })

  it("does not click elements removed during the press", async () => {
    const container = mount("<button>Go</button>")
    const button = query(container, "button")
    const clicks = countClicks(button)
    renderHook(() => {
      useTapTolerance()
    })

    pointer("pointerdown", button, 10, 10)
    pointer("pointerup", button, 10, 10)
    button.remove()
    await flush()

    expect(clicks()).toBe(0)
  })

  it("sets touch-action while mounted and restores it on unmount", async () => {
    document.body.style.touchAction = "pan-y"
    const button = query(mount("<button>Go</button>"), "button")
    const clicks = countClicks(button)
    const { unmount } = renderHook(() => {
      useTapTolerance()
    })

    expect(document.body.style.touchAction).toBe("none")

    unmount()
    expect(document.body.style.touchAction).toBe("pan-y")

    pointer("pointerdown", button, 10, 10)
    pointer("pointerup", button, 10, 10)
    await flush()
    expect(clicks()).toBe(0)
  })
})
