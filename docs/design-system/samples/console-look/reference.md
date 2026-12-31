# The reference for the look of the admin console

This file is written in ASD-STE100 Simplified Technical English. It has the values of the design system that
the owner wants for the admin console (R1-161). They are a start: change a value when it breaks a contrast
rule, and say so.

## Shape and type

- Font: IBM Plex Sans for text, headings and numbers; IBM Plex Mono for codes. Bold 700, semibold 600.
- Text steps: 12, 14 (the normal text), 16, 18, 20, 24, 30, 36 px. Space steps: 4, 8, 12, 16, 20, 24, 28, 32 px.
- Radius: card 18, small card 12, well 14, field and menu item 10, button 12 px, pill full.
- Icons: a line icon of 16 px, line width 1.75, round ends (Lucide style).
- Group titles: 700, capitals, letter space 0.16em, `ink-muted`.

## Raised and pressed

The page, the cards and the menu have the same ground (`canvas`). A shadow pair makes the shape.

| Name | Light | Dark |
| --- | --- | --- |
| raised (card, menu, dialog) | `7px 7px 16px ink/0.16, -7px -7px 16px surface/0.9` | `7px 7px 15px black/0.6, -5px -5px 12px line-strong/0.24, inset 1px 1px 0 line-strong/0.4` |
| raised, small (button, chip) | `4px 4px 8px ink/0.16, -4px -4px 8px surface/0.9` | `4px 4px 8px black/0.6, -3px -3px 7px line-strong/0.24, inset 1px 1px 0 line-strong/0.4` |
| pressed (well, table frame) | `inset 4px 4px 10px ink/0.16, inset -4px -4px 10px surface/0.9` | `inset 4px 4px 10px black/0.6, inset -3px -3px 9px line-strong/0.24` |
| pressed, small (field, selected item) | `inset 2px 2px 5px ink/0.15, inset -2px -2px 5px surface/0.9` | `inset 2px 2px 5px black/0.6, inset -2px -2px 5px line-strong/0.24` |
| strip | `0 4px 9px -2px ink/0.15, inset 0 1px 0 surface/0.9` | `0 4px 9px -2px black/0.55, inset 0 1px 0 line-strong/0.5` |

- Field: pressed, with a 1 px edge in `ink-faint`. Secondary button: raised small, a 1 px edge in `ink-faint`,
  text in `accent-strong`, 32 px high at least; pressed when active. Primary button: `accent-strong` fill, no
  shadow. Locked button: a dashed edge.
- Tab, segment and menu item: transparent; the selected one is pressed, with `accent-strong` semibold text.
- Number card: a raised card with a 3 px colour bar at the top edge, 18 px from each side.
- Table: the rows stand in a pressed well with 4 px of padding.

## Frame

- Header: 48 px, `chrome` ground, `on-dark` text. Left the logo and the product name; right the person, the
  role below the name in smaller text, the display controls and the log-out button (thin light edge).
- A bar of 40 px below it in `chrome-nav`, with a few main links; the selected one has a lighter ground.
- Side menu: a raised panel, 20 px from the header and the left edge; 240 px, or 64 px when small. A row with
  the title and a button that changes the size. Each item: icon, text, 6 px by 12 px of padding, 10 px radius.
  When small: only the icon in the centre, the group title becomes a thin line, and the link keeps its name for
  screen readers and as a tooltip. The width changes in 0.2 s.
- At 767 px and below the menu is small at the start; when opened it lies over the page and closes after a move
  to another page.
- Page strip: at least 56 px high, below the bar, with the breadcrumb and the state of the page.
- Page: 16 px of padding, cards 16 px apart, at most 1200 px wide on the management pages.
- Footer: 32 px, `chrome` ground, small light text.

## Colours

| Role | Set 1 Light | Set 1 Dark | Set 2 Light | Set 2 Dark |
| --- | --- | --- | --- | --- |
| `canvas` | #F2F4F7 | #141B25 | #F1F5F9 | #0F1724 |
| `surface` | #FFFFFF | #1A222D | #FFFFFF | #162032 |
| `well` | #F9FAFB | #212B37 | #F8FAFC | #1C2A3E |
| `well-deep` | #F3F4F6 | #283341 | #EEF2F7 | #22324A |
| `line` | #E5E7EB | #2E3A49 | #E2E8F0 | #2A3B55 |
| `line-strong` | #D1D5DB | #3D4A5B | #CBD5E1 | #3A4D6B |
| `ink` | #1A2230 | #E8ECF1 | #0F172A | #E6EDF5 |
| `ink-muted` | #4A5464 | #A7B2C0 | #475569 | #A3B3C7 |
| `ink-faint` | #5F6F85 | #8791A5 | #607086 | #8696AD |
| `accent` | #00A651 | #3DCD58 | #1D4ED8 | #8C9EFF |
| `accent-strong` | #007C3C | #65D77A | #1E40AF | #A9C1FF |
| `chrome` | #1D2430 | #0F1620 | #0F1E36 | #0A1220 |
| `chrome-nav` | #007C3C | #007C3C | #1E40AF | #1E40AF |
| `on-dark` | #FFFFFF | #FFFFFF | same | same |
| `on-accent` | #FFFFFF | #0F1620 | #FFFFFF | #0A1220 |
| `focus` | #00A651 | #3DCD58 | #1D4ED8 | #8C9EFF |
| `critical` | #DC2626 | #DC2626 | same | same |
| `critical-ink` | #B91C1C | #E86A6A | same | same |
| `critical-wash` | #FEF2F2 | #371515 | same | same |
| `critical-line` | #FECACA | #6B2E2E | same | same |
| `warning` | #F59E0B | #F59E0B | same | same |
| `warning-ink` | #78350F | #EB8F5C | same | same |
| `warning-wash` | #FFFBEB | #372B15 | same | same |
| `warning-line` | #FDE68A | #6B542E | same | same |
| `ok-ink` | #064E3B | #0DAD83 | same | same |
| `ok-wash` | #ECFDF5 | #15372E | same | same |
| `info` | #0EA5E9 | #0EA5E9 | same | same |
| `info-ink` | #075985 | #0C98E3 | same | same |
| `info-wash` | #F0F9FF | #152D37 | same | same |
| `info-line` | #BAE6FD | #2E586B | same | same |
| `accent-on-chrome` | #00A651 | #3DCD58 | #A5B4FC | #8C9EFF |

"same" means the value of set 1. Set 3 takes the orange and the navy of `docs/design-system/tokens.json` for
`accent`, `accent-strong`, `chrome`, `chrome-nav` and `focus`, and the greys of set 2.
The text on `accent` in set 1 Light does not reach 4.5:1, so use `accent-strong` for a button with text.
