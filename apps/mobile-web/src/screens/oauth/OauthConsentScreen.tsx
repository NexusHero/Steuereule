import { apiFetch } from '../../net/apiFetch'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Linking, ScrollView, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, Feld, Input, useTheme, type UiTheme } from '@steuereule/ui'
import { ApiError, useAssistantsControllerGetClientInfo, getApiClientBaseUrl } from '@steuereule/api-client'
import { apiFailureMessage } from '../../net/apiFailure'
import { APP_NS } from '../../i18n/resources'
import { SECOND_FACTOR_REQUIRED_CODE, STEP_UP_REQUIRED_CODE } from '../../auth/useStepUp'
import { StepUpChoices } from '../../auth/StepUpOptions'
import { consentDestinations } from './consentDestination'
import { StrokeIcon } from '../../icons/StrokeIcon'

/** The consent redirects to the assistant's address: the browser follows it, the app hands it to the system. */
function leaveToUrl(url: string): void {
  if (globalThis.location !== undefined) globalThis.location.assign(url)
  else void Linking.openURL(url)
}

/** The origin the consent request names (the CSRF check): the page's own in a browser, the API's in the app, which has no page. */
function requestOrigin(): string {
  return globalThis.location?.origin ?? getApiClientBaseUrl()
}

export interface OauthConsentScreenProps {
  readonly clientId?: string | undefined
  readonly scope?: string | undefined
  readonly oauthQuery?: string | undefined
  readonly onNavigate?: ((url: string) => void) | undefined
}

export function OauthConsentScreen({
  clientId: propClientId,
  scope: propScope,
  oauthQuery: propOauthQuery,
  onNavigate = leaveToUrl,
}: OauthConsentScreenProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)

  const [params, setParams] = useState({
    clientId: propClientId ?? '',
    scope: propScope ?? '',
    oauthQuery: propOauthQuery ?? '',
  })

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location) {
      const search = new URLSearchParams(window.location.search)
      const qClientId = search.get('client_id') ?? ''
      const qScope = search.get('scope') ?? ''
      const fullQuery = window.location.search.startsWith('?')
        ? window.location.search.slice(1)
        : window.location.search

      setParams({
        clientId: propClientId || qClientId,
        scope: propScope || qScope,
        oauthQuery: propOauthQuery || fullQuery,
      })
    }
  }, [propClientId, propScope, propOauthQuery])

  const clientInfoQuery = useAssistantsControllerGetClientInfo(
    { clientId: params.clientId },
    { query: { enabled: Boolean(params.clientId) } },
  )

  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  // Approving an assistant on an older session needs the password again (ADR-0106 D2); an account with 2FA signs
  // in again with its second factor instead (`secondFactor`).
  const [stepUp, setStepUp] = useState<{ readonly error: string; readonly secondFactor?: true } | null>(null)
  const [password, setPassword] = useState('')

  // Only a looked-up client is named; the client_id of the URL is no name to show in bold (MCP-17).
  const clientInfo = clientInfoQuery.data?.data ?? null
  const clientKnown = clientInfo !== null
  const clientName = clientInfo?.name ?? tr('oauthConsent.clientUnknown')
  const lookupDestination = () => {
    // Without a client to look up (no client_id), there is nothing to check either: approving stays off.
    const absent = !clientKnown && !clientInfoQuery.isLoading && !clientInfoQuery.isFetching && !clientInfoQuery.isError

    // The name is the assistant's own claim; where the approval leads is what it registered (see consentDestination).
    const targets = clientInfoQuery.data
      ? consentDestinations(clientInfoQuery.data.data.redirectTargets ?? [], params.oauthQuery)
      : []
    return { noClientToCheck: absent, destinations: targets }
  }
  const { noClientToCheck, destinations } = lookupDestination()
  // While the lookup runs the destination is not on the screen yet, so approving waits for it: a slow
  // lookup must not let the user approve before seeing where the access goes.
  const lookingUpClient = clientInfoQuery.isFetching && clientInfoQuery.data === undefined
  // MCP-17 (here only the part in this file): a lookup that failed leaves "Erlauben" off — the user would
  // approve without seeing where the access goes.
  const lookupFailed = clientInfoQuery.isError
  // The destination is named once the lookup answered: with the client, or with "no such client" (404, so the
  // address is indeed unknown), or when there is no client to look up. A running lookup, or one that could not
  // reach the server, says nothing about it: „eine unbekannte Adresse“ would make the assistant look suspicious
  // when the app only could not check it (the error box says that).
  const clientMissing = clientInfoQuery.error instanceof ApiError && clientInfoQuery.error.status === 404
  const destinationKnown = clientInfoQuery.data !== undefined || clientMissing || noClientToCheck
  const destinationLabel = (destination: string): string => {
    if (destination === 'localhost') return tr('oauthConsent.destinationDevice')
    if (destination.endsWith('://')) return tr('oauthConsent.destinationApp', { scheme: destination })
    return destination
  }

  const scopes = params.scope ? params.scope.split(' ').filter(Boolean) : []

  async function handleDecision(accept: boolean) {
    if (submitting) return
    setSubmitting(true)
    setErrorMessage(null)

    try {
      const baseUrl = getApiClientBaseUrl()
      const response = await apiFetch(`${baseUrl}/api/auth/oauth2/consent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: requestOrigin(),
        },
        credentials: 'include',
        body: JSON.stringify({
          accept,
          oauth_query: params.oauthQuery,
        }),
      })

      if (response.status === 403 && accept) {
        const body = (await response.json().catch(() => ({}))) as { code?: string }
        if (body.code === STEP_UP_REQUIRED_CODE) {
          setStepUp({ error: '' })
          setSubmitting(false)
          return
        }
      }
      if (!response.ok) {
        // NR-13: the signed query lapses after 10 minutes (400), the session may have ended (401), or the
        // server throttles (429) — each says what to do instead of "Fehler bei der Autorisierung".
        const refusal = new ApiError(response.status, await response.json().catch(() => null), response.headers)
        setErrorMessage(
          apiFailureMessage(refusal, tr, {
            validation: tr('oauthConsent.expired'),
            'not-found': tr('oauthConsent.expired'),
            'account-required': tr('apiFehler.sessionExpired'),
            forbidden: tr('oauthConsent.error'),
            server: tr('oauthConsent.error'),
            unknown: tr('oauthConsent.error'),
          }),
        )
        setSubmitting(false)
        return
      }

      const data = (await response.json()) as { redirect?: boolean; url?: string }
      if (data.url) {
        onNavigate(data.url)
      } else {
        throw new Error('Missing redirect URL in consent response')
      }
    } catch {
      setErrorMessage(tr('oauthConsent.error'))
      setSubmitting(false)
    }
  }

  async function confirmPassword() {
    if (submitting || !password) return
    setSubmitting(true)
    try {
      const response = await apiFetch(`${getApiClientBaseUrl()}/api/auth/verify-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: requestOrigin(),
        },
        credentials: 'include',
        body: JSON.stringify({ password }),
      })
      if (!response.ok) {
        const code = ((await response.json().catch(() => null)) as { code?: unknown } | null)?.code
        setStepUp(code === SECOND_FACTOR_REQUIRED_CODE ? { error: '', secondFactor: true } : { error: tr('oauthConsent.stepUpWrong') })
        setSubmitting(false)
        return
      }
    } catch {
      setStepUp({ error: tr('oauthConsent.error') })
      setSubmitting(false)
      return
    }
    setPassword('')
    setStepUp(null)
    setSubmitting(false)
    await handleDecision(true)
  }

  const renderDestination = () => {
    return (
      <>
        <View style={styles.clientBox}>
          <Text style={styles.clientHeading}>
            <Text style={styles.boldText}>{clientName}</Text> {tr('oauthConsent.requestNotice')}
          </Text>
          {destinationKnown ? (
            <Text style={styles.clientHeading} testID="oauth-destination">
              {tr('oauthConsent.destinationLabel')}{' '}
              <Text style={styles.boldText}>
                {destinations.length > 0 ? destinations.map(destinationLabel).join(', ') : tr('oauthConsent.destinationUnknown')}
              </Text>
            </Text>
          ) : null}
        </View>
      </>
    )
  }
  const renderStepUp = () => {
    return (
      stepUp ? (
        <View style={styles.section} testID="oauth-stepup">
          <Text style={styles.sectionHeading}>{tr('oauthConsent.stepUpTitle')}</Text>
          <Text style={styles.help}>{tr('oauthConsent.stepUpBody')}</Text>
          {/* MCP-11: an account without a password confirms with its passkey or provider, without signing out. */}
          <StepUpChoices
            testID="oauth-stepup-ohne-passwort"
            secondFactorPassword={stepUp.secondFactor === true ? password : undefined}
            onConfirmed={() => {
              setStepUp(null)
              setPassword('')
              void handleDecision(true)
            }}
          >
            <Feld label={tr('oauthConsent.stepUpPassword')} error={stepUp.error}>
              <Input type="password" value={password} onChange={setPassword} placeholder="••••••••" autoComplete="current-password" testID="oauth-stepup-passwort" onSubmit={() => void confirmPassword()} />
            </Feld>
            <Button variant="primaer" disabled={submitting || !password} onPress={() => void confirmPassword()} testID="oauth-stepup-bestaetigen">
              {submitting ? tr('oauthConsent.processing') : tr('oauthConsent.stepUpConfirm')}
            </Button>
          </StepUpChoices>
        </View>
      ) : null
    )
  }
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card style={styles.card}>
        <Text style={styles.title}>{tr('oauthConsent.title')}</Text>

        {lookingUpClient ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={t.color.tinte} />
            <Text style={styles.help}>{tr('oauthConsent.loading')}</Text>
          </View>
        ) : null}

        {renderDestination()}

        <View style={styles.warningBox}>
          <Text style={styles.warningHeading}>{tr('oauthConsent.unverifiedHeading')}</Text>
          <Text style={styles.warningBody}>{tr('oauthConsent.unverifiedNotice')}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionHeading}>{tr('oauthConsent.scopesHeading')}</Text>
          <View style={styles.scopeList}>
            {scopes.includes('steuerdaten:read') ? (
              <ScopeItem style={styles.scopeItem}>{tr('oauthConsent.scopeSteuerdatenRead')}</ScopeItem>
            ) : null}
            {scopes.includes('steuerdaten:write') ? (
              <ScopeItem style={styles.scopeItem}>{tr('oauthConsent.scopeSteuerdatenWrite')}</ScopeItem>
            ) : null}
            {scopes.includes('belege:write') ? (
              <ScopeItem style={styles.scopeItem}>{tr('oauthConsent.scopeBelegeWrite')}</ScopeItem>
            ) : null}
            {scopes.includes('zahllink:read') ? (
              <ScopeItem style={styles.scopeItem}>{tr('oauthConsent.scopeZahllinkRead')}</ScopeItem>
            ) : null}
            {scopes.includes('offline_access') ? (
              <ScopeItem style={styles.scopeItem}>{tr('oauthConsent.scopeOfflineAccess')}</ScopeItem>
            ) : null}
            {scopes.includes('zahllink:write') ? (
              <ScopeItem style={styles.scopeItem}>{tr('oauthConsent.scopeZahllinkWrite')}</ScopeItem>
            ) : null}
            {scopes.filter((scope) => scope !== 'openid').length === 0 ? (
              <Text style={styles.scopeItem} testID="oauth-keine-rechte">{tr('oauthConsent.scopeNone')}</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.warningBox}>
          <Text style={styles.warningHeading}>{tr('oauthConsent.drittlandHeading')}</Text>
          <Text style={styles.warningBody}>{tr('oauthConsent.drittlandNotice')}</Text>
        </View>

        {lookupFailed ? (
          <View style={styles.section} testID="oauth-lookup-fehler">
            <Text style={styles.errorText} accessibilityRole="alert" testID="oauth-client-unbekannt">
              {tr('oauthConsent.lookupFailed')}
            </Text>
            <Button variant="ghost" onPress={() => void clientInfoQuery.refetch()} testID="oauth-lookup-erneut">
              {tr('apiFehler.retry')}
            </Button>
          </View>
        ) : null}
        {noClientToCheck ? (
          <Text style={styles.errorText} accessibilityRole="alert" testID="oauth-client-unbekannt">
            {tr('oauthConsent.clientLookupFailed')}
          </Text>
        ) : null}

        {errorMessage ? (
          <Text style={styles.errorText} accessibilityRole="alert">
            {errorMessage}
          </Text>
        ) : null}

        {renderStepUp()}

        <View style={styles.actionRow}>
          <Button
            variant="primaer"
            disabled={submitting || lookingUpClient || lookupFailed || !clientKnown}
            onPress={() => void handleDecision(true)}
            style={styles.actionBtn}
            testID="oauth-erlauben"
          >
            {submitting ? tr('oauthConsent.processing') : tr('oauthConsent.allow')}
          </Button>

          <Button
            variant="ghost"
            disabled={submitting}
            onPress={() => void handleDecision(false)}
            style={styles.actionBtn}
            testID="oauth-ablehnen"
          >
            {tr('oauthConsent.deny')}
          </Button>
        </View>
      </Card>
    </ScrollView>
  )
}

function makeStyles(t: UiTheme) {
  const container: ViewStyle = {
    flexGrow: 1,
    padding: t.space.s4,
    justifyContent: 'center',
    alignItems: 'center',
  }
  const card: ViewStyle = {
    maxWidth: 540,
    width: '100%',
    padding: t.space.s5,
    gap: t.space.s4,
  }
  const title: TextStyle = {
    ...t.type.subhead,
    color: t.color.tinte,
  }
  const loadingRow: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.space.s2,
  }
  const help: TextStyle = {
    ...t.type.small,
    color: t.color.tinte2,
  }
  const clientBox: ViewStyle = {
    backgroundColor: t.color.karte,
    padding: t.space.s3,
    borderWidth: 1,
    borderColor: t.color.linieWeich,
    borderRadius: 8,
  }
  const clientHeading: TextStyle = {
    ...t.type.body,
    color: t.color.tinte,
    lineHeight: 22,
  }
  const boldText: TextStyle = {
    fontWeight: t.weight.schwer,
    color: t.color.tinte,
  }
  const section: ViewStyle = {
    gap: t.space.s2,
  }
  const sectionHeading: TextStyle = {
    ...t.type.button,
    color: t.color.tinte,
  }
  const scopeList: ViewStyle = {
    gap: t.space.s1,
  }
  const scopeItem: TextStyle = {
    ...t.type.small,
    color: t.color.tinte,
    lineHeight: 20,
  }
  const warningBox: ViewStyle = {
    backgroundColor: t.color.funkeWeich,
    padding: t.space.s3,
    borderLeftWidth: 4,
    borderLeftColor: t.color.funke,
    gap: t.space.s1,
  }
  const warningHeading: TextStyle = {
    ...t.type.labelStrong,
    color: t.color.tinte,
  }
  const warningBody: TextStyle = {
    ...t.type.small,
    color: t.color.tinte,
    lineHeight: 18,
  }
  const errorText: TextStyle = {
    ...t.type.small,
    color: t.color.fehler,
  }
  const actionRow: ViewStyle = {
    flexDirection: 'column',
    gap: t.space.s2,
    marginTop: t.space.s2,
  }
  const actionBtn: ViewStyle = {
    width: '100%',
  }

  return {
    container,
    card,
    title,
    loadingRow,
    help,
    clientBox,
    clientHeading,
    boldText,
    section,
    sectionHeading,
    scopeList,
    scopeItem,
    warningBox,
    warningHeading,
    warningBody,
    errorText,
    actionRow,
    actionBtn,
  }
}

/** One granted permission: a check, then what it allows. */
function ScopeItem({ style, children }: { readonly style: TextStyle; readonly children: string }) {
  const t = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t.space.s2 }}>
      <StrokeIcon name="check" size={16} strokeWidth={2.5} color={typeof style.color === 'string' ? style.color : t.color.tinte} />
      <Text style={[style, { flex: 1 }]}>{children}</Text>
    </View>
  )
}
