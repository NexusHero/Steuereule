import { memo, useMemo, useState, type ReactNode } from 'react'
import { Linking, Pressable, Text, View, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native'
import { Renderer, useMarkdown, type MarkedStyles } from 'react-native-marked'
import { ADVISOR_LEGAL_SOURCES, type AdvisorLegalSource } from '@steuereule/core'
import { useTranslation } from 'react-i18next'
import { Button, useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../../i18n/resources'
import { classifyLink, linkLegalSources, sourceFromLink } from './markdownLinks'

/**
 * Renders the owl's answers as Markdown (#451 slice 1b) on top of react-native-marked. The model
 * output is untrusted, so the renderer is narrowed: citations become law chips, only
 * http/https/mailto links are links, and one outside the official sources opens only after the
 * user confirmed its destination (never by itself), and images are never fetched (the alt text is shown instead) — a
 * remote image would be a request to a third host.
 */
interface PendingLink {
  readonly url: string
  readonly host: string
}

class ChatMarkdownRenderer extends Renderer {
  constructor(
    private readonly onSelectSource: (source: AdvisorLegalSource) => void,
    private readonly chipStyle: ViewStyle,
    private readonly chipTextStyle: TextStyle,
    private readonly onRequestOpen: (link: PendingLink) => void,
  ) {
    super({ selectable: true })
  }

  private keyCounter = 0
  private nextKey(): string {
    this.keyCounter += 1
    return `md-${this.keyCounter}`
  }

  override link(children: string | ReactNode[], href: string, styles?: TextStyle): ReactNode {
    const sourceId = sourceFromLink(href)
    if (sourceId) {
      const source = ADVISOR_LEGAL_SOURCES[sourceId]
      return (
        <Pressable
          key={this.nextKey()}
          accessibilityRole="button"
          accessibilityLabel={`Rechtsquelle ${source.paragraph}`}
          onPress={() => this.onSelectSource(source)}
          style={this.chipStyle}
          testID={`law-chip-${sourceId}`}
        >
          <Text style={this.chipTextStyle}>{`§ ${source.paragraph.replace(/^§\s*/, '')}`}</Text>
        </Pressable>
      )
    }
    const link = classifyLink(href)
    if (link.kind === 'plain') {
      return (
        <Text key={this.nextKey()} style={styles}>
          {children}
        </Text>
      )
    }
    return (
      <Text
        key={this.nextKey()}
        accessibilityRole="link"
        style={styles}
        onPress={() => (link.kind === 'trusted' ? void Linking.openURL(link.url) : this.onRequestOpen(link))}
      >
        {children}
      </Text>
    )
  }

  override image(_uri: string, alt?: string, _style?: ImageStyle, title?: string): ReactNode {
    const label = alt || title
    return label ? <Text key={this.nextKey()}>{`[${label}]`}</Text> : null
  }

  override linkImage(href: string, _imageUrl: string, alt?: string): ReactNode {
    return this.link(alt ? `[${alt}]` : href, href)
  }
}

export interface MarkdownMessageProps {
  readonly content: string
  readonly onSelectSource: (source: AdvisorLegalSource) => void
  readonly testID?: string | undefined
}

// Leave unsupported expressions intact, including their delimiters.
function readableCalculations(text: string): string {
  return text.replace(/\$\$([^$]{1,600})\$\$|\$([^$\n]{1,240})\$/g, (original, block: string | undefined, inline: string) => {
    const body = block ?? inline
    if (!block && !/\\text\{|[<>×=]/.test(body)) return original
    const plain = body.replace(/\\text\{([^{}]*)\}/g, '$1')
      .replace(/\\mathbf\{([^{}]*)\}/g, '$1')
      .replace(/\\frac\{(\d+)\}\{(\d+)\}/g, '$1/$2')
      .replace(/\\[ ,]/g, ' ').replace(/\\(?:times|cdot)\b/g, '×')
      .replace(/\\%/g, '%')
    return /[\\{}^_]/.test(plain) ? original : plain.trim()
  })
}

function MarkdownMessageView({ content, onSelectSource, testID }: MarkdownMessageProps) {
  const t = useTheme()
  const styles = useMemo(() => makeStyles(t), [t])
  const { t: tr } = useTranslation(APP_NS)
  const [pending, setPending] = useState<PendingLink | null>(null)
  const renderer = useMemo(
    () => new ChatMarkdownRenderer(onSelectSource, styles.chip, styles.chipText, setPending),
    [onSelectSource, styles],
  )
  const value = useMemo(() => linkLegalSources(readableCalculations(content)), [content])
  const elements = useMarkdown(value, { renderer, styles: styles.markdown })
  return (
    <View style={styles.box} testID={testID}>
      {elements}
      {pending ? (
        <View style={styles.confirm} accessibilityRole="alert" testID="md-link-confirm">
          <Text style={styles.confirmText}>{tr('advisor.chat.link.confirm')}</Text>
          <Text style={styles.confirmHost} selectable testID="md-link-host">{pending.host}</Text>
          <Text style={styles.confirmText}>{tr('advisor.chat.link.confirmHint')}</Text>
          <View style={styles.confirmActions}>
            <Button
              variant="tinte"
              onPress={() => {
                void Linking.openURL(pending.url)
                setPending(null)
              }}
              testID="md-link-open"
            >
              {tr('advisor.chat.link.open')}
            </Button>
            <Button variant="ghost" onPress={() => setPending(null)} testID="md-link-cancel">
              {tr('advisor.chat.link.cancel')}
            </Button>
          </View>
        </View>
      ) : null}
    </View>
  )
}

/** Memoised so a streaming answer only re-renders when its text actually grows. */
export const MarkdownMessage = memo(MarkdownMessageView)

function makeStyles(t: UiTheme) {
  const text: TextStyle = { fontFamily: t.font.text, fontSize: t.size.m, lineHeight: 22, color: t.color.tinte }
  const markdown: MarkedStyles = {
    text,
    paragraph: { marginVertical: 2 },
    strong: { fontWeight: t.weight.fett },
    em: { fontStyle: 'italic' },
    link: { color: t.color.tinte, textDecorationLine: 'underline' },
    h1: { ...text, fontFamily: t.font.display, fontSize: t.size.xl, fontWeight: t.weight.schwer, marginVertical: 4 },
    h2: { ...text, fontFamily: t.font.display, fontSize: t.size.l, fontWeight: t.weight.schwer, marginVertical: 4 },
    h3: { ...text, fontWeight: t.weight.fett, marginVertical: 2 },
    h4: { ...text, fontWeight: t.weight.fett },
    codespan: { fontFamily: t.font.mono, fontSize: t.size.s, backgroundColor: t.color.grund, color: t.color.tinte },
    code: { backgroundColor: t.color.grund, padding: t.space.s2, borderRadius: t.radius.s },
    codeText: { fontFamily: t.font.mono, fontSize: t.size.s, color: t.color.tinte },
    li: text,
    list: { marginVertical: 2 },
    blockquote: { borderLeftWidth: 3, borderLeftColor: t.color.linie, paddingLeft: t.space.s2 },
    hr: { backgroundColor: t.color.linieWeich, height: 1, marginVertical: t.space.s2 },
    table: { borderWidth: 1, borderColor: t.color.linieWeich, marginVertical: t.space.s2 },
    tableRow: { borderBottomWidth: 1, borderColor: t.color.linieWeich },
    tableCell: { padding: t.space.s1 },
  }
  return {
    markdown,
    box: { gap: 2 } as ViewStyle,
    confirm: {
      gap: t.space.s2,
      marginTop: t.space.s2,
      padding: t.space.s3,
      borderWidth: 2,
      borderColor: t.color.linie,
      borderRadius: t.radius.s,
      backgroundColor: t.color.karte,
    } as ViewStyle,
    confirmText: { fontFamily: t.font.text, fontSize: t.size.s, color: t.color.tinte2 } as TextStyle,
    confirmHost: { fontFamily: t.font.mono, fontSize: t.size.m, fontWeight: t.weight.fett, color: t.color.tinte } as TextStyle,
    confirmActions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 } as ViewStyle,
    chip: {
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: t.radius.s,
      backgroundColor: t.color.linieWeich,
      alignSelf: 'flex-start',
    } as ViewStyle,
    chipText: { fontFamily: t.font.text, fontSize: t.size.xs, fontWeight: t.weight.fett, color: t.color.tinte } as TextStyle,
  }
}
