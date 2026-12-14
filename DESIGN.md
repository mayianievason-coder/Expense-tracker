# Ledgerly design rules

Short and enforceable. If a screen breaks one of these, fix the screen, not the rule.

## Tokens

All colors are CSS variables in [src/app/globals.css](src/app/globals.css), with light and dark values. Use the Tailwind names, never raw hex in components.

| Role | Tailwind class | Use for |
|---|---|---|
| Page / surface | `bg-bg`, `bg-surface`, `bg-surface-2` | Backgrounds, cards, subtle fills |
| Lines | `border-line` | Card borders, dividers |
| Ink | `text-ink`, `text-ink-2`, `text-ink-3` | Primary, secondary, muted text |
| Accent | `bg-accent`, `text-accent`, `bg-accent-soft` | Primary actions, links, active nav |
| Status | `text-good` / `text-warn` / `text-bad` (+ `-soft` fills) | State only: paid, due soon, overdue, over budget |
| Chart bars | `var(--bar)` | Every magnitude bar (one hue) |

Category identity colors: the 8-hue validated palette in [src/lib/constants.ts](src/lib/constants.ts), always in that order.

## Components

Shared controls live in [src/app/components.css](src/app/components.css) (`.btn`, `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-danger`, `.btn-sm`, `.input`). They sit in the `components` CSS layer, so Tailwind utilities can adjust them. Layout pieces (`Card`, `Stat`, `Badge`, `Field`, `Notice`, `EmptyState`, `PageHeader`) are in [src/components/ui.tsx](src/components/ui.tsx).

## Rules

- **One accent.** No gradients, glassmorphism, drop-shadow stacks, or decorative illustrations.
- **No emoji as icons.** Use the stroke icons in the shell; status glyphs (▲ ⚠ ✓) only next to text.
- **Status is never color alone.** Pair the color with a word or glyph ("▲ Over budget").
- **Numbers use tabular figures** (`tabular` class) and the workspace currency via `formatMoney`.
- **Every list has an empty state** that says what to do next, and every form error says how to fix it.
- **Mobile first.** Every page works at 360 px wide with no horizontal scroll; tap targets ≥ 36 px.
- **Charts:** one hue for magnitude, no dual axes, a table view for each chart, labels in ink colors (not series colors).
- **Copy:** plain and specific. "Rent (KES 25,000) is due tomorrow", not "Friendly reminder!". No exclamation marks in system messages.
