import { PasswordlessStepUpOptions } from '../../auth/StepUpOptions'
import { useEffect, useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Feld, Input, useTheme } from '@steuereule/ui'
import { useAuthClient } from '../../auth/AuthClientProvider'
import { APP_NS } from '../../i18n/resources'
import { triggerBrowserDownload } from '../../lib/browserDownload'

type Status = { expiresAt: string | null; providerRetired?: boolean; revision?: string | null }
type Proposal = { key: string; validUntil: string; revision: string }

export function RecoveryKey({ userId, provider, onRetired }: { userId: string; provider: boolean; onRetired: (retired: boolean) => void }) {
  const client = useAuthClient()
  const t = useTheme()
  const { t: tr, i18n } = useTranslation(APP_NS)
  const [status, setStatus] = useState<Status>()
  const [retry, setRetry] = useState(0)
  const migrate = provider && status?.providerRetired === false && !status.expiresAt
  const [code, setCode] = useState('')
  const [previous, setPrevious] = useState('')
  const [proposal, setProposal] = useState<Proposal>()
  const [block, setBlock] = useState('')
  const [checking, setChecking] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const expiry = status?.expiresAt ? new Date(status.expiresAt) : null
  const days = expiry ? (expiry.getTime() - Date.now()) / 86400000 : Infinity
  const reissue = days <= 0
  const mailbox = migrate || reissue
  const [busy, setBusy] = useState(false)
  const [needsDevice, setNeedsDevice] = useState(false)
  const [notice, setNotice] = useState('')
  const text = { color: t.color.tinte }

  useEffect(() => {
    let alive = true
    void client.$fetch<Status>('/enrol/key/status', { method: 'POST', body: { userId } }).then(({ data }) => {
      if (!alive) return
      if (data) { setStatus(data); onRetired(data.providerRetired === true); setNotice('') }
      else setNotice(tr('sicherheit.key.failed'))
    }).catch(() => { if (alive) setNotice(tr('sicherheit.key.failed')) })
    return () => { alive = false }
  }, [client, userId, retry, tr, onRetired])

  function clearProposal() {
    setProposal(undefined)
    setChecking(false)
    setCode('')
    setBlock('')
    setNotice('')
    setUncertain(false)
  }

  useEffect(() => {
    if (!proposal || uncertain || busy) return
    const end = Date.parse(proposal.validUntil)
    if (!Number.isFinite(end)) return
    const timer = setTimeout(() => {
      clearProposal()
      setNotice(tr('sicherheit.key.timeout'))
    }, Math.max(0, end - Date.now()))
    return () => clearTimeout(timer)
  }, [proposal, tr, uncertain, busy])

  function completed(data: Status) {
    clearProposal()
    setStatus(data)
    onRetired(data.providerRetired === true)
    if (!migrate) setNotice(tr('sicherheit.key.done'))
  }

  async function reconcile() {
    setBusy(true)
    try {
      const { data } = await client.$fetch<Status>('/enrol/key/status', { method: 'POST', body: { userId } })
      if (data?.revision && data.revision === proposal?.revision) completed(data)
      else setNotice(tr('sicherheit.key.uncertain'))
    } catch { setNotice(tr('sicherheit.key.uncertain')) }
    finally { setBusy(false) }
  }

  const mode = { ...(migrate && { migrate: true }), ...(reissue && { expired: true }) }
  const ready = !mailbox || (checking && /^\d{8}$/.test(code) && /^[a-f0-9]{4}$/i.test(block))
  async function prepare() {
    setBusy(true)
    setNeedsDevice(false)
    setNotice('')
    try {
      const { data, error } = await client.$fetch<Proposal>('/enrol/key/prepare', {
        method: 'POST', body: { userId, ...mode, ...(previous ? { previous } : {}) },
      })
      if (!data) {
        if (error?.status === 403) setNeedsDevice(true)
        else setNotice(tr('sicherheit.key.failed'))
        return
      }
      setPrevious('')
      setProposal(data)
    } catch { setNotice(tr('sicherheit.key.failed')) }
    finally { setBusy(false) }
  }

  async function confirm() {
    if (!proposal || !ready || busy) return
    setBusy(true)
    setNotice('')
    try {
      const key = checking ? proposal.key + block : proposal.key
      const { data, error } = await client.$fetch<Status>('/enrol/key/replace', {
        method: 'POST', body: { userId, key, ...mode, ...(mailbox ? { code } : {}) },
      })
      if (error?.status === 403 || (error && 'code' in error && error.code === 'KEY_PROPOSAL_EXPIRED')) {
        clearProposal()
        setNotice(tr('sicherheit.key.timeout'))
      } else if (error?.status === 400 && mailbox) {
        setNotice(tr('sicherheit.key.invalid'))
      } else if (data) completed(data)
      else throw new Error('Unconfirmed')
    } catch {
      setUncertain(true)
      setNotice(tr('sicherheit.key.uncertain'))
    } finally { setBusy(false) }
  }

  const renderKeyProposal = () => {
    return (
      proposal ? (
        <>
          {!checking ? <>
          <Text style={text}>{tr(migrate ? 'sicherheit.key.keep' : 'sicherheit.key.save')}</Text>
          <Text selectable style={text}>{proposal.key}</Text>
          <Button variant="ghost" onPress={() => {
            try {
              triggerBrowserDownload(new Blob([proposal.key], { type: 'text/plain' }), 'SteuerEule-Recovery-' + new Date().toISOString().replace(/[:.]/g, '-') + '.txt')
            } catch { setNotice(tr('enrol.savingFailed')) }
          }}>{tr('enrol.downloadKey')}</Button>
          {mailbox ? <Button onPress={() => {
            // Discard the last block. Confirmation must use the offline copy.
            setProposal({ ...proposal, key: proposal.key.slice(0, -4) })
            setChecking(true)
          }}>{tr('sicherheit.key.check')}</Button> : null}
          </> : (
            <>
              <Feld label={tr('sicherheit.key.block')}>
                <Input type="text" autoComplete="off" value={block} onChange={setBlock} placeholder={tr('sicherheit.key.blockPlaceholder')} />
              </Feld>
              <Feld label={tr('sicherheit.key.mail')}>
                <Input type="numeric" autoComplete="one-time-code" value={code} onChange={setCode} placeholder="00000000" />
              </Feld>
            </>
          )}
          {uncertain ? <Button disabled={busy} onPress={() => void reconcile()}>{tr('sicherheit.key.retry')}</Button> : null}
          {!uncertain && (!mailbox || checking) ? (
            <Button disabled={busy || !ready} onPress={() => void confirm()}>
              {tr(migrate ? 'sicherheit.key.activate' : 'sicherheit.key.confirm')}
            </Button>
          ) : null}
          <Button variant="ghost" disabled={busy} onPress={clearProposal}>{tr('sicherheit.key.cancel')}</Button>
        </>
      ) : null
    )
  }
  const renderIssueKey = () => {
    return (
      status && Platform.OS === 'web' && !proposal && !needsDevice ? (
        <>
          {!expiry && !migrate ? (
            <Feld label={tr('sicherheit.key.legacy')}>
              <Input type="password" autoComplete="off" value={previous} onChange={setPrevious} placeholder={tr('sicherheit.key.legacyPlaceholder')} />
            </Feld>
          ) : null}
          <Button variant="ghost" disabled={busy || (!migrate && !expiry && !previous)} onPress={() => void prepare()}>{tr(migrate ? 'sicherheit.key.switch' : 'sicherheit.key.start')}</Button>
        </>
      ) : null
    )
  }
  const renderRecoveryStatus = () => {
    return (
      <>
        {status?.providerRetired ? <Text style={text}>{tr('sicherheit.key.retired')}</Text> : null}
        {migrate ? <Text style={text}>{tr('sicherheit.key.warning')}</Text> : null}
        {!migrate && status ? <Text style={text}>{tr('sicherheit.key.title')}</Text> : null}
        {expiry ? <Text style={text}>{tr('sicherheit.key.expiry', { date: expiry.toLocaleDateString(i18n.language) })}</Text> : null}
        {days <= 90 ? <Text accessibilityRole="alert" style={text}>{tr(days <= 0 ? 'sicherheit.key.expired' : 'sicherheit.key.soon')}</Text> : null}
        {notice ? <Text accessibilityLiveRegion="polite" style={text}>{notice}</Text> : null}
        {needsDevice ? (
          <PasswordlessStepUpOptions methods={{ password: false, passkey: true, providers: [] }}
            testID="recovery-confirm" onConfirmed={() => void prepare()} />
        ) : null}
        {!status && notice ? <Button onPress={() => setRetry(n => n + 1)}>{tr('sicherheit.key.retry')}</Button> : null}
        {status && Platform.OS !== 'web' ? <Text style={text}>{tr('sicherheit.key.web')}</Text> : null}
      </>
    )
  }
  return (
    <View style={{ gap: t.space.s3 }}>
      {renderRecoveryStatus()}
      {renderIssueKey()}
      {renderKeyProposal()}
    </View>
  )
}
