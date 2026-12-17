import { Image, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useBreakpoint, useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { PdfPagePreview } from './PdfPagePreview'
import { useReceiptFile } from './useReceiptFile'

export interface ReceiptFileModalProps {
  readonly receiptId: string | null
  readonly fileName?: string | undefined
  readonly onClose: () => void
}

/**
 * The frame of a file that is not an image. A blob URL is a document of the app's own origin, without the
 * headers the API sends with the file (`attachment`, a sandbox for XML). So everything but a PDF is framed in a
 * sandbox that allows nothing: no script, no forms, no navigation of the app, an origin of its own. A PDF is
 * rendered by the browser's viewer, which does not open in a sandboxed frame.
 */
function frameSandbox(contentType: string): { sandbox?: string } {
  const type = contentType.split(';')[0]!.trim().toLowerCase()
  return type === 'application/pdf' ? {} : { sandbox: '' }
}

export function ReceiptFileModal({ receiptId, fileName, onClose }: ReceiptFileModalProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t, useBreakpoint() === 's')
  const state = useReceiptFile(receiptId)

  if (receiptId === null) {
    return null
  }

  const displayName = fileName ?? receiptId
  const isWeb = typeof document !== 'undefined'

  return (
    <Card style={styles.modalCard} testID="receipt-file-modal">
      <View style={styles.header}>
        <Text style={styles.title} numberOfLines={2}>
          {displayName}
        </Text>
        <Button variant="ghost" onPress={onClose} style={styles.closeButton} testID="receipt-file-close">
          {tr('belege.preview.close')}
        </Button>
      </View>

      {state.status === 'loading' && <Text style={styles.infoText}>{tr('belege.preview.loading')}</Text>}

      {state.status === 'error' && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{tr('belege.preview.error')}</Text>
        </View>
      )}

      {state.status === 'ready' && (
        <View style={styles.body}>
          {state.contentType.toLowerCase().startsWith('image/') ? (
            isWeb ? (
              <img
                src={state.uri}
                alt={displayName}
                style={{ width: '100%', maxHeight: 460, objectFit: 'contain', borderRadius: t.radius.s }}
              />
            ) : (
              <Image
                source={{ uri: state.uri }}
                accessibilityLabel={displayName}
                style={styles.nativeImage}
                resizeMode="contain"
              />
            )
          ) : isWeb ? (
            <View style={styles.pdfStack}>
              <iframe
                title={displayName}
                src={state.uri}
                {...frameSandbox(state.contentType)}
                style={{ width: '100%', height: 460, border: 'none', borderRadius: t.radius.s }}
              />
              <a
                href={state.uri}
                download={displayName}
                // adherence-allow: a DOM <a> takes CSS, not a React Native text role.
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 44,
                  borderRadius: t.radius.s, border: '1px solid ' + t.color.linie, color: t.color.tinte, fontFamily: t.font.text, fontWeight: 700, fontSize: t.size.s }}
              >
                {tr('belege.preview.download')}
              </a>
            </View>
          ) : state.bytes !== undefined && state.contentType.split(';')[0]!.trim().toLowerCase() === 'application/pdf' ? (
            <PdfPagePreview bytes={state.bytes} title={displayName} />
          ) : (
            <Text style={styles.infoText}>{displayName}</Text>
          )}
        </View>
      )}
    </Card>
  )
}

function makeStyles(t: UiTheme, narrow: boolean) {
  const modalCard: ViewStyle = {
    marginVertical: t.space.s4,
    borderWidth: t.space.kontur,
    borderColor: t.color.linie,
    gap: t.space.s3,
  }
  const header: ViewStyle = {
    flexDirection: narrow ? 'column' : 'row',
    justifyContent: 'space-between',
    alignItems: narrow ? 'stretch' : 'center',
    gap: t.space.s3,
  }
  const title: TextStyle = {
    ...t.type.cardTitle,
    ...(narrow ? {} : { flex: 1 }),
    color: t.color.tinte,
  }
  const closeButton: ViewStyle = {
    width: 'auto',
    minHeight: 44,
    paddingHorizontal: t.space.s4,
  }
  const body: ViewStyle = {
    gap: t.space.s2,
  }
  const pdfStack: ViewStyle = {
    gap: t.space.s3,
  }
  const infoText: TextStyle = {
    ...t.type.small,
    color: t.color.tinte2,
  }
  const errorBox: ViewStyle = {
    padding: t.space.s3,
    borderRadius: t.radius.s,
    borderWidth: t.space.kontur,
    borderColor: t.color.warn,
    backgroundColor: t.color.warnWeich,
  }
  const errorText: TextStyle = {
    ...t.type.small,
    color: t.color.tinte,
  }
  const nativeImage = {
    width: '100%' as const,
    height: 360,
  }
  return { modalCard, header, title, closeButton, body, pdfStack, infoText, errorBox, errorText, nativeImage }
}
