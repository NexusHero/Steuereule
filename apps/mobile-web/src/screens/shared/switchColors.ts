import type { UiTheme } from '@steuereule/ui'

/**
 * The colours of every on/off switch. Off, the track is tinte-2 (6:1 on karte): in linie-weich (~1.3:1) a switch
 * that was off could barely be seen, in light mode or dark (WCAG 1.4.11, design audit #682).
 */
export function switchColors(t: UiTheme) {
  return {
    trackColor: { false: t.color.tinte2, true: t.color.funke },
    thumbColor: t.color.karte,
  } as const
}
