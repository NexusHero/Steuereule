// One Vordruck of the structured preview: its rows, each with Zeile, person, provenance and value.
import { Fragment, useState } from 'react'
import { ReceiptFileModal } from '../../documents/ReceiptFileModal'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useTheme } from '@steuereule/ui'
import type { Screen } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { makeStyles } from './GlassFormPreviewStyles'
import type { GlassFormSection } from './glassFormTypes'

export function GlassFormPreviewSectionCard({
  section,
  partnerName,
  onInspectField,
}: {
  readonly section: GlassFormSection
  readonly partnerName: string
  readonly onInspectField?: ((screen: Screen, field?: string, person?: 'A' | 'B') => void) | undefined
}) {
  const t = useTheme()
  const styles = makeStyles(t)
  const [document, setDocument] = useState<{ id: string; label: string } | null>(null)
  const { t: tr } = useTranslation(APP_NS)

  return (
    <Card style={styles.sectionCard} testID={`glass-section-${section.formId}`}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{section.title}</Text>
        <Text style={styles.sectionCount}>{tr('ausdruck.glasErklaerung.zeilenAnzahl', { count: section.rows.length })}</Text>
      </View>
      <Text style={styles.sectionSubtitle}>{section.subtitle}</Text>

      <View style={styles.rowList}>
        {section.rows.map((row) => (
          <Fragment key={row.id}>
          <Pressable
            accessibilityRole={onInspectField ? 'button' : 'text'}
            disabled={!onInspectField}
            onPress={
              onInspectField
                ? () => onInspectField(row.screen, row.field, row.person === 'B' ? 'B' : 'A')
                : undefined
            }
            style={styles.rowItem}
            testID={`glass-row-${row.id}`}
          >
            <View style={styles.rowTop}>
              <View style={styles.linePill}>
                <Text style={styles.linePillText}>{row.line}</Text>
              </View>
              {row.person === 'B' ? (
                <View style={styles.personPill}>
                  <Text style={styles.personPillText}>{partnerName}</Text>
                </View>
              ) : row.person === 'gemeinsam' ? (
                <View style={styles.personPill}>
                  <Text style={styles.personPillText}>{tr('ausdruck.glasErklaerung.gemeinsam')}</Text>
                </View>
              ) : null}
              <Text style={styles.provenanceBadge}>{row.provenanceLabel}</Text>
            </View>
            <View style={styles.rowMain}>
              <Text style={styles.rowLabel}>{row.label}</Text>
              <Text style={styles.rowValue}>{row.value}</Text>
            </View>
            {onInspectField ? (
              <Text style={styles.jumpHint}>{tr('ausdruck.glasErklaerung.zurMaske')}</Text>
            ) : null}
          </Pressable>
          {row.receiptId ? (
            <Button variant="ghost" onPress={() => setDocument({ id: row.receiptId!, label: row.label })} testID={`glass-source-${row.id}`}>
              {tr('belege.quelleOeffnen')}
            </Button>
          ) : null}
          </Fragment>
        ))}
        {document ? <ReceiptFileModal receiptId={document.id} fileName={document.label} onClose={() => setDocument(null)} /> : null}
      </View>
    </Card>
  )
}
