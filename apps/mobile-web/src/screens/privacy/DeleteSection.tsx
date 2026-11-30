import { View, Text, ActivityIndicator } from 'react-native'
import { Button, Card, Feld, Input, useTheme } from '@steuereule/ui'
import { RETENTION } from '@steuereule/core'
import { makePrivacyStyles } from './styles'
import { StepUpChoices } from '../../auth/StepUpOptions'

export type DeleteFlow =
  | { readonly kind: 'closed' }
  | { readonly kind: 'offer'; readonly exported: boolean }
  | { readonly kind: 'confirm'; readonly error?: 'generic' }
  /** `secondFactor`: the account has 2FA, a password alone is refused; it signs in again with the second factor. */
  | { readonly kind: 'password'; readonly error?: 'wrong' | 'rateLimited' | 'generic' | 'secondFactor' }
  | { readonly kind: 'deleting' }
  | { readonly kind: 'guestBlocked' }

interface DeleteSectionProps {
  readonly tr: (key: string, options?: Readonly<Record<string, string | number>>) => string
  readonly flow: DeleteFlow
  readonly password: string
  readonly onPasswordChange: (value: string) => void
  readonly onOpen: () => void
  readonly onExportFirst: () => void
  readonly onContinueWithoutExport: () => void
  readonly onCancel: () => void
  readonly onConfirmDelete: () => void
  readonly onSubmitPassword: () => void
  /** The passkey or provider confirmed it (no password): delete with the now fresh session (WEB-50). */
  readonly onSteppedUp?: () => void
}

export function DeleteSection({
  tr,
  flow,
  password,
  onPasswordChange,
  onOpen,
  onExportFirst,
  onContinueWithoutExport,
  onCancel,
  onConfirmDelete,
  onSubmitPassword,
  onSteppedUp,
}: DeleteSectionProps) {
  const t = useTheme()
  const styles = makePrivacyStyles(t)

  return (
    <Card>
      <Text style={styles.sectionTitle}>{tr('datenschutz.delete.title')}</Text>
      <Text style={styles.sectionBody}>{tr('datenschutz.delete.subtitle')}</Text>

      {flow.kind === 'closed' ? (
        <View style={styles.buttonSpacer}>
          <Button variant="ghost" onPress={onOpen} testID="konto-loeschen-oeffnen">
            <Text style={styles.dangerLabel}>{tr('datenschutz.delete.openButton')}</Text>
          </Button>
        </View>
      ) : null}

      {flow.kind === 'offer' ? (
        <View>
          <Text style={styles.offerHeading}>{tr('datenschutz.delete.offer.heading')}</Text>
          <Text style={styles.warningBody}>{tr('datenschutz.delete.offer.warning1', {
            backupDays: RETENTION.databasePitrDays,
            paymentYears: RETENTION.legalHoldPaymentYears,
            filingYears: RETENTION.legalHoldFilingVersionYears,
          })}</Text>
          <Text style={styles.warningBody}>{tr('datenschutz.delete.offer.warning2')}</Text>
          <View style={styles.buttonSpacer}>
            <Button variant="leise" onPress={onExportFirst} testID="konto-loeschen-erst-exportieren">
              {tr('datenschutz.delete.offer.exportFirstButton')}
            </Button>
          </View>
          {flow.exported ? <Text style={styles.successNote}>{tr('datenschutz.delete.offer.exportedNote')}</Text> : null}
          <View style={styles.buttonSpacer}>
            <Button variant="ghost" onPress={onContinueWithoutExport} testID="konto-loeschen-ohne-export">
              {tr('datenschutz.delete.offer.continueButton')}
            </Button>
          </View>
          <View style={styles.buttonSpacer}>
            <Button variant="ghost" onPress={onCancel} testID="konto-loeschen-abbrechen-angebot">
              {tr('datenschutz.delete.offer.cancelButton')}
            </Button>
          </View>
        </View>
      ) : null}

      {flow.kind === 'confirm' ? (
        <View>
          <Text style={styles.offerHeading}>{tr('datenschutz.delete.confirm.heading')}</Text>
          <Text style={styles.warningBody}>{tr('datenschutz.delete.confirm.warning')}</Text>
          {flow.error === 'generic' ? (
            <Text style={styles.errorNote} accessibilityRole="alert">
              {tr('datenschutz.delete.confirm.genericError')}
            </Text>
          ) : null}
          <View style={styles.buttonSpacer}>
            <Button variant="ghost" onPress={onConfirmDelete} testID="konto-loeschen-bestaetigen">
              <Text style={styles.dangerLabel}>{tr('datenschutz.delete.confirm.confirmButton')}</Text>
            </Button>
          </View>
          <View style={styles.buttonSpacer}>
            <Button variant="ghost" onPress={onCancel} testID="konto-loeschen-abbrechen-bestaetigung">
              {tr('datenschutz.delete.confirm.cancelButton')}
            </Button>
          </View>
        </View>
      ) : null}

      {flow.kind === 'password' ? (
        <View>
          <Text style={styles.offerHeading}>{tr('datenschutz.delete.password.heading')}</Text>
          <Text style={styles.warningBody}>{tr('datenschutz.delete.password.explain')}</Text>
          {/* WEB-50: an account without a password confirms with its passkey or provider; the session is then fresh. */}
          <StepUpChoices testID="konto-loeschen-ohne-passwort" onConfirmed={onSteppedUp ?? (() => undefined)} secondFactorPassword={flow.error === 'secondFactor' ? password : undefined}>
            <Feld label={tr('datenschutz.delete.password.label')}>
              <Input type="password" value={password} onChange={onPasswordChange} accessibilityLabel={tr('datenschutz.delete.password.label')} autoComplete="current-password" testID="konto-loeschen-passwort" />
            </Feld>
          </StepUpChoices>
          {flow.error === 'wrong' ? (
            <Text style={styles.errorNote} accessibilityRole="alert">
              {tr('datenschutz.delete.password.wrongPasswordError')}
            </Text>
          ) : null}
          {flow.error === 'rateLimited' ? (
            <Text style={styles.errorNote} accessibilityRole="alert">
              {tr('datenschutz.delete.password.rateLimitedError')}
            </Text>
          ) : null}
          {flow.error === 'generic' ? (
            <Text style={styles.errorNote} accessibilityRole="alert">
              {tr('datenschutz.delete.password.genericError')}
            </Text>
          ) : null}
          {flow.error === 'secondFactor' ? null : (
            <View style={styles.buttonSpacer}>
              <Button variant="ghost" onPress={onSubmitPassword} disabled={password.trim() === ''} testID="konto-loeschen-endgueltig">
                <Text style={styles.dangerLabel}>{tr('datenschutz.delete.password.submitButton')}</Text>
              </Button>
            </View>
          )}
          <View style={styles.buttonSpacer}>
            <Button variant="ghost" onPress={onCancel} testID="konto-loeschen-abbrechen-passwort">
              {tr('datenschutz.delete.password.cancelButton')}
            </Button>
          </View>
        </View>
      ) : null}

      {flow.kind === 'deleting' ? (
        <View style={styles.centerBlock}>
          <ActivityIndicator size="small" color={t.color.tinte} accessibilityLabel={tr('datenschutz.delete.deleting')} />
          <Text style={styles.help}>{tr('datenschutz.delete.deleting')}</Text>
        </View>
      ) : null}

      {flow.kind === 'guestBlocked' ? (
        <Text style={styles.errorNote} accessibilityRole="alert">
          {tr('datenschutz.delete.guestBlocked')}
        </Text>
      ) : null}
    </Card>
  )
}
