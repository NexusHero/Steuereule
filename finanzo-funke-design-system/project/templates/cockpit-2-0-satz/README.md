# Cockpit 2.0 "Satz": design handoff

The tax return reads as a short text. The person taps a phrase to change it, and the refund above changes with it.
The stakeholder chose this direction on 2026-12-22 out of four, then asked for a large lime area behind the refund.

- `prototype.html`: open it in a browser, no build needed. It is throwaway code; take the look and the behaviour, not the code.
- `prototype-core.ts`: the readable source of the calculation bundled into the prototype. It calls `packages/core`.
- `screenshots/`: phone, tablet and desktop, rendered in WebKit with Geist.

All names and amounts are invented.

## What carries the design

1. **Lime means money you get back.** The large area at the top is lime for a refund and near-black (`nacht`) for a payment due.
2. **Everything else is black, white and grey.** Lime appears again only on the one primary button, the active band and the owl.
3. **The text is the interface.** Paragraphs are grey. In the active paragraph the tappable phrases turn black.
4. **Calm.** The owl is 36 px and gives one factual sentence. No mascot animation, confetti, streaks or points; an earlier version was rejected as too playful.

## Colours

"App token" is the key in `packages/tokens`. Use the token wherever one is named, also where its value differs slightly
from the prototype. In dark mode this is deliberate: the app mutes lime because full lime dazzles on black.

| Use | Prototype light | Prototype dark | App token |
| --- | --- | --- | --- |
| Page background | `#ffffff` | `#121217` | `grund` (`#ffffff` / `#1b1b22`) |
| Text, selected phrase background | `#000000` | `#ffffff` | `tinte` (`#000000` / `#ffffff`) |
| Text on a selected phrase | `#ffffff` | `#000000` | `grund` |
| Secondary text | `#4a4a53` | `#bdbdc8` | `tinte2` (`#3d3d45` / `#c4c4ce`) |
| Inactive paragraphs | `#76767f` | `#8f8f9b` | `linieFeld` (`#6e6e78` / `#8e8e9a`), or a new text token with these values |
| Refund area, owl in dark mode | `#c9f229` | `#c9f229` | `funke` (`#c9f229` / `#bfe336`) |
| Primary button | `#c9f229` | `#c9f229` | `funkeAktion` (`#c9f229` / `#b1d248`) |
| Text on lime | `#000000` | `#000000` | always dark, in both modes |
| Payment-due area | `#0f0f14` | `#0f0f14` | `nacht` (`#0f0f14` / `#191920`) |
| Text on the payment-due area | `#ffffff` | `#ffffff` | `nachtText` (`#ededf3`) |
| Input panel, empty phrase | `#f1f1f4` | `#1d1d25` | **new token**: `#f1f1f4` / `#26262f` |
| Secondary button, slider track, dividers | `#e2e2e8` | `#30303b` | **new token**: `#e2e2e8` / `#3a3a45` |
| Underline of a phrase | `#b9b9c2` | `#565663` | `linie` (`#8c8c96` / `#5a5a66`) |
| Band in the money flow | `#26262d` | `#a7a7b3` | `tinte2` |
| Active band | `#b4dc14` | `#c9f229` | `funke` |
| What lowers the refund (text, dashed outline) | `#a3241c` | `#ff9b92` | `fehler` (`#c22a21` / `#e96a61`) |
| Fill of a lowering band | `#a3241c` at 8 % | `#ff9b92` at 9 % | `fehlerWeich` |
| Chip on lime / on `nacht` | black at 10 % / white at 15 % | the same | none |

The dark values of the two new tokens are lighter than in the prototype because the app's dark background is lighter;
the prototype's panel would disappear on `#1b1b22`.

Contrast measured on the prototype values: black on lime 16.2:1, inactive paragraphs 4.5:1 in light and 5.8:1 in dark,
secondary text 8.8:1 and 10.0:1. Lime on white is only 1.3:1, so never set text or a lone icon in lime on white.

Add tokens in `finanzo-funke-design-system/project/tokens/` and `_ds_manifest.json`, then regenerate `packages/tokens`.
Do not write hex values into screens.

## Typography

**Geist**, weights 400, 500 and 600. The app already ships it (`apps/mobile-web/src/lib/fonts.ts`). The prototype loads it
from Google Fonts for convenience; the app must keep serving its own files. Figures use tabular numerals.

Sizes in px at the measured widths 390, 820 and 1440:

| Element | Phone | Tablet | Desktop | Line height | Weight | Tracking |
| --- | --- | --- | --- | --- | --- | --- |
| Refund figure | 62 | 98 | 115 | 1.0 | 500 | -0.04em |
| Line above and below the figure | 17 | 22 | 22 | 1.2 | 500 | -0.025em |
| Return text | 29 | 39 | 43 | 1.24 phone, 1.2 above | 500 | -0.035em phone, -0.042em above |
| Figure being edited | 28 | 36 | 36 | 1.45 | 500 | -0.04em |
| Panel title | 17 | 20 | 20 | 1.25 | 600 | -0.015em |
| Buttons | 16 | 16 | 16 | 1.45 | 600 primary, 500 secondary | 0 |
| Owl sentence | 15 | 15 | 15 | 1.38 | 400 | 0 |
| Footer line | 13 | 13 | 13 | 1.45 | 400 | 0 |

The fluid rules behind them: figure `clamp(54px, 16vw, 68px)`, from 768 px `clamp(88px, 12vw, 116px)`, from 1280 px
`clamp(84px, 8vw, 124px)`. Text 29 px, from 768 px `clamp(34px, 4.7vw, 44px)`, from 1280 px `clamp(34px, 3vw, 46px)`.

The existing `hero` role stops at 52 px. Add roles for the refund figure and the return text in
`packages/ui/src/theme/roles.ts` instead of setting sizes in the screen.

## Layout

The breakpoints are the app's own: `s` below 768, `m` from 768, `l` from 1280.

| | Phone | Tablet | Desktop |
| --- | --- | --- | --- |
| Structure | one column | one column, panel in two columns | areas 210 px, text, panel 420 px |
| Lime area | full width with the header | full width with the header | above the text only, header neutral |
| Side padding | 20 | 40 | 48 in the text, 28 in the panel |
| Input panel | bottom, top corners 22 | bottom, top corners 22 | right side, square |
| Money flow | behind the button "Woher?" | behind the button "Woher?" | always visible at the bottom right |

Primary and secondary buttons are 52 px high with radius 14. The slider thumb is 30 px on a 6 px track inside a 44 px touch
area. The gap between paragraphs is 0.62em. Phrases have a 2 px underline with an offset of 0.16em and never break inside.

## Behaviour

- **Phrase states:** filled (underlined), empty (grey chip, "wie viel?" or "wie weit?"), selected (black, inverted in dark mode).
- **Changing a value** updates the refund, the text and the money flow at once.
- **Finishing:** after the last gap the whole text turns black and the question is "Stimmt alles so?".
- **Money flow:** a band's width is its share. Areas are added one after the other in reading order, so the bands always
  add up to the refund. The owl names the same amount as the band. Dashed means it lowers the refund.
- **Accessibility:** phrases are buttons in reading order with a visible focus. The figure is announced when an input is
  finished, not on every slider step. `prefers-reduced-motion` is respected.

## Building it in the app

1. **Cockpit only.** Refund area plus the text built from saved answers. Tapping a phrase opens the existing screen for
   it. No new input panel yet, so the tab bar on the phone stays where it is.
2. **Simple values in the text.** Kilometres, days, childcare, donations through the input panel. Complex cases keep their
   existing screens.
3. **Remaining screens** move to the same calm use of colour.

Step 1 belongs in `apps/mobile-web/src/screens/cockpit/` (`CockpitLoaded`, `CockpitRefund`, `GuestEstimate`,
`CockpitEmpty`). Texts go through i18n.

Must survive the redesign: the estimate range beside "ca.", the sources of figures, open details, loading and error
states, guest and gated states, deadlines and notices, the marker for a filed return, the year picker and the navigation.

## Not in the prototype

- **Navigation.** It shows neither the tab bar nor the side navigation. On desktop the app's side navigation stays. Whether
  the list of areas fits beside it is open; the text and the money flow already lead to every area.
- **The running year.** People open the app all year to add receipts and check where they stand. The design needs a
  "today" state: what is new, the projected refund labelled as a projection, and "Beleg hinzufügen" as the primary action.
- Receipts, the advisor chat, cross-border commuters, self-employed people, pensioners and the printout.
- No test with real users has taken place.
