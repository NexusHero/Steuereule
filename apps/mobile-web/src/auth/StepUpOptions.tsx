import { useEffect, useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Feld, Input, useTheme } from '@steuereule/ui'
import { APP_NS } from '../i18n/resources'
import { useAuthClient, useOptionalAuthClient } from './AuthClientProvider'
import { authErrorKey, type AuthErrorLike } from './authErrors'
import { useSocialSignIn, type SocialProvider } from './useSocialSignIn'
import { useTwoFactor } from './useTwoFactor'
import { abandonSessionHold, completeSessionHold, holdSessionForReSignIn, useAccountSession } from './useAccountSession'

/** How this account can prove it is its owner again (WEB-50): a password, a passkey, a provider sign-in. */
export interface StepUpMethods {
  readonly password: boolean
  readonly passkey: boolean
  readonly providers: readonly SocialProvider[]
}

interface StepUpMethodsClientSurface {
  $fetch: <T>(path: string, opts: { method: 'GET' }) => Promise<{ data?: T | null; error: AuthErrorLike | null }>
  signIn: { passkey: () => Promise<{ data?: unknown; error: AuthErrorLike | null }> }
}

const PROVIDERS: readonly SocialProvider[] = ['google', 'apple']

/**
 * Reads the account's sign-in methods. When the lookup fails, it assumes a password, so the dialog still offers
 * the way most accounts have.
 */
export function useStepUpMethods(): StepUpMethods | null {
  const client = useOptionalAuthClient() as unknown as StepUpMethodsClientSurface | null
  const [methods, setMethods] = useState<StepUpMethods | null>(null)
  useEffect(() => {
    let alive = true
    if (client === null) {
      setMethods({ password: true, passkey: false, providers: [] })
      return
    }
    void (async () => {
      try {
        const [accounts, passkeys] = await Promise.all([
          client.$fetch<{ providerId: string }[]>('/list-accounts', { method: 'GET' }),
          client.$fetch<unknown[]>('/passkey/list-user-passkeys', { method: 'GET' }),
        ])
        const providerIds = Array.isArray(accounts.data) ? accounts.data.map((account) => account.providerId) : null
        const linked = PROVIDERS.filter(provider => providerIds?.includes(provider))
        const session = linked.length ? await client.$fetch<{ user: { providerRetired?: boolean } }>('/get-session', { method: 'GET' }) : null
        if (!alive) return
        setMethods({
          password: providerIds === null || providerIds.includes('credential'),
          passkey: Array.isArray(passkeys.data) && passkeys.data.length > 0,
          providers: session?.data?.user?.providerRetired ? [] : linked,
        })
      } catch {
        if (alive) setMethods({ password: true, passkey: false, providers: [] })
      }
    })()
    return () => {
      alive = false
    }
  }, [client])
  return methods
}

export function useAccountKind(): 'password' | 'provider' | 'passkey' | null {
  const client = useOptionalAuthClient() as unknown as StepUpMethodsClientSurface | null
  const [kind, setKind] = useState<'password' | 'provider' | 'passkey' | null>(null)
  useEffect(() => {
    let alive = true
    if (client === null) return
    void client.$fetch<{ providerId: string }[]>('/list-accounts', { method: 'GET' }).then(({ data }) => {
      if (!alive) return
      if (!Array.isArray(data) || data.some(a => a.providerId === 'credential')) setKind('password')
      else setKind(data.length ? 'provider' : 'passkey')
    }).catch(() => { if (alive) setKind('password') })
    return () => { alive = false }
  }, [client])
  return kind
}

/** Preserve the password form when account lookup fails (WEB-8). */
export function useHasPassword(): boolean | null {
  const kind = useAccountKind()
  return kind === null ? null : kind === 'password'
}

export interface PasswordlessStepUpOptionsProps {
  readonly methods: StepUpMethods | null
  /** Called once the passkey confirmed it: the session is fresh now, the caller retries its action. */
  readonly onConfirmed: () => void
  readonly testID?: string
}

/**
 * The step-up for an account without a password, or for one that prefers its passkey (WEB-50, MCP-11): a passkey
 * sign-in or a sign-in with the provider, in place and without signing out. Either yields a fresh session, which
 * the step-up rule accepts. The provider sign-in leaves the page and comes back to it; the action is tapped again.
 */
export function PasswordlessStepUpOptions({ methods, onConfirmed, testID = 'stepup-ohne-passwort' }: PasswordlessStepUpOptionsProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const client = useOptionalAuthClient() as unknown as StepUpMethodsClientSurface | null
  const social = useSocialSignIn()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (methods === null || (!methods.passkey && methods.providers.length === 0)) return null

  async function withPasskey() {
    setError(null)
    setBusy(true)
    try {
      if (client === null) return
      const { error: failed } = await client.signIn.passkey()
      if (failed) {
        setError(tr('stepUp.passkeyFailed'))
        return
      }
      onConfirmed()
    } catch {
      setError(tr('stepUp.passkeyFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function withProvider(provider: SocialProvider) {
    setError(null)
    const returnTo = typeof window !== 'undefined' ? window.location.href : undefined
    const failed = await social.signIn(provider, returnTo)
    if (failed !== null) setError(failed)
  }

  return (
    <View style={{ gap: t.space.s2, marginTop: t.space.s3 }} testID={testID}>
      <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr(methods.password ? 'stepUp.orWithout' : 'stepUp.without')}</Text>
      {methods.passkey ? (
        <Button variant="ghost" disabled={busy} onPress={() => void withPasskey()} testID={`${testID}-passkey`}>
          {tr('stepUp.withPasskey')}
        </Button>
      ) : null}
      {methods.providers.map((provider) => (
        <Button key={provider} variant="ghost" disabled={social.isSubmitting} onPress={() => void withProvider(provider)} testID={`${testID}-${provider}`}>
          {tr(`stepUp.withProvider.${provider}`)}
        </Button>
      ))}
      {error !== null ? (
        <Text style={{ ...t.type.small, color: t.color.fehler }} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  )
}

interface ReSignInClientSurface {
  $fetch: <T>(path: string, opts: { method: 'GET' }) => Promise<{ data?: T | null; error: AuthErrorLike | null }>
  signIn: { email: (input: { email: string; password: string }) => Promise<{ data?: unknown; error: AuthErrorLike | null }> }
}

function isTwoFactorChallenge(data: unknown): boolean {
  return typeof data === 'object' && data !== null && (data as { twoFactorRedirect?: unknown }).twoFactorRedirect === true
}

export interface SecondFactorReSignInProps {
  /** The password the user just entered, which `/verify-password` refused for want of the second factor. */
  readonly password: string
  /** Called once the new sign-in completed: the session is fresh now, the caller retries its action. */
  readonly onConfirmed: () => void
  readonly testID?: string
}

/**
 * The step-up for an account with 2FA (review of PR #617): `/verify-password` refuses it with
 * `SECOND_FACTOR_REQUIRED`, because a password alone is not its proof. It signs in again in place, like an account
 * without a password (WEB-50): the password, then the code from the authenticator app (or a backup code). The new
 * session is fresh, which the step-up rule accepts. On a device the account trusts, better-auth skips the code
 * and the sign-in alone yields the fresh session.
 *
 * Between the password and the code the browser has no session (the challenge replaces the cookie). The session
 * the person had is held from the password until the new session has been read (`holdSessionForReSignIn`), so the
 * app neither takes them to the sign-in nor rebuilds the screen under the retried action. Leaving the dialog before
 * the code ends the hold: whoever gives up mid-way is signed out, and sees it.
 */
export function SecondFactorReSignIn({ password, onConfirmed, testID = 'stepup-zweiter-faktor' }: SecondFactorReSignInProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const client = useAuthClient() as unknown as ReSignInClientSurface
  const twoFactor = useTwoFactor()
  const { state: sessionState, retry: readSession } = useAccountSession()
  const [challenged, setChallenged] = useState(false)
  const [code, setCode] = useState('')
  const [useBackupCode, setUseBackupCode] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => abandonSessionHold, [])

  /** The new session is there: the hold ends once it has been read, and the action is retried now. */
  function completed() {
    completeSessionHold()
    void readSession()
    onConfirmed()
  }

  async function signInAgain() {
    setError('')
    setBusy(true)
    try {
      // Read before signing in: the sign-in replaces this session's cookie with the 2FA challenge.
      const session = await client.$fetch<{ user?: { email?: string } }>('/get-session', { method: 'GET' })
      const email = session.data?.user?.email
      if (email === undefined) return setError(tr('auth.errGeneric'))
      if (sessionState.status === 'signed-in') holdSessionForReSignIn(sessionState.session)
      const { data, error: failed } = await client.signIn.email({ email, password })
      if (failed || !data) {
        // A refused sign-in leaves the session as it was.
        abandonSessionHold()
        return setError(tr(`auth.${authErrorKey(failed)}`))
      }
      if (isTwoFactorChallenge(data)) return setChallenged(true)
      completed()
    } catch {
      abandonSessionHold()
      setError(tr('auth.errGeneric'))
    } finally {
      setBusy(false)
    }
  }

  async function submitCode() {
    if (code === '') return
    setError('')
    setBusy(true)
    const failed = useBackupCode ? await twoFactor.verifyBackupCode(code.trim()) : await twoFactor.verifyTotp(code)
    setBusy(false)
    if (failed !== null) return setError(failed)
    completed()
  }

  if (!challenged) {
    return (
      <View style={{ gap: t.space.s2 }} testID={testID}>
        <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr('stepUp.secondFactor.body')}</Text>
        <Button onPress={() => void signInAgain()} disabled={busy} testID={`${testID}-anmelden`}>
          {tr('stepUp.secondFactor.start')}
        </Button>
        {error !== '' ? (
          <Text style={{ ...t.type.small, color: t.color.fehler }} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </View>
    )
  }

  return (
    <View style={{ gap: t.space.s2 }} testID={`${testID}-code`}>
      <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{useBackupCode ? tr('login.twoFactor.backupBody') : tr('stepUp.secondFactor.codeBody')}</Text>
      <Feld label={useBackupCode ? tr('login.twoFactor.backupLabel') : tr('login.twoFactor.codeLabel')} error={error}>
        <Input
          type={useBackupCode ? 'text' : 'numeric'}
          value={code}
          onChange={setCode}
          autoComplete="one-time-code"
          onSubmit={() => void submitCode()}
          accessibilityLabel={useBackupCode ? tr('login.twoFactor.backupLabel') : tr('login.twoFactor.codeLabel')}
          testID={`${testID}-eingabe`}
        />
      </Feld>
      <Button onPress={() => void submitCode()} disabled={busy || code === ''} testID={`${testID}-bestaetigen`}>
        {tr('login.twoFactor.submit')}
      </Button>
      <Button
        variant="ghost"
        onPress={() => {
          setUseBackupCode((v) => !v)
          setCode('')
          setError('')
        }}
        testID={`${testID}-modus`}
      >
        {useBackupCode ? tr('login.twoFactor.useApp') : tr('login.twoFactor.useBackup')}
      </Button>
    </View>
  )
}

export interface StepUpChoicesProps {
  /** The password field and its button; shown unless the account has no password. */
  readonly children: ReactNode
  readonly onConfirmed: () => void
  readonly testID?: string
  /**
   * Set once `/verify-password` answered `SECOND_FACTOR_REQUIRED` for this password: the password field gives way
   * to signing in again with the second factor (passkey and provider stay offered).
   */
  readonly secondFactorPassword?: string | undefined
}

/** The whole step-up: the password where the account has one, and the passkey or provider otherwise or besides. */
export function StepUpChoices({ children, onConfirmed, testID, secondFactorPassword }: StepUpChoicesProps) {
  const methods = useStepUpMethods()
  return (
    <>
      {secondFactorPassword !== undefined ? (
        <SecondFactorReSignIn password={secondFactorPassword} onConfirmed={onConfirmed} testID={`${testID ?? 'stepup'}-zweiter-faktor`} />
      ) : methods === null || methods.password ? (
        children
      ) : null}
      {methods !== null && (methods.passkey || methods.providers.length > 0) ? (
        <PasswordlessStepUpOptions methods={methods} onConfirmed={onConfirmed} {...(testID !== undefined ? { testID } : {})} />
      ) : null}
    </>
  )
}
