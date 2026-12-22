import { useEffect, useState } from 'react'
import { View, Image, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'

type Preview = { uri: string; aspectRatio: number; marked: boolean; overlay?: {top:string;height:string} | undefined }
export function SourcePage({ file, page, line }: { file: File; page: number; line?: string | undefined }) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const [preview, setPreview] = useState<Preview | null>(null)
  useEffect(() => {
    let active = true
    if (file.type === 'application/pdf') {
      void import('../../lib/documentOcr').then(module => module.renderSourcePage(file, page, line))
        .then(result => { if (active) setPreview(result) }).catch(() => { /* Keep the original text accessible. */ })
    }
    return () => { active = false }
  }, [file, page, line])
  const style = { ...theme.type.body, color: theme.color.tinte }
  return <View>
    <Text style={style}>{file.name} · {t('paperComparison.page', { page })}</Text>
    {line ? <Text testID="source-quote" selectable style={{ ...style, fontWeight: '700' }}>{line}</Text> :
      <Text style={style}>{t('reconcile.pageOnly')}</Text>}
    {preview && <View><Image accessibilityLabel={line ?? file.name} source={{ uri: preview.uri }} style={{ width: '100%', aspectRatio: preview.aspectRatio }} />
      {preview.overlay && <View pointerEvents="none" style={{position:'absolute',left:0,right:0,top:preview.overlay.top as `${number}%`,height:preview.overlay.height as `${number}%`,backgroundColor:'rgba(255,201,0,0.38)'}} />}
    </View>}
  </View>
}
