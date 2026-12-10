import { useEffect, useRef } from 'react'
import { Pressable, type StyleProp, type ViewStyle } from 'react-native'
import { useTheme } from '@steuereule/ui'
import { useTranslation } from 'react-i18next'
import { APP_NS } from '../../../i18n/resources'
import { readAloud, stopReadingAloud, useCanReadAloud, useSpeakingId } from '../../../lib/readAloud/readAloud'
import { speechChunks, speechText } from '../../../lib/readAloud/speechText'
import { useOwlVoice } from '../../../lib/readAloud/useOwlVoice'
import { StrokeIcon } from '../../../icons/StrokeIcon'

export interface ReadAloudButtonProps {
  readonly id: string
  readonly content: string
  readonly style?: StyleProp<ViewStyle>
}

/**
 * Under an answer: the owl's voice reads it aloud where the deployment has one, else the device's own voice; a
 * second press stops. Absent where there is neither. A symbol; its name and whether it is reading are in its label.
 */
export function ReadAloudButton({ id, content, style }: ReadAloudButtonProps) {
  const t = useTheme()
  const { t: tr, i18n } = useTranslation(APP_NS)
  const voice = useOwlVoice()
  const deviceCan = useCanReadAloud(i18n.language)
  const can = voice !== null || deviceCan
  const speaking = useSpeakingId() === id
  // An answer that leaves the screen (another conversation, another tab) stops talking.
  const speakingNow = useRef(speaking)
  speakingNow.current = speaking
  useEffect(() => () => {
    if (speakingNow.current) stopReadingAloud()
  }, [])
  if (!can) return null
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr(speaking ? 'advisor.chat.readAloudStopAria' : 'advisor.chat.readAloudAria')}
      onPress={() => (speaking ? stopReadingAloud() : readAloud(id, speechChunks(speechText(content, i18n.language)), i18n.language, { voice }))}
      style={style}
      testID="advisor-message-read-aloud"
    >
      <StrokeIcon name={speaking ? 'stop' : 'speaker'} size={16} color={speaking ? t.color.kiTinte : t.color.tinte2} />
    </Pressable>
  )
}
