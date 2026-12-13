import { Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Card, useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import published from './security-notices.json'

interface Notice {
  readonly id: string
  readonly de: string
  readonly en: string
}

/** Only approved, public release text ships in the bundle. No account data or remote content. */
export function SecurityNotices({ notices = published }: { readonly notices?: readonly Notice[] }) {
  const t = useTheme()
  const { i18n } = useTranslation(APP_NS)
  const language = i18n.language.startsWith('en') ? 'en' : 'de'
  return <>{notices.map(notice => (
    <Card key={notice.id}>
      <Text accessibilityRole="alert" style={{ ...t.type.small, color: t.color.tinte }}>{notice[language]}</Text>
    </Card>
  ))}</>
}
