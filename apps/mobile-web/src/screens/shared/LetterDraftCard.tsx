import { useState } from 'react'
import { Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme, type UiTheme, controlLine } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { copyToClipboard } from '../../lib/copyToClipboard'
import { triggerBrowserDownload } from '../../lib/browserDownload'

export interface LetterDraftCardProps {
  readonly title: string
  /** What the user still has to add, and that the decision is theirs. */
  readonly hint: string
  /** The letter the core wrote; German, with the blanks the user fills in. */
  readonly letter: string
  /** Without the ending, e.g. `einspruch-2025`. */
  readonly fileName: string
  readonly testID: string
}

/**
 * A letter to the tax office the app drafted (the objection, the prepayment application): folded away,
 * to copy or to take along as a text file. The app sends nothing; name, addresses and tax number stay blank.
 */
export function LetterDraftCard({ title, hint, letter, fileName, testID }: LetterDraftCardProps) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState<boolean | null>(null)
  return (
    <View style={s.box} testID={testID}>
      <Pressable accessibilityRole="button" aria-expanded={open} onPress={() => setOpen((v) => !v)} style={s.toggle} testID={`${testID}-umschalten`}>
        <Text style={s.toggleText}>{title}</Text>
        <Text style={s.toggleText}>{open ? '–' : '+'}</Text>
      </Pressable>
      {open ? (
        <>
          <Text style={s.note}>{hint}</Text>
          <Text style={s.letter} selectable testID={`${testID}-text`}>
            {letter}
          </Text>
          <View style={s.actions}>
            <Pressable accessibilityRole="button" onPress={() => void copyToClipboard(letter).then(setCopied)} style={s.action} testID={`${testID}-kopieren`}>
              <Text style={s.actionText}>{tr(copied === true ? 'shared.schreiben.kopiert' : 'shared.schreiben.kopieren')}</Text>
            </Pressable>
            {typeof document === 'undefined' ? null : (
              <Pressable
                accessibilityRole="button"
                onPress={() => triggerBrowserDownload(new Blob([letter], { type: 'text/plain;charset=utf-8' }), `${fileName}.txt`)}
                style={s.action}
                testID={`${testID}-datei`}
              >
                <Text style={s.actionText}>{tr('shared.schreiben.datei')}</Text>
              </Pressable>
            )}
          </View>
          {copied === false ? (
            <Text style={s.note} accessibilityRole="alert">
              {tr('shared.schreiben.kopierFehler')}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  return {
    box: { marginTop: t.space.s3, borderTopWidth: 1, borderTopColor: t.color.linie, paddingTop: t.space.s2, gap: t.space.s2 } as ViewStyle,
    toggle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 } as ViewStyle,
    toggleText: { ...t.type.label, color: t.color.tinte } as TextStyle,
    note: { ...t.type.small, color: t.color.tinte2 } as TextStyle,
    letter: { ...t.type.metaLarge, lineHeight: 20, color: t.color.tinte, backgroundColor: t.color.warnWeich, borderRadius: t.radius.s, padding: t.space.s3 } as TextStyle,
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 } as ViewStyle,
    action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: t.space.s3, borderRadius: t.radius.m, borderWidth: 1, borderColor: controlLine(t) } as ViewStyle,
    actionText: { ...t.type.label, color: t.color.tinte } as TextStyle,
  }
}
