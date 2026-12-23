import { useTranslation } from 'react-i18next'
import { APP_NS } from './resources'

export type Tr = ReturnType<typeof useTranslation<typeof APP_NS>>['t']
