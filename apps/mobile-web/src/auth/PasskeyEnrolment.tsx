import { useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Feld, Input, useTheme } from '@steuereule/ui'
import { APP_NS } from '../i18n/resources'
import { StrokeIcon } from '../icons/StrokeIcon'
import { copyToClipboard } from '../lib/copyToClipboard'
import { triggerBrowserDownload } from '../lib/browserDownload'
import { authErrorKey } from './authErrors'
import { useAuthClient } from './AuthClientProvider'

export function canEnrolPasskey() {
  return Platform.OS === 'web' && typeof PublicKeyCredential !== 'undefined' && globalThis.isSecureContext === true
}

type Permit = { nonce: string; recoveryKey: string }
export type EnrolStep = 'email' | 'code' | 'key' | 'existing'
interface Props {
  onStep?: (step: EnrolStep) => void
  email: string
  setEmail: (value: string) => void
  recovery?: boolean
  onBack: () => void
  onDone: () => void
  onLogin?: (() => void) | undefined
}

export function PasskeyEnrolment({ onStep, email, setEmail, recovery = false, onBack, onDone, onLogin }: Props) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const client = useAuthClient()
  const [requestId, setRequestId] = useState('')
  const [code, setCode] = useState('')
  const [key, setKey] = useState('')
  const [permit, setPermit] = useState<Permit | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saveNotice, setSaveNotice] = useState('')
  const [existing, setExisting] = useState(false)
  const text = { ...t.type.body, color: t.color.tinte }

  function restart() {
    setSaveNotice('')
    onStep?.('email')
    setPermit(null)
    setRequestId('')
    setExisting(false)
    setError('')
    setCode('')
    setKey('')
  }

  async function advance() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (permit) {
        const passkeys = client as unknown as {
          passkey: { addPasskey(input: { context: string; createSession: true }): Promise<{ data?: unknown; error?: unknown }> }
        }
        const result = await passkeys.passkey.addPasskey({ context: permit.nonce, createSession: true })
        if (result.error || !result.data) setError(tr('enrol.cancelled'))
        else onDone()
      } else if (requestId) {
        const response = await client.$fetch<Permit>('/enrol/confirm', {
          method: 'POST',
          body: { email, recovery, requestId, code, ...(recovery ? { recoveryKey: key } : {}) },
        })
        if (response.data) {
          onStep?.('key')
          setPermit(response.data)
          setKey('')
          setCode('')
        } else if (authErrorKey(response.error) === 'errEmailTaken') {
          onStep?.('existing')
          setExisting(true)
        } else setError(tr(authErrorKey(response.error) === 'errTooManyAttempts' ? 'enrol.wait' : 'enrol.incorrect'))
      } else {
        const response = await client.$fetch<{ requestId: string }>('/enrol/request', { method: 'POST', body: { email, recovery } })
        if (response.data) {
          onStep?.('code')
          setRequestId(response.data.requestId)
        } else setError(tr(authErrorKey(response.error) === 'errTooManyAttempts' ? 'enrol.wait' : 'enrol.requestError'))
      }
    } catch {
      setError(tr(permit ? 'enrol.cancelled' : 'auth.errGeneric'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={{ gap: t.space.s3 }}>
      {permit ? (
        <>
          {recovery ? <Text style={text}>{tr('enrol.save')}</Text> : null}
          <Text selectable style={{ ...text, backgroundColor: t.color.flaeche, padding: t.space.s3 }} testID="passkey-offline-key">
            {permit.recoveryKey}
          </Text>
          <View style={{ flexDirection: 'row', gap: t.space.s2, flexWrap: 'wrap' }}>
            <View style={{ flexGrow: 1 }}>
              <Button variant="ghost" icon={<StrokeIcon name="copy" size={18} color={t.color.tinte} />} testID="passkey-copy" onPress={async () => {
                const copied = await copyToClipboard(permit.recoveryKey)
                setSaveNotice(tr(copied ? 'enrol.copiedKey' : 'enrol.savingFailed'))
              }}>{tr('enrol.copyKey')}</Button>
            </View>
            <View style={{ flexGrow: 1 }}>
              <Button variant="ghost" icon={<StrokeIcon name="download" size={18} color={t.color.tinte} />} testID="passkey-download" onPress={() => {
                try {
                  setSaveNotice('')
                  triggerBrowserDownload(new Blob([permit.recoveryKey], { type: 'text/plain' }), `SteuerEule-Recovery-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`)
                } catch {
                  setSaveNotice(tr('enrol.savingFailed'))
                }
              }}>{tr('enrol.downloadKey')}</Button>
            </View>
          </View>
          {saveNotice ? <Text accessibilityLiveRegion="polite" style={text}>{saveNotice}</Text> : null}
          <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr('enrol.keep')}</Text>
        </>
      ) : existing ? (
        <>
          <Text accessibilityRole="alert" style={text}>
            {tr('enrol.exists')}
          </Text>
          {onLogin ? <Button onPress={onLogin}>{tr('registrierung.backToLogin')}</Button> : null}
        </>
      ) : requestId ? (
        <>
          <Text style={text}>{tr('enrol.sent', { email })}</Text>
          <Feld label={tr('enrol.code')}>
            <Input
              value={code}
              type="numeric"
              autoComplete="one-time-code"
              onChange={(v) => setCode(v.replace(/\s/g, ''))}
              placeholder="00000000"
            />
          </Feld>
          {recovery ? (
            <Feld label={tr('enrol.offline')}>
              <Input value={key} type="password" autoComplete="off" onChange={setKey} placeholder="xxxx-xxxx-…" />
            </Feld>
          ) : null}
        </>
      ) : (
        <>
          <Text style={text}>{tr(recovery ? 'enrol.recoverIntro' : 'enrol.intro')}</Text>
          <Feld label={tr('registrierung.emailLabel')}>
            <Input
              type="email"
              value={email}
              onChange={setEmail}
              placeholder={tr('registrierung.emailPlaceholder')}
              autoComplete="email"
              testID={recovery ? 'passkey-recovery-email' : 'registrierung-email'}
            />
          </Feld>
        </>
      )}
      {error ? (
        <Text style={text} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {!existing ? (
        <Button
          onPress={() => void advance()}
          disabled={busy || (!permit && (requestId ? !/^\d{8}$/.test(code) || (recovery && !key.trim()) : !email.includes('@')))}
        >
          {tr(permit ? 'enrol.create' : requestId ? 'enrol.check' : 'enrol.send')}
        </Button>
      ) : null}
      {requestId && (!permit || error) ? (
        <Button variant="ghost" onPress={restart} disabled={busy}>
          {tr(permit ? 'enrol.restartKey' : 'enrol.restart')}
        </Button>
      ) : null}
      {!requestId || recovery ? <Button variant="ghost" onPress={onBack} disabled={busy}>
        {tr(recovery ? 'registrierung.backToLogin' : 'enrol.password')}
      </Button> : null}
    </View>
  )
}
