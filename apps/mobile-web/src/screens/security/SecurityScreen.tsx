import { nativeSignInRedirect } from '../../lib/native/browserSignInRedirect'
import { RecoveryKey } from './RecoveryKey'
import { SecurityNotices } from '../shared/SecurityNotices'
import { useEffect, useState } from 'react'
import { Linking, Platform, ScrollView, View, Text, ActivityIndicator } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, Input, Feld, Pill, useTheme, useBreakpoint } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { useAccountSession } from '../../auth/useAccountSession'
import { useTwoFactor } from '../../auth/useTwoFactor'
import { usePasskey, type PasskeyInfo } from '../../auth/usePasskey'
import { isSecondFactorRequired, isStepUpRequired, useStepUp } from '../../auth/useStepUp'
import { StepUpChoices, useAccountKind } from '../../auth/StepUpOptions'
import { ChangePasswordSection } from './ChangePasswordSection'
import { TotpEnrollment } from './TotpEnrollment'
import { makeSecurityStyles } from './styles'
import { BackButton } from '../shared/BackButton'

export interface SecurityScreenProps {
  readonly onBack: () => void
}

type Stage =
  | { readonly kind: 'idle' }
  /** Setting the authenticator up: the password, then the QR code and the first code (`TotpEnrollment`). */
  | { readonly kind: 'enable' }
  /** `secondFactor`: the server wants the step-up first (an older session); the user signs in again in place. */
  | { readonly kind: 'disable-password'; readonly error: string; readonly busy: boolean; readonly secondFactor?: true }
  /** Adding a passkey needs the password again on an older session (ADR-0106 D2). */
  | { readonly kind: 'passkey-password'; readonly error: string; readonly busy: boolean; readonly removeId?: string; readonly secondFactor?: true }

export function SecurityScreen({ onBack }: SecurityScreenProps) {
  const {
    t, bp, tr, sessionState, retrySession, stage,
    setStage, password, setPassword, status, setStatus, passkeys,
    passkeyError, setPasskeyError, passkeyStatus, passkeyBusy, passkeyListFailed, twoFactorEnabled,
    retired, setRetired, providerOnly, nativeWeb, keyOnly, recommendSecondFactor,
    offerPasskey, styles, refreshPasskeys, submitAddPasskey, submitPasskeyPassword, continueAfterStepUp,
    submitRemovePasskey, submitDisablePassword,
  } = useAccountSecurity()
  const renderPasskeys = () => {
    return (
      <>
        <Card style={styles.card}>
          <View style={styles.statusRow}>
            <Text style={styles.sectionTitle}>{tr('sicherheit.passkey.title')}</Text>
            {passkeyListFailed && passkeys === null ? null : (
              <Pill>{passkeys === null ? tr('sicherheit.passkey.loading') : tr('sicherheit.passkey.count', { count: passkeys.length })}</Pill>
            )}
          </View>
          <Text style={styles.sectionBody}>{tr('sicherheit.passkey.body')}</Text>
          <Text style={styles.sectionBody}>{tr('sicherheit.passkey.webOnly')}</Text>

          {passkeyError ? (
            <Text style={styles.status} accessibilityLiveRegion="polite" {...(passkeyListFailed ? { accessibilityRole: 'alert' as const } : {})}>
              {passkeyError}
            </Text>
          ) : null}
          {passkeyListFailed && passkeys === null ? (
            <Button variant="ghost" onPress={() => void refreshPasskeys()} testID="passkey-liste-erneut">
              {tr('apiFehler.retry')}
            </Button>
          ) : null}
          {passkeyStatus ? (
            <Text style={styles.status} accessibilityLiveRegion="polite">
              {passkeyStatus}
            </Text>
          ) : null}

          {passkeys?.length === 1 ? <Text style={styles.sectionBody}>{tr('sicherheit.key.second')}</Text> : null}
          {(keyOnly || (providerOnly && !!passkeys?.length)) && sessionState.status === 'signed-in' ? (
            <RecoveryKey onRetired={setRetired} provider={providerOnly} key={sessionState.session.user.id} userId={sessionState.session.user.id} />
          ) : null}
          {passkeys !== null && passkeys.length === 0 ? (
            <Text style={styles.sectionBody}>{tr('sicherheit.passkey.empty')}</Text>
          ) : null}

          {passkeys !== null && passkeys.length > 0
            ? passkeys.map((p) => (
                <View key={p.id} style={styles.statusRow}>
                  <Text style={styles.sectionBody}>{p.name ?? tr('sicherheit.passkey.unnamed')}</Text>
                  <Button variant="ghost" onPress={() => void submitRemovePasskey(p.id)} disabled={passkeyBusy || ((keyOnly || (providerOnly && retired !== false)) && passkeys.length === 1)}>
                    {tr('sicherheit.passkey.remove')}
                  </Button>
                </View>
              ))
            : null}

          {stage.kind === 'passkey-password' ? (
            <View>
              <Text style={styles.sectionTitle}>{tr('sicherheit.stepUp.title')}</Text>
              <Text style={styles.sectionBody}>{tr('sicherheit.stepUp.body')}</Text>
              <StepUpChoices
                testID="passkey-stepup-ohne-passwort"
                secondFactorPassword={stage.secondFactor === true ? password : undefined}
                onConfirmed={() => {
                  setPassword('')
                  void continueAfterStepUp(stage.removeId)
                }}
              >
                <Feld label={tr('sicherheit.password')} error={stage.error}>
                  <Input type="password" value={password} onChange={setPassword} placeholder="••••••••" autoComplete="current-password" testID="passkey-passwort" onSubmit={() => void submitPasskeyPassword()} />
                </Feld>
                <Button onPress={() => void submitPasskeyPassword()} disabled={stage.busy || !password} testID="passkey-passwort-bestaetigen">
                  {stage.busy ? tr('sicherheit.busy') : tr('sicherheit.stepUp.confirm')}
                </Button>
              </StepUpChoices>
              <Button
                variant="ghost"
                onPress={() => {
                  setPassword('')
                  setStage({ kind: 'idle' })
                }}
                disabled={stage.busy}
                testID="passkey-passwort-abbrechen"
              >
                {tr('sicherheit.cancel')}
              </Button>
            </View>
          ) : null}

          {Platform.OS === 'web' ? (
            <Button onPress={() => void submitAddPasskey()} disabled={passkeyBusy}>
              {passkeyBusy ? tr('sicherheit.busy') : tr('sicherheit.passkey.add')}
            </Button>
          ) : nativeWeb ? (
            <Button onPress={() => {
              const url = new URL('/app/profil/sicherheit', nativeWeb)
              void Linking.openURL(url.href).catch(() => setPasskeyError(tr('sicherheit.passkey.errGeneric')))
            }}>{tr('sicherheit.key.browser')}</Button>
          ) : null}
        </Card>
      </>
    )
  }
  const renderDisableFactor = () => {
    return (
      stage.kind === 'disable-password' ? (
        <Card style={styles.card}>
          <Text style={styles.sectionTitle}>{tr('sicherheit.disable.passwordTitle')}</Text>
          {stage.secondFactor === true ? (
            <>
              <StepUpChoices testID="zweifaktor-abschalten-stepup" secondFactorPassword={password} onConfirmed={() => void submitDisablePassword()}>
                {null}
              </StepUpChoices>
              <Button
                variant="ghost"
                onPress={() => {
                  setPassword('')
                  setStage({ kind: 'idle' })
                }}
                disabled={stage.busy}
                testID="zweifaktor-abschalten-abbrechen"
              >
                {tr('sicherheit.cancel')}
              </Button>
            </>
          ) : (
            <>
              <Feld label={tr('sicherheit.password')} error={stage.error}>
                <Input type="password" value={password} onChange={setPassword} placeholder="••••••••" autoComplete="current-password" testID="zweifaktor-passwort" onSubmit={() => void submitDisablePassword()} />
              </Feld>
              <Button onPress={() => void submitDisablePassword()} disabled={stage.busy || !password} testID="zweifaktor-abschalten-bestaetigen">
                {stage.busy ? tr('sicherheit.busy') : tr('sicherheit.disable.confirm')}
              </Button>
            </>
          )}
        </Card>
      ) : null
    )
  }
  const renderFactorStatus = () => {
    return (
      <>
        {recommendSecondFactor && stage.kind === 'idle' ? (
          <Card testID="sicherheit-empfehlung-zweiter-faktor">
            <Text style={styles.nachtTitle} role="heading" aria-level={2}>
              {tr('sicherheit.recommendation.title')}
            </Text>
            <Text style={styles.sectionBody}>{tr('sicherheit.recommendation.body')}</Text>
            <Text style={styles.sectionBody}>{tr('sicherheit.recommendation.passkeyNote')}</Text>
            <Button onPress={() => setStage({ kind: 'enable' })} testID="empfehlung-authenticator">
              {tr('sicherheit.recommendation.authenticator')}
            </Button>
            {offerPasskey ? (
              <Button variant="ghost" onPress={() => void submitAddPasskey()} disabled={passkeyBusy} testID="empfehlung-passkey">
                {tr('sicherheit.recommendation.passkey')}
              </Button>
            ) : null}
          </Card>
        ) : null}

        {providerOnly && !passkeys?.length ? (
          <Card><Text style={styles.sectionBody}>{tr('sicherheit.key.provider')}</Text></Card>
        ) : providerOnly ? null : keyOnly ? (
          <Card><Text style={styles.sectionBody}>{tr('enrol.protected')}</Text></Card>
        ) : (
          <Card style={recommendSecondFactor && stage.kind === 'idle' ? styles.card : undefined}>
            <View style={styles.statusRow}>
              <Text style={styles.nachtTitle}>{tr('sicherheit.twoFactor.title')}</Text>
              <Pill>{twoFactorEnabled ? tr('sicherheit.twoFactor.on') : tr('sicherheit.twoFactor.off')}</Pill>
            </View>
            <Text style={styles.nachtBody}>{tr('sicherheit.twoFactor.body')}</Text>
          </Card>
        )}

        {status ? (
          <Text style={styles.status} accessibilityLiveRegion="polite">
            {status}
          </Text>
        ) : null}

        {stage.kind === 'idle' && recommendSecondFactor ? (
          <Card style={styles.card}>
            <Text style={styles.sectionBody}>{tr('sicherheit.enable.explainer')}</Text>
            <Button onPress={() => setStage({ kind: 'enable' })} testID="zweifaktor-einrichten">{tr('sicherheit.enable.start')}</Button>
          </Card>
        ) : null}

        {stage.kind === 'idle' && twoFactorEnabled ? (
          <Card style={styles.card}>
            <Text style={styles.sectionBody}>{tr('sicherheit.disable.explainer')}</Text>
            <Button variant="ghost" onPress={() => setStage({ kind: 'disable-password', error: '', busy: false })} testID="zweifaktor-abschalten">
              {tr('sicherheit.disable.start')}
            </Button>
          </Card>
        ) : null}

        {stage.kind === 'enable' ? (
          <TotpEnrollment
            onEnabled={() => {
              setStage({ kind: 'idle' })
              setStatus(tr('sicherheit.enabled'))
            }}
          />
        ) : null}
      </>
    )
  }
  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.appbar}>
        <BackButton accessibilityLabel={tr('sicherheit.back')} onPress={onBack} testID="sicherheit-zurueck" />
        <Text style={styles.appbarTitle}>{tr('sicherheit.title')}</Text>
      </View>

      <SecurityNotices />
      {sessionState.status === 'loading' ? (
        <ActivityIndicator size="large" color={t.color.tinte} accessibilityLabel={tr('sicherheit.loading')} />
      ) : sessionState.status === 'unknown' ? (
        // NR-16: a session check that failed (offline/5xx) is not "only for a real account".
        <Card>
          <Text style={styles.sectionBody} accessibilityRole="alert" testID="sicherheit-sitzung-unbekannt">
            {tr('sicherheit.sessionUnknown')}
          </Text>
          <Button variant="ghost" onPress={() => void retrySession()} testID="sicherheit-sitzung-erneut">
            {tr('apiFehler.retry')}
          </Button>
        </Card>
      ) : sessionState.status === 'signed-out' ? (
        <Card>
          <Text style={styles.sectionBody}>{tr('sicherheit.requiresAccount')}</Text>
        </Card>
      ) : (
        <>
          {renderFactorStatus()}

          {renderDisableFactor()}

          {renderPasskeys()}
          <ChangePasswordSection />
        </>
      )}
    </ScrollView>
  )
}

function readTwoFactorEnabled(session: unknown): boolean {
  if (typeof session !== 'object' || session === null) return false
  const user = (session as { user?: unknown }).user
  if (typeof user !== 'object' || user === null) return false
  return (user as { twoFactorEnabled?: unknown }).twoFactorEnabled === true
}

function useAccountSecurity() {
  const t = useTheme()
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)
  const { state: sessionState, retry: retrySession } = useAccountSession()
  const twoFactor = useTwoFactor()
  const passkey = usePasskey()
  const stepUp = useStepUp()

  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [passkeys, setPasskeys] = useState<PasskeyInfo[] | null>(null)
  const [passkeyError, setPasskeyError] = useState<string | null>(null)
  const [passkeyStatus, setPasskeyStatus] = useState<string | null>(null)
  const [passkeyBusy, setPasskeyBusy] = useState(false)
  // NR-24: the list did not load — the pill must not say "Wird geladen …" for ever, and a retry is offered.
  const [passkeyListFailed, setPasskeyListFailed] = useState(false)

  const twoFactorEnabled = sessionState.status === 'signed-in' ? readTwoFactorEnabled(sessionState.session) : false
  // Only TOTP protects the sign-in with e-mail and password; a passkey is an additional way in (better-auth: the
  // twoFactor and passkey plugins are independent). So the recommendation stays until TOTP is on, and offers a passkey
  // as well only when the account is known to have none.
  const accountKind = useAccountKind()
  const [retired, setRetired] = useState<boolean | undefined>()
  const providerOnly = accountKind === 'provider'
  const nativeWeb = Platform.OS === 'web' ? null : nativeSignInRedirect()
  const keyOnly = accountKind === 'passkey' && !!passkeys?.length && !twoFactorEnabled
  const recommendSecondFactor = !twoFactorEnabled && !keyOnly && !providerOnly
  const offerPasskey = Platform.OS === 'web' && passkeys !== null && passkeys.length === 0
  const styles = makeSecurityStyles(t)

  useEffect(() => {
    if (sessionState.status !== 'signed-in') return
    let cancelled = false
    void passkey.list().then((result) => {
      if (cancelled) return
      if (typeof result === 'string') {
        setPasskeyError(result)
        setPasskeyListFailed(true)
      } else setPasskeys(result)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionState.status])

  async function refreshPasskeys() {
    const result = await passkey.list()
    if (typeof result === 'string') {
      setPasskeyError(result)
      if (passkeys === null) setPasskeyListFailed(true)
    } else {
      setPasskeys(result)
      setPasskeyListFailed(false)
      setPasskeyError(null)
    }
  }

  async function submitAddPasskey() {
    if (passkeyBusy) return
    setPasskeyBusy(true)
    setPasskeyError(null)
    const error = await passkey.add('')
    setPasskeyBusy(false)
    if (isStepUpRequired(error)) {
      setStage({ kind: 'passkey-password', error: '', busy: false })
      return
    }
    if (error) {
      setPasskeyError(error)
      return
    }
    setPasskeyStatus(tr('sicherheit.passkey.added'))
    await refreshPasskeys()
  }

  async function submitPasskeyPassword() {
    if (!password) return
    setStage((s) => (s.kind === 'passkey-password' ? { ...s, busy: true } : s))
    const removeId = stage.kind === 'passkey-password' ? stage.removeId : undefined
    const error = await stepUp.verifyPassword(password)
    if (isSecondFactorRequired(error)) {
      setStage({ kind: 'passkey-password', error: '', busy: false, secondFactor: true, ...(removeId !== undefined ? { removeId } : {}) })
      return
    }
    if (error) {
      setStage({ kind: 'passkey-password', error, busy: false, ...(removeId !== undefined ? { removeId } : {}) })
      return
    }
    setPassword('')
    await continueAfterStepUp(removeId)
  }

  /** After the step-up: the passkey action that asked for it runs again (WEB-50). */
  async function continueAfterStepUp(removeId: string | undefined) {
    setStage({ kind: 'idle' })
    if (removeId !== undefined) await submitRemovePasskey(removeId)
    else await submitAddPasskey()
  }

  async function submitRemovePasskey(id: string) {
    if (passkeyBusy) return
    setPasskeyBusy(true)
    setPasskeyError(null)
    const error = await passkey.remove(id)
    setPasskeyBusy(false)
    if (isStepUpRequired(error)) {
      setStage({ kind: 'passkey-password', error: '', busy: false, removeId: id })
      return
    }
    if (error) {
      setPasskeyError(error)
      return
    }
    setPasskeyStatus(tr('sicherheit.passkey.removed'))
    await refreshPasskeys()
  }

  async function submitDisablePassword() {
    if (!password) return
    setStage((s) => (s.kind === 'disable-password' ? { ...s, busy: true } : s))
    const error = await twoFactor.disable(password)
    if (isStepUpRequired(error)) {
      // The password stays in state: once the user has signed in again, the same request goes out once more.
      setStage({ kind: 'disable-password', error: '', busy: false, secondFactor: true })
      return
    }
    if (error) {
      setStage({ kind: 'disable-password', error, busy: false })
      return
    }
    setPassword('')
    setStage({ kind: 'idle' })
    setStatus(tr('sicherheit.disabled'))
  }

  return {
    t, bp, tr, sessionState, retrySession, stage,
    setStage, password, setPassword, status, setStatus, passkeys,
    passkeyError, setPasskeyError, passkeyStatus, passkeyBusy, passkeyListFailed, twoFactorEnabled,
    retired, setRetired, providerOnly, nativeWeb, keyOnly, recommendSecondFactor,
    offerPasskey, styles, refreshPasskeys, submitAddPasskey, submitPasskeyPassword, continueAfterStepUp,
    submitRemovePasskey, submitDisablePassword,
  }
}
