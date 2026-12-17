import { useState } from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Chip, useTheme } from '@steuereule/ui'
import { RELIGION_KEYS } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'

/** The religions nearly everyone picks; the smaller communities (Kultussteuer, Freireligiöse) fold out. */
const COMMON_RELIGIONS = ['VD', 'EV', 'RK'] as const

/**
 * The Religion am 31.12. without a wall of fifteen chips (#682): the three common answers, then „Andere“,
 * which folds out the rest. A stored answer from the rest keeps the list open, so it is always visible.
 */
export function ReligionPicker({ value, onPick, testIDPrefix, focusFirst = false }: { readonly focusFirst?: boolean; readonly value: string | null; readonly onPick: (key: (typeof RELIGION_KEYS)[number]) => void; readonly testIDPrefix: string }) {
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const isCommon = (key: string) => (COMMON_RELIGIONS as readonly string[]).includes(key)
  const [othersOpen, setOthersOpen] = useState(value !== null && !isCommon(value))
  const others = RELIGION_KEYS.filter((key) => !isCommon(key))
  const showOthers = othersOpen || (value !== null && !isCommon(value))
  return (
    <View style={{ gap: theme.space.s2, marginTop: theme.space.s2 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s2 }}>
        {RELIGION_KEYS.filter(isCommon).map((key, index) => (
          <Chip key={key} autoFocus={focusFirst && index === 0} active={value === key} onPress={() => onPick(key)} testID={`${testIDPrefix}-religion-${key}`}>
            {t(`stammdaten.religionen.${key}`)}
          </Chip>
        ))}
        <Chip
          active={value !== null && !isCommon(value)}
          onPress={() => setOthersOpen((open) => !open)}
          testID={`${testIDPrefix}-religion-andere`}
        >
          {t('stammdaten.religionAndere')}
        </Chip>
      </View>
      {showOthers ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s2 }} testID={`${testIDPrefix}-religion-andere-liste`}>
          {others.map((key) => (
            <Chip key={key} active={value === key} onPress={() => onPick(key)} testID={`${testIDPrefix}-religion-${key}`}>
              {t(`stammdaten.religionen.${key}`)}
            </Chip>
          ))}
        </View>
      ) : null}
    </View>
  )
}
