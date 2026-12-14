import { isSupportedIncomeTaxYear } from '@steuereule/core'

export function canPreview(year: number, answers: Readonly<Record<string, string | undefined>> | null) {
  return answers?.job === 'Angestellt' && answers.ausland === 'Nein' && answers.kinder === 'Nein' &&
    answers.familienstand === 'Ledig' && isSupportedIncomeTaxYear(year)
}
