import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, Feld, Input, useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { useTwoFactor, type TotpSetup } from '../../auth/useTwoFactor'
import { QrMark } from '../../marks/QrMark'
import { makeSecurityStyles } from './styles'

export interface TotpEnrollmentProps {
  /** The first code was confirmed: the authenticator is on. */
  readonly onEnabled: () => void
}

type Stage =
  | { readonly kind: 'password'; readonly error: string; readonly busy: boolean }
  | { readonly kind: 'setup'; readonly setup: TotpSetup; readonly error: string; readonly busy: boolean }

/**
 * Sets the authenticator (TOTP) up: the password, then the QR code with the backup codes and the first code from
 * the app. Used by the security screen and by the setup an account without a second factor is sent to
 * (`SecondFactorGate`), so both ask the same thing in the same words.
 */
export function TotpEnrollment({ onEnabled }: TotpEnrollmentProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const twoFactor = useTwoFactor()
  const styles = makeSecurityStyles(t)
  const [stage, setStage] = useState<Stage>({ kind: 'password', error: '', busy: false })
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')

  async function submitPassword() {
    if (!password) return
    setStage((s) => (s.kind === 'password' ? { ...s, busy: true } : s))
    const result = await twoFactor.enable(password)
    if (typeof result === 'string') {
      setStage({ kind: 'password', error: result, busy: false })
      return
    }
    setPassword('')
    setStage({ kind: 'setup', setup: result, error: '', busy: false })
  }

  async function submitCode() {
    if (!code) return
    setStage((s) => (s.kind === 'setup' ? { ...s, busy: true } : s))
    const error = await twoFactor.verifyTotp(code)
    if (error) {
      setStage((s) => (s.kind === 'setup' ? { ...s, error, busy: false } : s))
      return
    }
    setCode('')
    onEnabled()
  }

  if (stage.kind === 'password') {
    return (
      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>{tr('sicherheit.enable.passwordTitle')}</Text>
        <Text style={styles.sectionBody}>{tr('sicherheit.enable.setupHinweis')}</Text>
        <Feld label={tr('sicherheit.password')} error={stage.error}>
          <Input type="password" value={password} onChange={setPassword} placeholder="••••••••" autoComplete="current-password" testID="zweifaktor-passwort" onSubmit={() => void submitPassword()} />
        </Feld>
        <Button onPress={() => void submitPassword()} disabled={stage.busy || !password} testID="zweifaktor-passwort-weiter">
          {stage.busy ? tr('sicherheit.busy') : tr('sicherheit.enable.confirm')}
        </Button>
      </Card>
    )
  }
  return (
    <Card style={styles.card}>
      <Text style={styles.sectionTitle}>{tr('sicherheit.enable.setupTitle')}</Text>
      <View style={styles.qrRow} testID="zweifaktor-qr-wrapper">
        <QrMark value={stage.setup.totpURI} size={168} accessibilityLabel={tr('sicherheit.enable.qrLabel')} />
      </View>
      <Text style={styles.secret} testID="zweifaktor-totp-uri">{stage.setup.totpURI}</Text>
      <Text style={styles.sectionBody}>{tr('sicherheit.enable.backupCodes')}</Text>
      <Text style={styles.codes} testID="zweifaktor-backup-codes">{stage.setup.backupCodes.join('  ')}</Text>
      <Feld label={tr('sicherheit.enable.codeLabel')} error={stage.error}>
        <Input type="numeric" value={code} onChange={setCode} placeholder="123456" autoComplete="one-time-code" testID="zweifaktor-code" onSubmit={() => void submitCode()} />
      </Feld>
      <Button onPress={() => void submitCode()} disabled={stage.busy || !code} testID="zweifaktor-code-bestaetigen">
        {stage.busy ? tr('sicherheit.busy') : tr('sicherheit.enable.verify')}
      </Button>
    </Card>
  )
}
