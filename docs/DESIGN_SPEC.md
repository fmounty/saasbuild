# Design & Motion Spec

> Apple-grade feel, built from open tools. We **don't** use Apple's fonts, icons or trademarks: SF Pro and SF Symbols are licensed for Apple platforms only. We use **Inter** or **Geist** (SIL OFL) and **Lucide** icons (ISC). Library: **Motion** for springs, layout and drag; **dnd-kit** for accessible drag and drop.

## 1. Core rules

| ID | Rule | How |
|---|---|---|
| DS-01 | **Never make the user wait.** Input gets visual feedback within 100 ms. No UI transition is longer than 300 ms. Data changes are optimistic, then reconciled. | Springs, optimistic Server Actions, skeletons only after 300 ms |
| DS-02 | **Everything is interruptible.** Animations are springs that retarget from their *current* position and velocity. No CSS keyframes for interactive state. Never `await` an animation before accepting the next input. | Motion `animate` / `motion.*` values |
| DS-03 | **Reverse, don't restart.** If a menu is closed while it's still opening, it turns around from where it is, at once. | Same spring, new target |
| DS-04 | **Momentum.** Fast flicks travel further than slow drags: release velocity is projected (`target = position + velocity × 0.2`) and the nearest snap point to the *projected* position wins. | Motion `drag` with `dragTransition` inertia; custom projection for sheets |
| DS-05 | **Depth.** Menus, popovers and sheets render in a portal *above* the content, never inside its layout. Bigger surface = higher elevation = deeper shadow. While a sheet or modal is open, the content behind is dimmed and pushed back (scale 0.98, translateY 4px). | Elevation tokens §3 |
| DS-06 | **Reduced motion.** With `prefers-reduced-motion: reduce`, movement is replaced by short opacity fades (≤ 150 ms). Magnetic, spotlight and parallax effects are off. Counters jump to their final value. | `useReducedMotion()` in every primitive |
| DS-07 | **Pointer-only effects** (magnetic, spotlight) only run on `(hover: hover) and (pointer: fine)`. | Media query hook |

## 2. Motion tokens

```ts
export const spring = {
  press:  { type: 'spring', stiffness: 700, damping: 35, mass: 0.6 }, // snappy
  ui:     { type: 'spring', stiffness: 420, damping: 38 },            // menus, tabs
  layout: { type: 'spring', stiffness: 320, damping: 34 },            // cards, rows
  sheet:  { type: 'spring', stiffness: 260, damping: 30 },            // large surfaces
};
export const fade = { duration: 0.15, ease: [0.2, 0, 0, 1] };         // reduced-motion fallback
```

## 3. Elevation & dimming tokens

| Token | Used for | Shadow | Backdrop |
|---|---|---|---|
| `e1` | buttons, inputs | `0 1px 2px rgb(0 0 0 / .06)` | — |
| `e2` | cards | `0 2px 8px rgb(0 0 0 / .08)` | — |
| `e3` | menus, popovers, tooltips | `0 8px 24px rgb(0 0 0 / .12), 0 2px 6px rgb(0 0 0 / .08)` | none (click-outside closes) |
| `e4` | sheets, dialogs | `0 24px 64px rgb(0 0 0 / .18), 0 8px 16px rgb(0 0 0 / .10)` | scrim `rgb(0 0 0 / .32)` + content `scale(.98)` |

Dark mode uses lighter surfaces for higher elevations, not only bigger shadows.

## 4. The 13 interactions

| # | Interaction | Behaviour | Implementation | Accessibility |
|---|---|---|---|---|
| 1 | **Button press** | Shrinks to `scale(0.97)` on press, springs back on release or cancel | `<Pressable>`: `whileTap={{ scale: .97 }}`, `spring.press` | Same feedback on keyboard `Space`/`Enter` |
| 2 | **Tab indicator** | Highlight slides to the newly selected tab | Shared `layoutId="tab-indicator"`, `spring.ui` | `role="tablist"`, arrow-key navigation, `aria-selected` |
| 3 | **Number counter** | Counts from the current displayed value to the new one (≤ 600 ms) | `animate(from, to)` → `useTransform` → text. `font-variant-numeric: tabular-nums` | `aria-live` announces the *final* value once. Reduced motion = jump |
| 4 | **Expanding card** | Card grows from where it already is into its detail view, and collapses back to the same spot | Shared `layoutId` per card. Scroll position preserved | Focus moves into the expanded card and returns to the card on close. `Esc` closes |
| 5 | **Magnetic button** | Leans up to 6 px toward the pointer within an 80 px radius, springs home on leave | `useMotionValue` x/y, strength 0.25, `spring.ui` | Off for touch and reduced motion. The hit area never moves away from the pointer |
| 6 | **Mouse spotlight** | Soft radial light follows the cursor on cards/hero | CSS vars `--mx/--my` set on `pointermove` via rAF. `radial-gradient` overlay with `pointer-events: none` | Decorative only. Text contrast checked *with* the spotlight on. Off for reduced motion |
| 7 | **Icon morphing** | One icon reshapes into the next (menu ↔ close, play ↔ pause, copy ↔ check) | SVG path interpolation (`flubber`) when point counts differ, `d` spring otherwise | Accessible name updates with state (`aria-label`/`aria-pressed`) |
| 8 | **Expanding button** | Icon-only button reveals its label on hover, focus or long-press, and always on first use | Width animates via layout animation. Label in DOM always | Label is always the accessible name, never only revealed visually |
| 9 | **Slide direction** | Forward navigation enters from the right, back navigation from the left (mirrored for RTL) | Router wrapper tracks history index → `direction` → `AnimatePresence custom` | Focus moved to the new page's `<h1>`. Reduced motion = fade |
| 10 | **Animated sorting** | When rows reorder, each row visibly moves to its new place | `layout` prop on each row, keyed by stable ID, `spring.layout` | Announce "Sorted by X, ascending" via live region |
| 11 | **Drag & drop** | Other items slide out of the way *while* dragging. The drop target opens a gap | dnd-kit `SortableContext` + Motion layout | Keyboard dragging (Space to lift, arrows, Space to drop) + visible "Move up/down" buttons (WCAG 2.5.7) + announcements |
| 12 | **Interruptible animations** | Change of mind mid-animation reacts at once from the current state | Rule DS-02. Every primitive tested by firing the opposite input at 50% progress | — |
| 13 | **Animated undo** | Deleted item collapses and leaves. The "Undo" toast brings it back into the *same* slot with the same motion reversed | Item kept in state as `pendingDelete` until the toast expires. The server delete is deferred or soft. `AnimatePresence` + layout | Toast stays ≥ 8 s, pauses on hover/focus, is reachable by keyboard, announced via `role="status"` |

## 5. Concentric border radius

Nested rounded shapes share a centre: the inner radius equals the outer radius minus the gap between them. **Count the border in the gap.** The subtraction only looks right for small gaps, so we clamp: **never go below half the outer radius**.

```
inner = max(outer − (padding + borderWidth), outer ÷ 2)
```

```css
.nest {
  --r-outer: 20px; --pad: 8px; --bw: 1px;
  border-radius: var(--r-outer);
  padding: var(--pad);
  border: var(--bw) solid var(--line);
}
.nest > .inner {
  border-radius: max(calc(var(--r-outer) - var(--pad) - var(--bw)), calc(var(--r-outer) / 2));
}
```

| Outer | Padding | Border | Raw subtraction | **Used** | Why |
|---|---|---|---|---|---|
| 20 | 8 | 1 | 11 | **11** | small gap → exact concentric |
| 24 | 8 | 1 | 15 | **15** | small gap → exact concentric |
| 24 | 16 | 1 | 7 | **12** | big gap → clamped to ½ outer |
| 16 | 4 | 0 | 12 | **12** | no border |
| 12 | 12 | 0 | 0 | **6** | would be square → clamped |

Unit test `radius.test.ts` covers this table. Radius scale: 6 · 10 · 14 · 20 · 28 (outer surfaces only; inner radii are always derived).

## 6. Colour & type
- Text contrast ≥ 4.5:1 (≥ 3:1 for large text and UI boundaries), checked in both themes. Tokens live in `styles/tokens.css`.
- Type: Inter/Geist, 16 px base, 1.5 line height, `tabular-nums` for data.
- Focus ring: 2 px solid accent + 2 px offset, always visible on keyboard focus, never hidden by sticky headers (WCAG 2.4.11).
