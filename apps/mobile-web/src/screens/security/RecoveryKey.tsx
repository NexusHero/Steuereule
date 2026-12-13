import { PasswordlessStepUpOptions } from '../../auth/StepUpOptions'
import { useEffect, useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Feld, Input, useTheme } from '@steuereule/ui'
import { useAuthClient } from '../../auth/AuthClientProvider'
import { APP_NS } from '../../i18n/resources'
import { triggerBrowserDownload } from '../../lib/browserDownload'

type Status = { expiresAt: string | null }

export function RecoveryKey({ userId }: { userId: string }) {
  const client = useAuthClient()
  const t = useTheme()
  const { t: tr, i18n } = useTranslation(APP_NS)
  const [status, setStatus] = useState<Status>()
  const [retry, setRetry] = useState(0)
  const [previous, setPrevious] = useState('')
  const [pending, setPending] = useState('')
  const [busy, setBusy] = useState(false)
  const [needsDevice, setNeedsDevice] = useState(false)
  const [notice, setNotice] = useState('')
  const text = { color: t.color.tinte }

  useEffect(() => {
    let alive = true
    void client.$fetch<Status>('/enrol/key/status', { method: 'POST', body: { userId } }).then(({ data }) => {
      if (!alive) return
      if (data) { setStatus(data); setNotice('') }
      else setNotice(tr('sicherheit.key.failed'))
    }).catch(() => { if (alive) setNotice(tr('sicherheit.key.failed')) })
    return () => { alive = false }
  }, [client, userId, retry, tr])

  async function renew() {
    setBusy(true)
    setNeedsDevice(false)
    setNotice('')
    try {
      if (!pending) {
        const { data, error } = await client.$fetch<{ key: string }>('/enrol/key/prepare', {
          method: 'POST', body: { userId, ...(previous ? { previous } : {}) },
        })
        if (!data) {
          if (error?.status === 403) setNeedsDevice(true)
          else setNotice(tr('sicherheit.key.failed'))
          return
        }
        setPrevious('')
        setPending(data.key)
      } else {
        const { data, error } = await client.$fetch<Status>('/enrol/key/replace', { method: 'POST', body: { userId, key: pending } })
        if (error?.status === 403) {
          setPending('')
          setNotice(tr('sicherheit.key.fresh'))
          return
        }
        if (!data) throw new Error('Unconfirmed')
        setPending('')
        setStatus(data)
        setNotice(tr('sicherheit.key.done'))
      }
    } catch {
      setNotice(tr(pending ? 'sicherheit.key.uncertain' : 'sicherheit.key.failed'))
    } finally { setBusy(false) }
  }

  const expiry = status?.expiresAt ? new Date(status.expiresAt) : null
  const days = expiry ? (expiry.getTime() - Date.now()) / 86400000 : Infinity
  return (
    <View style={{ gap: t.space.s3 }}>
      <Text style={text}>{tr('sicherheit.key.title')}</Text>
      {expiry ? <Text style={text}>{tr('sicherheit.key.expiry', { date: expiry.toLocaleDateString(i18n.language) })}</Text> : null}
      {days <= 90 ? <Text accessibilityRole="alert" style={text}>{tr(days <= 0 ? 'sicherheit.key.expired' : 'sicherheit.key.soon')}</Text> : null}
      {notice ? <Text accessibilityLiveRegion="polite" style={text}>{notice}</Text> : null}
      {needsDevice ? (
        <PasswordlessStepUpOptions methods={{ password: false, passkey: true, providers: [] }}
          testID="recovery-confirm" onConfirmed={() => void renew()} />
      ) : null}
      {!status && notice ? <Button onPress={() => setRetry(n => n + 1)}>{tr('sicherheit.key.retry')}</Button> : null}
      {status && Platform.OS !== 'web' ? <Text style={text}>{tr('sicherheit.key.web')}</Text> : null}
      {status && Platform.OS === 'web' && !pending && !needsDevice ? (
        <>
          {!expiry ? (
            <Feld label={tr('sicherheit.key.legacy')}>
              <Input type="password" autoComplete="off" value={previous} onChange={setPrevious} placeholder="xxxx-xxxx-…" />
            </Feld>
          ) : null}
          <Button variant="ghost" disabled={busy || (!expiry && !previous)} onPress={() => void renew()}>{tr('sicherheit.key.start')}</Button>
        </>
      ) : null}
      {pending ? (
        <>
          <Text style={text}>{tr('sicherheit.key.save')}</Text>
          <Text selectable style={text}>{pending}</Text>
          <Button variant="ghost" onPress={() => {
            try {
              triggerBrowserDownload(new Blob([pending], { type: 'text/plain' }), 'SteuerEule-Recovery-' + new Date().toISOString().replace(/[:.]/g, '-') + '.txt')
            } catch { setNotice(tr('enrol.savingFailed')) }
          }}>{tr('enrol.downloadKey')}</Button>
          <Button disabled={busy} onPress={() => void renew()}>{tr('sicherheit.key.confirm')}</Button>
          <Button variant="ghost" disabled={busy} onPress={() => { setPending(''); setNotice('') }}>{tr('sicherheit.key.cancel')}</Button>
        </>
      ) : null}
    </View>
  )
}
