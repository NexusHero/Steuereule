import { useState } from 'react'
import { ScrollView, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme, useBreakpoint, type UiTheme } from '@steuereule/ui'
import { useReminderUnsubscribeControllerUnsubscribe, type UnsubscribeResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { classifyApiFailure } from '../../net/apiFailure'

export interface UnsubscribeScreenProps {
  /** The token from the e-mail's link; it names one kind on one channel of one account. */
  readonly token: string | undefined
  /** To the reminders in the profile. */
  readonly onOpenProfile: () => void
}

/** What the page says once a kind is off. */
const DONE: Readonly<Record<UnsubscribeResponseDto['kind'], string>> = {
  'objection-deadline': 'erinnerungAbmelden.fertigEinspruch',
  'filing-deadline': 'erinnerungAbmelden.fertigAbgabe',
  'new-tax-office-reports': 'erinnerungAbmelden.fertigBelegabruf',
  'prepayment-due': 'erinnerungAbmelden.fertigVorauszahlung',
  'wage-tax-allowance-expiry': 'erinnerungAbmelden.fertigFreibetrag',
  'wage-tax-certificate': 'erinnerungAbmelden.fertigLohnsteuerbescheinigung',
}

type Stage = { readonly name: 'ask' } | { readonly name: 'done'; readonly kind: UnsubscribeResponseDto['kind'] } | { readonly name: 'invalid' }

/**
 * ADR-0118 §7: the page the unsubscribe link of a reminder e-mail opens. It needs no sign-in, and it turns the
 * reminder off only with the button, as a POST, so a mail scanner that opens the link unsubscribes no one.
 */
export function UnsubscribeScreen({ token, onOpenProfile }: UnsubscribeScreenProps) {
  const t = useTheme()
  const bp = useBreakpoint()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const mutation = useReminderUnsubscribeControllerUnsubscribe()
  const [stage, setStage] = useState<Stage>(token ? { name: 'ask' } : { name: 'invalid' })
  const [failed, setFailed] = useState(false)

  function confirm() {
    if (!token || mutation.isPending) return
    setFailed(false)
    mutation.mutate(
      { params: { token } },
      {
        onSuccess: (response) => setStage({ name: 'done', kind: response.data.kind }),
        onError: (error) => (classifyApiFailure(error).kind === 'validation' ? setStage({ name: 'invalid' }) : setFailed(true)),
      },
    )
  }

  const toProfile = (
    <Button variant="ghost" onPress={onOpenProfile} testID="erinnerung-abmelden-profil">
      {tr('erinnerungAbmelden.zumProfil')}
    </Button>
  )

  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <Text style={styles.heading} role="heading" aria-level={1}>
        {tr('erinnerungAbmelden.titel')}
      </Text>
      {stage.name === 'done' ? (
        <>
          <Text style={styles.body} testID="erinnerung-abmelden-fertig" accessibilityRole="alert">
            {tr(DONE[stage.kind])}
          </Text>
          {toProfile}
        </>
      ) : stage.name === 'invalid' ? (
        <>
          <View accessibilityRole="alert" testID="erinnerung-abmelden-ungueltig">
            <Text style={styles.body}>{tr('erinnerungAbmelden.ungueltig')}</Text>
          </View>
          {toProfile}
        </>
      ) : (
        <>
          <Text style={styles.body}>{tr('erinnerungAbmelden.frage')}</Text>
          {failed ? (
            <Text style={styles.error} testID="erinnerung-abmelden-fehler" accessibilityRole="alert">
              {tr('erinnerungAbmelden.fehler')}
            </Text>
          ) : null}
          <Button onPress={confirm} disabled={mutation.isPending} testID="erinnerung-abmelden-bestaetigen">
            {tr('erinnerungAbmelden.bestaetigen')}
          </Button>
        </>
      )}
    </ScrollView>
  )
}

function makeStyles(t: UiTheme) {
  return {
    screen: { ...t.layout.flow.narrow, justifyContent: 'center', gap: t.space.s3 } as ViewStyle,
    wideScreen: { ...t.layout.flow.wide, justifyContent: 'center', gap: t.space.s3 } as ViewStyle,
    heading: { ...t.type.title, color: t.color.tinte } as TextStyle,
    body: { ...t.type.body, color: t.color.tinte2 } as TextStyle,
    error: { ...t.type.small, color: t.color.fehler } as TextStyle,
  }
}
