import { copyToClipboard } from '../../lib/copyToClipboard'
import { triggerBrowserDownload } from '../../lib/browserDownload'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, Feld, Option, Input, useTheme } from '@steuereule/ui'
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
  const [saved, setSaved] = useState(false)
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
    if (!saved || stage.busy || !/^[0-9]{6}$/.test(code)) return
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
        <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr('sicherheit.enable.stepPassword')}</Text>
        <Text style={styles.sectionTitle}>{tr('sicherheit.enable.passwordTitle')}</Text>
        <Text style={styles.sectionBody}>{tr('sicherheit.enable.setupHinweis')}</Text>
        <Feld label={tr('sicherheit.password')} error={stage.error}>
          <Input type="password" value={password} onChange={setPassword} autoComplete="current-password" testID="zweifaktor-passwort" onSubmit={() => void submitPassword()} />
        </Feld>
        <Button onPress={() => void submitPassword()} disabled={stage.busy || !password} testID="zweifaktor-passwort-weiter">
          {stage.busy ? tr('sicherheit.busy') : tr('sicherheit.enable.confirm')}
        </Button>
      </Card>
    )
  }
  return (
    <Card style={styles.card}>
      <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr('sicherheit.enable.stepCode')}</Text>
      <Text style={styles.sectionTitle}>{tr('sicherheit.enable.setupTitle')}</Text>
      <View style={styles.qrRow} testID="zweifaktor-qr-wrapper">
        <QrMark value={stage.setup.totpURI} size={168} accessibilityLabel={tr('sicherheit.enable.qrLabel')} />
      </View>
      <RecoveryMaterial setup={stage.setup} saved={saved} onSaved={setSaved} />
      <Feld label={tr('sicherheit.enable.codeLabel')} error={stage.error}>
        <Input type="numeric" value={code} onChange={setCode} placeholder={tr('sicherheit.enable.sixDigits')} autoComplete="one-time-code" testID="zweifaktor-code" onSubmit={() => void submitCode()} />
      </Feld>
      <Button onPress={() => void submitCode()} disabled={!saved || stage.busy || !/^[0-9]{6}$/.test(code)} testID="zweifaktor-code-bestaetigen">
        {stage.busy ? tr('sicherheit.busy') : tr('sicherheit.enable.verify')}
      </Button>
    </Card>
  )
}

function manualKey(uri: string) {
  try {
    const key = new URL(uri).searchParams.get('secret')
    return key && /^[A-Z2-7]+=*$/i.test(key) ? key : null
  } catch {
    return null
  }
}

function RecoveryMaterial({ setup, saved, onSaved }: { setup: TotpSetup; saved: boolean; onSaved: (saved: boolean) => void }) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const styles = makeSecurityStyles(theme)
  const [manual, setManual] = useState(false)
  const [showCodes, setShowCodes] = useState(false)
  const [notice, setNotice] = useState('')
  const key = manualKey(setup.totpURI)
  const codes = setup.backupCodes.join('\n')
  async function copy(value: string) {
    const ok = await copyToClipboard(value)
    setNotice(t(ok ? 'sicherheit.enable.copied' : 'sicherheit.enable.copyFailed'))
  }
  async function download() {
    try {
      await triggerBrowserDownload(new Blob([codes], { type: 'text/plain' }), 'SteuerEule-backup.txt')
    } catch {
      setNotice(t('sicherheit.enable.saveFailed'))
    }
  }
  return (
    <View style={{ gap: theme.space.s2 }}>
      {key ? (
        <Button variant="ghost" testID="zweifaktor-manual" onPress={() => setManual(!manual)}>
          {t(manual ? 'sicherheit.enable.hideKey' : 'sicherheit.enable.showKey')}
        </Button>
      ) : null}
      {manual && key ? (
        <>
          <Text selectable style={styles.secret} testID="zweifaktor-totp-uri">{key.match(/.{1,4}/g)?.join(' ')}</Text>
          <Button variant="ghost" onPress={() => void copy(key)}>{t('sicherheit.enable.copyKey')}</Button>
        </>
      ) : null}
      <Text style={styles.sectionBody}>{t('sicherheit.enable.backupCodes')}</Text>
      <Button variant="ghost" testID="zweifaktor-reveal-codes" onPress={() => setShowCodes(!showCodes)}>
        {t(showCodes ? 'sicherheit.enable.hideCodes' : 'sicherheit.enable.showCodes')}
      </Button>
      {showCodes ? (
        <>
          <View testID="zweifaktor-backup-codes">
            {setup.backupCodes.map((code) => <Text key={code} selectable style={styles.codes}>{code}</Text>)}
          </View>
          <Button variant="ghost" onPress={() => void copy(codes)}>{t('sicherheit.enable.copyCodes')}</Button>
          <Button variant="ghost" onPress={() => void download()}>{t('sicherheit.enable.download')}</Button>
        </>
      ) : null}
      {notice ? <Text style={styles.sectionBody} accessibilityLiveRegion="polite">{notice}</Text> : null}
      {showCodes || saved ? (
        <Option selected={saved} onPress={() => onSaved(!saved)} testID="zweifaktor-saved">
          {t('sicherheit.enable.saved')}
        </Option>
      ) : null}
    </View>
  )
}
