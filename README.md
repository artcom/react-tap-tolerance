# @artcom/react-tap-tolerance

A React hook that keeps taps clicking on imprecise touch hardware - IR touch
frames, touch foils and similar - where the reported position jitters while
a finger rests on the screen. Browsers treat such a press as a tiny drag and
drop its `click`, so buttons feel unresponsive. This hook fills in the
missing clicks.

## Installation

```bash
npm install @artcom/react-tap-tolerance
```

## Usage

Call the hook once near the root of your app. Every `onClick` in the app
benefits; no per-component changes are needed.

```tsx
import { useTapTolerance } from "@artcom/react-tap-tolerance"

function App() {
  useTapTolerance()

  return <YourApp />
}
```

### `useTapTolerance(options?)`

| Option      | Type     | Default | Description                                                                   |
| ----------- | -------- | ------- | ----------------------------------------------------------------------------- |
| `threshold` | `number` | `100`   | Max distance in CSS pixels a pointer may travel from its start and still tap. |

## How it works

For every pointer (touch, pen or mouse) the hook remembers where it went
down and on which element.

- If the pointer ever moves further than `threshold`, the press is a drag
  and never produces a click from the hook - even if it comes back.
- On release, the hook waits a frame. If the browser delivered its own click
  for the press, nothing happens. Otherwise the hook dispatches a `click` on
  the element the press started on.
- If the browser clicks a common ancestor instead (because the pointer
  drifted onto a neighbouring element), that click is replaced by one on the
  pressed element. It still bubbles through the ancestor.
- Presses on disabled or removed elements and cancelled pointers never
  click.

Each tap therefore produces exactly one click. Clicks the browser delivers
correctly, and keyboard clicks, are left untouched.

### `touch-action: none`

While mounted, the hook sets `touch-action: none` on `document.body`, so the
browser doesn't turn jitter into panning and cancel the pointer. This
disables native scrolling and pinch-zoom on the page; the previous value is
restored on unmount.

## Development

```bash
npm install
npm test
npm run lint
npm run build
```
