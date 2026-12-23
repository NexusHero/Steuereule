// What a guest sees in place of the owl: it needs an account.
import { ScrollView, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useBreakpoint, useTheme } from '@steuereule/ui'
import { AccountWallCard } from '../shared/AccountWallCard'
import { APP_NS } from '../../i18n/resources'
import { BackButton } from '../shared/BackButton'
import { OwlMark } from '../../marks/OwlMark'
import { useOwlEntrance } from '../../marks/useOwlEntrance'
import { makeStyles } from './OwlModeScreen.styles'
import type { OwlModeScreenProps } from './OwlModeScreen.types'

export function GuestOwlGate({ onDone = () => {}, onBack, onRegister, onLogin }: OwlModeScreenProps) {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const owl = useOwlEntrance()

  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="eulen-modus-screen">
      {onBack ? (
        <View style={styles.headerRow}>
          <BackButton accessibilityLabel={tr('eule.back')} onPress={onBack} />
        </View>
      ) : null}

      <View style={styles.hero} testID="eule-hero">
        <OwlMark variant="tinte" size={72} {...owl} />
        <View style={styles.heroCopy}>
          <Text style={styles.heroTitle} role="heading" aria-level={1}>
            {tr('eule.heroTitle')}
          </Text>
          <Text style={styles.help}>
            {tr('eule.heroBody')}
          </Text>
          <View style={styles.privacyBadge} testID="eule-privacy-badge">
            <Text style={styles.privacyBadgeText}>{tr('eule.guest.privacyBadge')}</Text>
          </View>
        </View>
      </View>

      <AccountWallCard variant="ai" title={tr('eule.guest.title')} body={tr('eule.guest.body')} style={styles.guestCard} testID="eule-guest-konto-wand">
          {onRegister ? (
            <Button onPress={onRegister} testID="eule-guest-register-btn">
              {tr('eule.guest.register')}
            </Button>
          ) : null}
          {onLogin ? (
            <Button variant="ghost" onPress={onLogin} testID="eule-guest-login-btn">
              {tr('eule.guest.login')}
            </Button>
          ) : null}
          <Button variant="ghost" onPress={onDone} testID="eule-guest-back-btn">
            {tr('eule.fertig')}
          </Button>
      </AccountWallCard>
    </ScrollView>
  )
}
