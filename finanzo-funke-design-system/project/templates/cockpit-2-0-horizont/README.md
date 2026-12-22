# Cockpit 2.0 "Horizont": design handoff

The refund stands alone on a night-black stage. Below it a lime horizon rises with every entry that brings money back.
The stakeholder first chose the direction "Satz" (the tax return as a text) and changed to "Horizont" on 2026-12-22.
"Satz" is dropped; it remains in this branch's history.

- `prototype.html`: open it in a browser, no build needed. It is throwaway code; take the look and the behaviour, not the code.
- `prototype-core.ts`: the readable source of the calculation bundled into the prototype. It calls `packages/core`.
- `screenshots/`: phone, tablet in both orientations and desktop, rendered in WebKit with Geist.

All names and amounts are invented.

## What carries the design

1. **One figure, one horizon.** The stage holds the label, the amount and its range, nothing else competes with it.
2. **Lime means money you get back.** For a payment due the horizon goes dark and only a thin grey line remains.
3. **Everything below the stage is calm.** Black, white and grey, one lime button, the owl at 36 px with one factual sentence.
4. **No mascot animation, confetti, streaks or points.** An earlier version was rejected as too playful.

## Colours

"App token" is the key in `packages/tokens`. Use the token wherever one is named, also where its value differs slightly
from the prototype. In dark mode this is deliberate: the app mutes lime because full lime dazzles on black.

| Use | Prototype light | Prototype dark | App token |
| --- | --- | --- | --- |
| Stage | `#0f0f14` | `#0f0f14` | `nacht` (`#0f0f14` / `#191920`) |
| Amount on the stage | `#ffffff` | `#ffffff` | `nachtText` (`#ededf3`) |
| Label and range on the stage | `#c4c4ce` | `#c4c4ce` | **new token**: `#c4c4ce` in both modes |
| Horizon | `#c9f229` | `#c9f229` | `funke` (`#c9f229` / `#bfe336`) |
| Glow above the horizon | `#c9f229` at 28 %, blur 70 px | the same | `funke` at 28 % |
| Horizon for a payment due | `#1c1c24` | `#1c1c24` | `nachtKarte` (`#191920` / `#26262f`) |
| Its edge line, 1.5 px | `#8e8e9a` | `#8e8e9a` | `linieFeld` (`#6e6e78` / `#8e8e9a`); `nachtLinie` is too dark here |
| Text on lime | `#000000` | `#000000` | always dark, in both modes |
| Column rule on lime / on the dark horizon | black at 18 % / white at 25 % | the same | none |
| Page background | `#ffffff` | `#1b1b22` | `grund` (`#ffffff` / `#1b1b22`) |
| Text, selected chip background | `#000000` | `#ffffff` | `tinte` (`#000000` / `#ffffff`) |
| Text on a selected chip | `#ffffff` | `#000000` | `grund` |
| Secondary text | `#4a4a53` | `#c4c4ce` | `tinte2` (`#3d3d45` / `#c4c4ce`) |
| Chip, active row | `#f1f1f4` | `#26262f` | **new token**: `#f1f1f4` / `#26262f` |
| Secondary button, "offen" marker, slider track, dividers | `#e2e2e8` | `#3a3a45` | **new token**: `#e2e2e8` / `#3a3a45` |
| Primary button | `#c9f229` | `#c9f229` | `funkeAktion` (`#c9f229` / `#b1d248`) |
| Amount that lowers the refund, in the list | `#a3241c` | `#ff9b92` | `fehler` (`#c22a21` / `#e96a61`) |

Contrast of the prototype values: black on lime 16.2:1, label on the stage 11.0:1, secondary text 8.8:1 in light and
9.9:1 in dark, lowering amount 7.4:1 and 8.4:1. White or grey on lime is only 1.3:1, so **the horizon must never reach
the text on the stage**, and lime text or a lone lime icon never stands on white.

Add tokens in `finanzo-funke-design-system/project/tokens/` and `_ds_manifest.json`, then regenerate `packages/tokens`.
Do not write hex values into screens.

## Typography

**Geist**, weights 400, 500 and 600. The app already ships it (`apps/mobile-web/src/lib/fonts.ts`). The prototype loads it
from Google Fonts for convenience; the app must keep serving its own files. Figures use tabular numerals.

Sizes in px at the widths 390, 820 and 1440:

| Element | Phone | Tablet | Desktop | Line height | Weight | Tracking |
| --- | --- | --- | --- | --- | --- | --- |
| Amount on the stage | 78 | 156 | 220 | 1.0 | 500 | -0.035em |
| Label and range | 16 | 20 | 22 | 1.35 | 400 | 0 |
| Column label / amount | none | 15 / 22 | 15 / 26 | 1.3 | 400 / 600 | 0 / -0.035em |
| Row title | 16 | 16 | 16 | 1.3 | 600 | -0.01em |
| Row details | 14 | 14 | 14 | 1.3 | 400 | 0 |
| Row amount | 18 | in the column | in the column | 1.3 | 500 | -0.025em |
| Panel title | 20 | 26 | 22 | 1.2 | 600 | -0.025em |
| Value being edited | 32 | 44 | 36 | 1.3 | 500 | -0.04em |
| Buttons | 16 | 16 | 16 | 1.45 | 600 primary, 500 secondary | 0 |
| Owl sentence | 15 | 15 | 15 | 1.38 | 400 | 0 |

The fluid rules for the amount: `clamp(68px, 20vw, 88px)`, from 768 px `clamp(120px, 19vw, 168px)`, in the side-by-side
layout `clamp(110px, 22cqw, 250px)` relative to the stage. Five digits fit at 1440 px; six digits need a smaller step.
The existing `hero` role stops at 52 px, so add a role in `packages/ui/src/theme/roles.ts`.

## Layout

The breakpoints are the app's own: `s` below 768, `m` from 768, `l` from 1280. **New:** a landscape window from 900 px
also uses the side-by-side layout, because a stage above the list is too low there and the horizon would cover the text.

| | Phone | Tablet upright | Desktop, tablet landscape |
| --- | --- | --- | --- |
| Stage | top, 38 % of the height, 250 to 350 | top, 52 %, at least 480 | left, full height |
| Areas and their amounts | rows in the list | columns on the horizon | columns on the horizon, 3 by 2 when the stage is below 860 |
| List of entries | below the stage, one column | below the stage, two columns | right, 380 to 440 wide, always visible |
| Editing a value | replaces the list | replaces the list, two columns | below the list |
| Side padding | 20 | 40 | 48 on the stage, 32 on the right |

Buttons are 52 px high with radius 14, chips 44 px with radius 12. The slider thumb is 30 px on a 6 px track inside a
44 px touch area.

## The horizon

- A circle 3.4 times as wide as the stage, centred, its top edge `h` above the bottom of the stage.
- `h = low + (high - low) * (1 - exp(-refund / 1500))`. `high` ends 12 px below the range text (36 px with columns).
  `low` is 20 px on the phone; with columns it is high enough that every column stands on lime.
- **It is mood, not a chart.** It has no axis and never fills completely. The exact amount is always the text.
- It moves in 0.5 s with `cubic-bezier(.2, .9, .3, 1)`, in 0.08 s while a slider is dragged, and not at all with
  `prefers-reduced-motion`.
- In React Native use a plain view with a large radius and `transform`. Animate only `transform`.

## Behaviour

- **Opening the app** shows where things stand: amount, areas and what is still open. The button continues at the first gap.
- **An area** shows its values and either its amount or "2 offen". Tapping it opens the first open value.
- **Chips** above the input switch between the values of an area. Values from a document are shown with their source and
  cannot be edited.
- **Changing a value** updates the amount, range, horizon and columns at once.
- **Area amounts** are added one after the other in list order, so together with "Lohnzettel" they always add up to the
  refund. The owl uses the same order.
- **Finishing:** without gaps the question is "Stimmt alles so?".
- **Accessibility:** rows and chips are buttons in reading order with a visible focus. The amount is announced when an
  input is finished, not on every slider step.

## Adding a receipt

People open the app all year for this, so "+ Beleg" always stands beside the primary button of the overview. The person
never has to decide where a receipt belongs.

1. **Source.** "Foto aufnehmen" is primary, "Datei wählen" secondary. The choice of sample receipts exists only in the prototype.
2. **Reading.** The receipt is already saved, so leaving is safe. The prototype always takes 1.4 s; the app shows its real steps.
3. **Checking.** An excerpt of the receipt with the figure that was read marked in lime, the figure in an editable field,
   and on the stage "Mit diesem Beleg ca. ...". Nothing changes until "Übernehmen".
4. **Taken over.** The amount and the horizon rise, the owl names the difference, the area row shows "1 Beleg".

| State | App value | What the person sees |
| --- | --- | --- |
| Suggestion | `vorschlaege` | the check in step 3 |
| A value is already entered | `choice` `add` or `replace` | "Zu 900 € dazu" or "900 € ersetzen", preselected by the suggestion |
| Put off | `vorschlaege` | row "Ein Beleg wartet" at the top of the list |
| Unreadable | `nicht_lesbar` | blurred excerpt, "Neu fotografieren"; saved but not counted |
| Nothing usable | `nichts_verwertbar` | a plain sentence why, nothing taken over |
| Same file again | duplicate | "Schon vorhanden", not counted twice |

- The difference comes from the calculation (`effect`), never from an estimate in the screen. If the refund does not move, say so.
- The excerpt stays white in dark mode because it shows paper. Its marked line is lime with black text.
- "Mit diesem Beleg" is `funke` on `nacht` (14.8:1 in the prototype). It is the only lime text, and only on the stage.
- Not drawn, but required by the app: whose receipt it is, a receipt of another tax year, several figures on one receipt,
  upload errors, opening the original, and the existing "Belege" tab.

## Building it in the app

1. **Stage and list in the cockpit**, from saved answers. Tapping a row opens the existing screen for it.
2. **Simple values in place**: kilometres, days, childcare, donations. Complex cases keep their existing screens.
3. **Adding a receipt** from the overview, on the existing reading and assignment (`lib/receipts`, `screens/receipts`).
4. **Remaining screens** move to the same calm use of colour.

Step 1 belongs in `apps/mobile-web/src/screens/cockpit/` (`CockpitLoaded`, `CockpitRefund`, `GuestEstimate`,
`CockpitEmpty`). Pull request 758 changes the same screens; build on it. Texts go through i18n.

Must survive the redesign: the estimate range beside "ca.", the sources of figures, open details, loading and error
states, guest and gated states, deadlines and notices, the marker for a filed return, the year picker and the navigation.

## Not in the prototype

- **Navigation.** Neither the tab bar nor the side navigation is shown. On desktop the app's side navigation stays, which
  makes the stage narrower; the amount follows the width of the stage.
- A refund labelled as a projection for a running year.
- A phone in landscape, six-digit amounts, the advisor chat, cross-border commuters, self-employed people, pensioners and
  the printout.
- No test with real users has taken place.
