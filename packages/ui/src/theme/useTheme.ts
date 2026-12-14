import { useContext } from 'react'
import { ThemeContext, type UiTheme } from './ThemeProvider'

export function useTheme(): UiTheme {
  return useContext(ThemeContext)
}

/** Readable ink colour on top of `t.color.funke` in both light and dark themes. */
export function inkOnFunke(t: UiTheme): string {
  return t.mode === 'dark' ? t.color.nacht : t.color.tinte
}

/**
 * The boundary of a control that only its edge identifies (a field, an option, a toggle), in both themes.
 * A hairline (`t.color.linie`) separates surfaces and stays under 2:1; a control's edge has to clear
 * 3:1 against the surface it sits on (WCAG 1.4.11), so it has a colour
 * of its own: 3:1 and no more, because a line as strong as text turns a page into a wireframe.
 */
export function controlLine(t: UiTheme): string {
  return t.color.linieFeld
}

/** The veil behind a dialog: always darker than the page, so the dialog reads as lying above it. */
export function scrim(t: UiTheme): { readonly backgroundColor: string; readonly opacity: number } {
  return { backgroundColor: t.color.schleier, opacity: t.mode === 'dark' ? 0.65 : 0.45 }
}

/** Quiet surface shared by the current task and selected interview answers. */
export function taskSurface(t: UiTheme): string {
  return t.mode === 'dark' ? t.color.nachtKarte : t.color.kiWeich
}

/** The primary action card keeps its dark background in either theme. */
export function actionCardColors(t: UiTheme) {
  return t.mode === 'dark'
    ? { surface: t.color.nachtKarte, ink: t.color.tinte, caption: t.color.tinte2 }
    : { surface: t.color.tinte, ink: t.color.grund, caption: t.color.grund }
}
