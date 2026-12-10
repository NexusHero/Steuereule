import { ScrollView, View, Text, Pressable } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Card, Chip, TAB_ICON_PATHS, inkOnFunke, useTheme, type Breakpoint } from '@steuereule/ui'
import { TabIcon } from '../../icons/TabIcon'
import { Icon, type IconName } from '../../icons/Icon'
import { APP_NS } from '../../i18n/resources'
import { makeProfileStyles } from './styles'
import { ProfileAppearanceSection } from './ProfileAppearanceSection'
import { ProfileHapticsSection } from './ProfileHapticsSection'
import { ProfileBiometricSection } from './ProfileBiometricSection'
import { ProfileExpertModeSection } from './ProfileExpertModeSection'
import { ProfileDictationModelSection } from './ProfileDictationModelSection'
import { ProfileRemindersSection } from './ProfileRemindersSection'
import { ProfilePrefillSection } from './ProfilePrefillSection'
import { AssistantsListSection } from './AssistentenListSection'
import { DeviceListSection } from '../device/DeviceListSection'
import { SignOutSection } from './SignOutSection'
import { useAccountSession } from '../../auth/useAccountSession'
import type { OnboardingProfile } from '../onboarding/profileMapping'
import { LegalLinks } from '../legal/LegalLinks'
import { BetaNotice } from '../shared/BetaNotice'

interface ProfileViewProps {
  readonly profile: OnboardingProfile
  readonly onEdit: () => void
  readonly justSaved: boolean
  readonly bp: Breakpoint
  readonly onOpenPrivacy: () => void
  readonly onOpenSecurity: () => void
  readonly onOpenMasterData?: () => void
  readonly onSignedOut: () => void
}

export function ProfileView({ profile, onEdit, justSaved, bp, onOpenPrivacy, onOpenSecurity, onOpenMasterData, onSignedOut }: ProfileViewProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeProfileStyles(t)
  const { state: sessionState } = useAccountSession()
  const fullName = `${profile.firstName} ${profile.lastName}`.trim()
  const initialSource = profile.firstName.trim() || profile.lastName.trim()
  const initial = initialSource ? initialSource[0]?.toUpperCase() : null
  const links: readonly { readonly testID: string; readonly icon: IconName; readonly label: string; readonly onPress: () => void }[] = [
    ...(onOpenMasterData ? [{ testID: 'profil-stammdaten', icon: 'form' as const, label: tr('stammdaten.rowLabel'), onPress: onOpenMasterData }] : []),
    { testID: 'profil-datenschutz', icon: 'shield', label: tr('profil.deineDaten.rowLabel'), onPress: onOpenPrivacy },
    { testID: 'profil-sicherheit', icon: 'lock', label: tr('profil.sicherheit.rowLabel'), onPress: onOpenSecurity },
  ]

  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <Text style={styles.heading} accessibilityRole="header">{tr('profil.heading')}</Text>

      <Card style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <View style={styles.avatar}>
            {initial !== null ? <Text style={styles.avatarText}>{initial}</Text> : <TabIcon path={TAB_ICON_PATHS.profil} color={inkOnFunke(t)} />}
          </View>
          <View style={styles.summaryTextCol}>
            <Text style={styles.name} testID="profil-name">{fullName || tr('profil.namePlaceholder')}</Text>
            <Text style={styles.idLine} testID="profil-steuerid">{profile.steuerId ? profile.steuerId : tr('profil.emptyNote')}</Text>
          </View>
          <Chip onPress={onEdit} testID="profil-bearbeiten">{tr('profil.edit')}</Chip>
        </View>
      </Card>

      {justSaved ? (
        <Text style={styles.savedNotice} accessibilityLiveRegion="polite" testID="profil-gespeichert">
          {tr('profil.savedNotice')}
        </Text>
      ) : null}

      <Text style={styles.groupHeading} accessibilityRole="header">{tr('profil.gruppe.daten')}</Text>
      <Card style={styles.linkCard}>
        {links.map(({ testID, icon, label, onPress }, index) => (
          <Pressable key={testID} accessibilityRole="button" onPress={onPress} style={[styles.datenRow, index > 0 ? styles.datenRowDivider : null]} testID={testID}>
            <Icon name={icon} />
            <Text style={styles.datenRowLabel}>{label}</Text>
            <Text style={styles.datenRowArrow} aria-hidden={true}>→</Text>
          </Pressable>
        ))}
      </Card>

      <Text style={styles.groupHeading} accessibilityRole="header">{tr('profil.gruppe.app')}</Text>
      <ProfileAppearanceSection />
      <ProfileHapticsSection />
      <ProfileBiometricSection />
      <ProfileExpertModeSection />
      <ProfileDictationModelSection />

      {sessionState.status === 'signed-out' ? (
        // NR-18: a guest has no assistants and no devices to list; say that an account is needed instead of an
        // empty list with a "Verbinden" that can only fail.
        <Card style={styles.datenCard} testID="profil-konto-noetig">
          <Text style={{ ...t.type.body, color: t.color.tinte2, padding: t.space.s3 }}>{tr('apiFehler.accountRequired')}</Text>
        </Card>
      ) : (
        <>
          <Text style={styles.groupHeading} accessibilityRole="header">{tr('profil.gruppe.finanzamt')}</Text>
          <ProfileRemindersSection />
          <ProfilePrefillSection />
          <Text style={styles.groupHeading} accessibilityRole="header">{tr('profil.gruppe.zugriff')}</Text>
          <AssistantsListSection />
          <DeviceListSection onCurrentSessionRevoked={onSignedOut} />
          <SignOutSection onSignedOut={onSignedOut} />
        </>
      )}

      <BetaNotice />
      <LegalLinks />
    </ScrollView>
  )
}
