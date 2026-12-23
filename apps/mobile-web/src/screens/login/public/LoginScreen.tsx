import { StrokeIcon } from '../../../icons/StrokeIcon'
import { canEnrolPasskey, PasskeyEnrolment } from '../../../auth/PasskeyEnrolment'
import { readPendingVerification } from '../../../auth/pendingVerification'
import { SecurityNotices } from '../../shared/SecurityNotices'
import { useRef, useState, type ComponentRef } from 'react'
import { type TextInput, Platform, ScrollView, View, Text, Pressable, ActivityIndicator } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Input, Feld, Chip, inkOnFunke, useTheme, useBreakpoint } from '@steuereule/ui'
import { APP_NS } from '../../../i18n/resources'
import { useAuthClient } from '../../../auth/AuthClientProvider'
import { authErrorKey } from '../../../auth/authErrors'
import { useSocialSignInAvailable } from '../../../auth/useSocialSignInAvailable'
import { useDeviceQrCode } from '../../../auth/useDeviceQrCode'
import { useTwoFactor } from '../../../auth/useTwoFactor'
import { PageHeader } from '../../shared/PageHeader'
import { DeviceQrColumn } from '../DeviceQrColumn'
import { makeLoginStyles } from '../loginStyles'
import { SocialDivider, SocialSignInSection } from '../../shared/SocialSignInSection'
import { ForgotPasswordForm } from '../ForgotPasswordForm'
import { LegalLinks } from '../../legal/LegalLinks'
import type { LegalPage } from '../../../routing/routes'
import { MIN_PASSWORD_LENGTH } from '../../../auth/password-policy'
import { isAssistantSignIn } from '../../../auth/assistant-sign-in'

export interface LoginScreenProps {
  readonly onDone: () => void
  readonly onGuest?: () => void | Promise<void>
  readonly onRegister?: () => void
  readonly showDeviceQr?: boolean
  readonly onLegal?: (page: LegalPage) => void
  /** Opens on the „Passwort vergessen“ form (from an expired reset link). */
  readonly startWithForgot?: boolean
  /** The session ran out mid-work (WEB-24): say so; after signing in the app returns to that place. */
  readonly sessionExpired?: boolean
  /** Arrived from the verification link: the address is confirmed, now sign in (WEB-5). */
  readonly emailVerified?: boolean
  /** Arrived from an expired or invalid verification link (`?error=`, WEB-5). */
  readonly verificationFailed?: boolean
  /** A Google/Apple sign-in came back with an error (WEB-33). */
  readonly providerRetired?: boolean
  readonly socialSignInFailed?: boolean
  /** Arrived from the verification link of an account that no longer exists (`?error=ACCOUNT_REMOVED`, ADR-0030 §5). */
  readonly accountRemoved?: boolean
}

/** The `error` the API puts on a verification link whose account was removed (`removed-account-link.ts`). */
export const ACCOUNT_REMOVED_ERROR = 'ACCOUNT_REMOVED'

type Stage =
  | { readonly kind: 'form' }
  | { readonly kind: 'submitting' }
  | { readonly kind: 'two-factor'; readonly email: string }
  | { readonly kind: 'forgot' }

export function LoginScreen({ onDone, onGuest, onRegister, showDeviceQr = true, onLegal, startWithForgot = false, sessionExpired = false, emailVerified = false, verificationFailed = false, providerRetired = false, socialSignInFailed = false, accountRemoved = false }: LoginScreenProps) {
  const t = useTheme()
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)
  const authClient = useAuthClient()
  const styles = makeLoginStyles(t)

  const [mail, setMail] = useState(() => emailVerified ? readPendingVerification() ?? '' : '')
  const [pass, setPass] = useState('')
  const [emailError, setEmailError] = useState('')
  const [errorMessage, setError] = useState('')
  const [guestState, setGuestState] = useState<'idle' | 'pending' | 'active' | 'error'>('idle')
  async function openGuest() {
    if (guestState === 'pending') return
    setGuestState('pending')
    try {
      await onGuest?.()
      setGuestState('idle')
    } catch (error) {
      setGuestState(error && typeof error === 'object' && 'status' in error && error.status === 409 ? 'active' : 'error')
    }
  }
  const [stage, setStage] = useState<Stage>(startWithForgot ? { kind: 'forgot' } : { kind: 'form' })

  const {
    qrState, requestNewQrCode, autoRetryStatus, formTransportError, setFormTransportError, apiUnreachable,
    anySurfaceUnreachable, apiUnreachableAutoRetrying,
  } = useLoginAvailability(showDeviceQr, bp, onDone)

  const email = mail.trim()
  const validEmail = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)

  const canUsePasskey = passkeyAvailable()
  const [more, setMore] = useState(emailVerified || socialSignInFailed || startWithForgot)
  const expanded = !canUsePasskey || more
  const [recovering, setRecovering] = useState(false)
  const [passkeyFailed, setPasskeyFailed] = useState(false)
  const emailField = useRef<ComponentRef<typeof TextInput>>(null)
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null)
  function showPasswordAlternative() {
    setPasskeyFailed(true)
    const field = validEmail ? passwordField : emailField
    field.current?.focus()
  }

  async function loginWithPasskey() {
    setPasskeyFailed(false)
    setError('')
    setFormTransportError(false)
    setStage({ kind: 'submitting' })
    try {
      const client = authClient as unknown as { signIn: { passkey(): Promise<{ data?: unknown; error: unknown }> } }
      const { data, error } = await client.signIn.passkey()
      if (error || !data || isTwoFactorChallenge(data)) showPasswordAlternative()
      else if (!continuesElsewhere(data)) onDone()
    } catch {
      showPasswordAlternative()
    } finally {
      setStage({ kind: 'form' })
    }
  }

  async function login() {
    setPasskeyFailed(false)
    setError('')
    setFormTransportError(false)
    if (!validEmail) {
      emailField.current?.focus()
      setEmailError(tr('login.errEmail'))
      return
    }
    if (pass.length < MIN_PASSWORD_LENGTH) {
      passwordField.current?.focus()
      setError(tr('login.errPass'))
      return
    }
    setStage({ kind: 'submitting' })
    try {
      const { data, error } = await authClient.signIn.email({ email, password: pass })
      if (error || !data) {
        setStage({ kind: 'form' })
        setError(tr(`auth.${authErrorKey(error)}`))
        return
      }
      if (isTwoFactorChallenge(data)) {
        setStage({ kind: 'two-factor', email })
        return
      }
      // Signed in for an assistant's connection: the client is already on its way to the consent.
      if (continuesElsewhere(data)) return
      // An unverified account never gets here: the server refuses its sign-in (ADR-0109).
      setStage({ kind: 'form' })
      onDone()
    } catch {
      setStage({ kind: 'form' })
      setFormTransportError(true)
    }
  }

  if (stage.kind === 'two-factor') {
    return (
      <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} keyboardShouldPersistTaps="handled" testID="screen-container">
        <PageHeader tr={tr} t={t} showDivider={false} />
        <TwoFactorChallenge email={stage.email} onDone={onDone} />
      </ScrollView>
    )
  }

  if (stage.kind === 'forgot') {
    return (
      <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} keyboardShouldPersistTaps="handled" testID="screen-container">
        <PageHeader tr={tr} t={t} showDivider={false} />
        <View style={bp === 's' ? undefined : styles.formColumn}>
          {canUsePasskey && canEnrolPasskey() ? (
            <Pressable style={{ minHeight: 44, justifyContent: 'center' }} accessibilityRole="link" onPress={() => { setStage({ kind: 'form' }); setRecovering(true) }}>
              <Text style={styles.link}>{tr('enrol.passkeyInstead')}</Text>
            </Pressable>
          ) : null}
          <ForgotPasswordForm onBack={() => setStage({ kind: 'form' })} />
        </View>
      </ScrollView>
    )
  }

  const passwordError = formTransportError ? '' : errorMessage

  if (recovering) {
    return (
      <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} keyboardShouldPersistTaps="handled">
        <View style={bp === 's' ? undefined : styles.formColumn}>
          <Text style={styles.outageHeading} role="heading" aria-level={1}>{tr('enrol.recover')}</Text>
          <PasskeyEnrolment email={mail} setEmail={setMail} recovery onBack={() => setRecovering(false)} onDone={onDone} />
        </View>
      </ScrollView>
    )
  }
  const renderOtherWays = () => {
    return (
      <>
        {canUsePasskey ? (
          <View style={styles.linksRow}>
            <Pressable style={{ minHeight: 44, alignItems: 'center', flexDirection: 'row', gap: t.space.s2 }} accessibilityRole="button" aria-expanded={more} onPress={() => setMore(!more)} testID="login-more">
              <Text style={styles.link}>{tr(more ? 'enrol.less' : 'enrol.other')}</Text>
              <StrokeIcon name={more ? 'chevronUp' : 'chevronDown'} size={16} color={t.color.tinte} />
            </Pressable>
          </View>
        ) : null}
        {(expanded || passkeyFailed) && canUsePasskey && canEnrolPasskey() ? (
          <View style={[styles.linksRow, { marginBottom: t.space.s3 }]}>
            <Pressable accessibilityRole="link" onPress={() => setRecovering(true)}>
              <Text style={styles.link}>{tr('enrol.recover')}</Text>
            </Pressable>
          </View>
        ) : null}
        {expanded ? (
          <SocialSignInSection
            disabled={stage.kind === 'submitting'}
            onSignedIn={onDone}
            onError={setError}
            showUnknownFallback={anySurfaceUnreachable}
          />
        ) : null}

        {onRegister && canUsePasskey ? (
          <Button variant="ghost" style={{ marginTop: t.space.s3 }} onPress={onRegister} testID="login-register-link">
            {tr('login.register')}
          </Button>
        ) : onRegister ? (
          <View style={styles.linksRow}>
            <Pressable accessibilityRole="link" onPress={onRegister} testID="login-register-link">
              <Text style={styles.link}>{tr('login.register')}</Text>
            </Pressable>
          </View>
        ) : null}
        {onGuest ? (
          <View style={{ alignItems: 'center', marginTop: t.space.s5 }}>
            <View style={{ alignSelf: 'center' }}>
              <Chip onPress={() => void openGuest()} testID="login-guest-link">{tr('login.guest')}</Chip>
            </View>
            <Text style={styles.guestNote}>{tr('login.guestNote')}</Text>
            {guestState === 'active' || guestState === 'error' ? (
              <Text style={styles.outageBody} accessibilityRole="alert">{tr(guestState === 'active' ? 'login.guestSession' : 'login.guestRetry')}</Text>
            ) : null}
          </View>
        ) : null}
      </>
    )
  }
  const renderPasswordLogin = () => {
    return (
      <>
        {passkeyFailed ? <Text style={styles.outageBody} accessibilityRole="alert">{tr('login.passkeyFailed')}</Text> : null}
        <Feld label={tr('login.emailLabel')} error={emailError}>
          <Input ref={emailField} testID="login-email" type="email" value={mail} onChange={(value) => { setEmailError(''); setMail(value) }} placeholder={tr('login.emailPlaceholder')} autoComplete="email" />
        </Feld>
        <Feld label={tr('login.passwordLabel')} error={passwordError}>
          <Input ref={passwordField} type="password" value={pass} onChange={setPass} testID="login-password" autoComplete="current-password" onSubmit={() => void login()} />
        </Feld>
        <Button {...(canUsePasskey ? { variant: 'ghost' as const } : {})} onPress={() => void login()} disabled={stage.kind === 'submitting'}>
          {stage.kind === 'submitting' ? (
            <View style={styles.submittingRow}>
              <ActivityIndicator size="small" color={inkOnFunke(t)} />
              <Text style={styles.submittingLabel}>{tr('login.submitting')}</Text>
            </View>
          ) : (
            tr('login.submit')
          )}
        </Button>

        <View style={styles.linksRow}>
          <Pressable accessibilityRole="link" onPress={() => setStage({ kind: 'forgot' })} testID="login-passwort-vergessen">
            <Text style={styles.link}>{tr('login.forgot')}</Text>
          </Pressable>
        </View>
      </>
    )
  }
  const renderPasskeyEntry = () => {
    return (
      <>
        {canUsePasskey ? (
          <Button onPress={() => void loginWithPasskey()} disabled={stage.kind === 'submitting'}>
            {tr('login.passkey')}
          </Button>
        ) : null}
        {canUsePasskey ? <SocialDivider /> : null}
      </>
    )
  }
  const renderAccountNotices = () => {
    return (
      <>
        {emailVerified && !verificationFailed ? (
          <View style={styles.successBanner} accessibilityRole="alert" testID="email-bestaetigt">
            <Text style={styles.outageHeading}>{tr('login.verified.heading')}</Text>
            <Text style={styles.outageBody}>{tr('login.verified.body')}</Text>
          </View>
        ) : null}

        {accountRemoved ? (
          <View style={styles.outageBanner} accessibilityRole="alert" testID="konto-entfernt">
            <Text style={styles.outageHeading}>{tr('login.accountRemoved.heading')}</Text>
            <Text style={styles.outageBody}>{tr('login.accountRemoved.body')}</Text>
            {onRegister ? <Button variant="ghost" onPress={onRegister} testID="konto-entfernt-registrieren">{tr('login.accountRemoved.register')}</Button> : null}
          </View>
        ) : null}

        {verificationFailed ? (
          <View style={styles.outageBanner} accessibilityRole="alert" testID="email-link-abgelaufen">
            <Text style={styles.outageHeading}>{tr('login.verifyFailed.heading')}</Text>
            <Text style={styles.outageBody}>{tr('login.verifyFailed.body')}</Text>
          </View>
        ) : null}

        {socialSignInFailed ? (
          <View style={styles.outageBanner} accessibilityRole="alert" testID="sozial-anmeldung-fehlgeschlagen">
            <Text style={styles.outageBody}>{tr('login.socialFailed')}</Text>
          </View>
        ) : null}

        {sessionExpired ? (
          <View style={styles.outageBanner} accessibilityRole="alert" testID="anmeldung-abgelaufen">
            <Text style={styles.outageBody}>{tr('apiFehler.sessionExpiredBanner')}</Text>
          </View>
        ) : null}

        {apiUnreachable ? (
          <View style={styles.outageBanner} accessibilityRole="alert">
            <Text style={styles.outageHeading}>{tr('login.apiUnreachable.heading')}</Text>
            <Text style={styles.outageBody}>
              {apiUnreachableAutoRetrying ? tr('login.apiUnreachable.bodyRetrying') : tr('login.apiUnreachable.body')}
            </Text>
          </View>
        ) : null}

        {providerRetired ? (
          <Text style={styles.outageBody} accessibilityRole="alert">{tr(canUsePasskey ? 'login.providerRetired' : 'auth.passkeyBrowser')}</Text>
        ) : null}
      </>
    )
  }

  const formColumn = (
    <View style={bp === 's' ? undefined : styles.formColumn}>
      <SecurityNotices />
      {renderAccountNotices()}
      {renderPasskeyEntry()}

      {renderPasswordLogin()}

      {renderOtherWays()}

      {onLegal ? <LegalLinks onPage={onLegal} /> : null}
    </View>
  )

  if (bp === 's' || !showDeviceQr) {
    return (
      <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled" testID="screen-container">
        <PageHeader tr={tr} t={t} showDivider={false} />
        {formColumn}
      </ScrollView>
    )
  }

  return (
    <ScrollView contentContainerStyle={styles.wideScreen} keyboardShouldPersistTaps="handled" testID="screen-container">
      <PageHeader tr={tr} t={t} showDivider />
      <View style={styles.wideRow}>
        {formColumn}
        <DeviceQrColumn
          t={t}
          tr={tr}
          state={qrState}
          requestNewCode={requestNewQrCode}
          screenBannerShown={apiUnreachable}
          autoRetryStatus={autoRetryStatus}
        />
      </View>
    </ScrollView>
  )
}

function isTwoFactorChallenge(data: unknown): data is { twoFactorRedirect: true } {
  return typeof data === 'object' && data !== null && (data as { twoFactorRedirect?: unknown }).twoFactorRedirect === true
}

function TwoFactorChallenge({ email, onDone }: { readonly email: string; readonly onDone: () => void }) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const twoFactor = useTwoFactor()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Without the authenticator app: one of the backup codes shown at the 2FA setup (#450 Teil 5A).
  const [useBackupCode, setUseBackupCode] = useState(false)

  async function submit() {
    if (!code) return
    setBusy(true)
    setError('')
    const err = useBackupCode ? await twoFactor.verifyBackupCode(code.trim()) : await twoFactor.verifyTotp(code)
    if (err) {
      setError(err)
      setBusy(false)
      return
    }
    // In an assistant's connection the client is already on its way to the consent.
    if (isAssistantSignIn()) return
    onDone()
  }

  function switchMode() {
    setUseBackupCode((v) => !v)
    setCode('')
    setError('')
  }

  return (
    <View style={{ gap: t.space.s4 }}>
      <Text style={{ ...t.type.headline, color: t.color.tinte }}>
        {tr('login.twoFactor.heading')}
      </Text>
      <Text style={{ ...t.type.small, color: t.color.tinte2 }}>
        {useBackupCode ? tr('login.twoFactor.backupBody') : tr('login.twoFactor.body', { email })}
      </Text>
      <Feld label={useBackupCode ? tr('login.twoFactor.backupLabel') : tr('login.twoFactor.codeLabel')} error={error}>
        {useBackupCode ? (
          <Input type="text" value={code} onChange={setCode} autoComplete="one-time-code" onSubmit={() => void submit()} accessibilityLabel={tr('login.twoFactor.backupLabel')} testID="login-zweifaktor-backup-code" />
        ) : (
          <Input type="numeric" value={code} onChange={setCode} autoComplete="one-time-code" onSubmit={() => void submit()} accessibilityLabel={tr('login.twoFactor.codeLabel')} testID="login-zweifaktor-code" />
        )}
      </Feld>
      <Button onPress={() => void submit()} disabled={busy || !code} testID="login-zweifaktor-bestaetigen">
        {busy ? tr('login.submitting') : tr('login.twoFactor.submit')}
      </Button>
      <Button variant="ghost" onPress={switchMode} testID="login-zweifaktor-modus">
        {useBackupCode ? tr('login.twoFactor.useApp') : tr('login.twoFactor.useBackup')}
      </Button>
    </View>
  )
}

/** better-auth answers a sign-in inside an OAuth flow with where it goes on; its redirect plugin follows. */
function continuesElsewhere(data: unknown): boolean {
  const answer = data as { readonly redirect?: unknown; readonly url?: unknown }
  return answer.redirect === true && typeof answer.url === 'string' && answer.url.length > 0
}

function useLoginAvailability(showDeviceQr: boolean, bp: ReturnType<typeof useBreakpoint>, onDone: LoginScreenProps['onDone']) {
  const deviceQrEnabled = showDeviceQr && bp !== 's'
  const { state: qrState, requestNewCode: requestNewQrCode, autoRetryStatus } = useDeviceQrCode(onDone, deviceQrEnabled)

  const [formTransportError, setFormTransportError] = useState(false)
  const qrUnreachable = qrState.kind === 'error' && qrState.reason === 'unreachable'
  const capabilitiesUnreachable = useSocialSignInAvailable('google') === 'unreachable'

  const apiUnreachable = formTransportError || (qrUnreachable && capabilitiesUnreachable)

  const anySurfaceUnreachable = qrUnreachable || capabilitiesUnreachable || formTransportError
  const apiUnreachableAutoRetrying = autoRetryStatus === 'scheduled'
  return { qrState, requestNewQrCode, autoRetryStatus, formTransportError, setFormTransportError, apiUnreachable, anySurfaceUnreachable, apiUnreachableAutoRetrying }
}

function passkeyAvailable() {
  return Platform.OS === 'web' && typeof PublicKeyCredential !== 'undefined' && !isAssistantSignIn()
}
