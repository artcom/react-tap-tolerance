# react-tap-tolerance — design

## Intent

Imprecise touch hardware (IR touch frames, touch foils) reports jitter while a
finger rests on the screen. The browser then treats a tap as a tiny drag and
drops the `click`. Kiosk apps need those taps to still click.

Extracted from an internal `useGlobalDrag` hook so own React kiosk apps can
`npm install` it instead of copying it. Packaging and tooling mirror
`@artcom/react-debug-clickables`.

## Goals

- `@artcom/react-tap-tolerance`, MIT, React 18/19 peer dependency.
- One hook, called once near the app root:
  ```tsx
  import { useTapTolerance } from "@artcom/react-tap-tolerance"
  useTapTolerance({ threshold: 100 }) // options optional
  ```
- A press that never moves more than `threshold` px (default `100`) from its
  start produces **exactly one** click on the element it went down on.
- Fix the bugs found in the original hook (see below).

## Non-goals

- Drag/swipe/gesture recognition, scrolling support.
- Framework-free core, MQTT wrapper, other frameworks.
- Migrating the existing apps to the package (separate follow-up).

## Anti-goals

- Double clicks.
- Swallowing or delaying clicks the browser already delivers.
- Any reference to the original client, exhibits or venue in code, docs, tests
  or git history.

## Approaches considered

1. **Fill in only missing clicks** (chosen). After `pointerup`, wait briefly;
   if the browser delivered a click for this press, do nothing, else dispatch
   one. Leaves native, keyboard and third-party click handling untouched.
   Cost: a filled-in click arrives a few ms late.
2. Own all pointer clicks: suppress native clicks, always dispatch our own.
   Predictable, but fights other native-click consumers and risks lost clicks.

## Behaviour

- Document-level listeners: `pointerdown`, `pointermove`, `pointerup`,
  `pointercancel`, plus a capture-phase `click` listener.
- Per `pointerId` press record: start position, down target, `exceeded` flag.
  All pointer types (some IR frames emulate a mouse).
- `pointermove`: if distance from start ever exceeds `threshold`, mark the
  press as a drag; it never clicks, even if the finger comes back.
- `pointercancel`: drop the press.
- `pointerup` within threshold: schedule a check after a short window. If no
  foreign click was seen since the press began, dispatch
  `new MouseEvent("click", { bubbles, cancelable, clientX, clientY, ... })` on
  the down target.
- Foreign-click detection: every click not dispatched by the hook (tracked via
  a `WeakSet` of our events). Avoids relying on `isTrusted`, which tests can't
  fake.
- A foreign click counts only if it targets the pressed element itself. If
  it targets an ancestor (browser chose the common ancestor of down/up
  targets after drift), it is swallowed and replaced by ours, which bubbles
  through that ancestor. Found during real-Chrome verification.
- Skip dispatch if the target is disconnected or `:disabled` (incl. ancestors).
- Sets `touch-action: none` on `document.body` while mounted (otherwise the
  browser pans and cancels the pointer); restores the previous value on
  unmount. Documented: disables native scroll/pinch on the page.
- Listeners registered once per mount; `threshold` read via ref.

## Original bugs fixed

1. `document.style` crash (one copy).
2. Null target crash on a press with no `pointermove`.
3. Double click when the browser also clicks.
4. Clicked the last-hovered element instead of the pressed one.
5. No per-pointer tracking / `pointercancel` handling.

## Left to the builder

- Length of the wait window: shortest value that reliably sees the browser's
  own touch click in Chrome (start with one `setTimeout` after a
  `requestAnimationFrame`); keep it an internal constant.
- Tests (vitest + happy-dom): tap without move → 1 click; jitter within
  threshold → 1 click on down target; foreign click present → no extra click;
  exceed-then-return → 0 clicks; pointercancel → 0; two simultaneous pointers;
  disabled target → 0; unmount restores `touch-action` and removes listeners.
- README in the style of react-debug-clickables, neutral wording.
