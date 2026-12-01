import { useEffect } from 'react'
import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import { APP_NS } from '../i18n/resources'

const FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="22" fill="#0d0f08"/><path d="M20 36 L30 10 L41 24 Z" fill="#c9f229"/><path d="M76 36 L66 10 L55 24 Z" fill="#c9f229"/><rect x="14" y="20" width="68" height="64" rx="30" fill="#c9f229"/><path d="M48 58 L55 65 L48 74 L41 65 Z" fill="#0d0f08"/><rect x="42" y="44" width="12" height="6" rx="3" fill="#0d0f08"/><circle cx="33" cy="47" r="14" fill="#0d0f08"/><circle cx="63" cy="47" r="14" fill="#0d0f08"/><circle cx="36" cy="45" r="5.5" fill="#c9f229"/><circle cx="66" cy="45" r="5.5" fill="#c9f229"/></svg>'

/**
 * What the web page around the app follows: the page background and colour scheme of the theme, the favicon, and
 * the document language with its hyphenation. Does nothing off the web.
 */
export function useDocumentChrome(): void {
  const t = useTheme()

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return
    document.body.style.backgroundColor = t.color.grund
    document.documentElement.style.colorScheme = t.mode
    const svgFavicon = `data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}`
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (!link) {
      link = document.createElement('link')
      link.rel = 'icon'
      document.head.appendChild(link)
    }
    link.type = 'image/svg+xml'
    link.href = svgFavicon
  }, [t.color.grund, t.mode])

  // "Funke ruhig": long German compounds in large titles ("Lohnsteuerbescheinigung") break at a
  // syllable with a hyphen instead of mid-word. Needs the document language for the browser's
  // hyphenation dictionary.
  const language = useTranslation(APP_NS).i18n.language
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return
    // Follows a language switch, so English text is hyphenated with the English dictionary.
    document.documentElement.lang = language
    document.body.style.setProperty('hyphens', 'auto')
    document.body.style.setProperty('-webkit-hyphens', 'auto')
    // Compound words (10+ letters, 4 on each side) such as "Familien-stand" and "Steuer-nummer"
    // hyphenate cleanly at syllable boundaries on 375 px mobile instead of breaking mid-letter.
    document.body.style.setProperty('hyphenate-limit-chars', '10 4 4')
  }, [language])
}
