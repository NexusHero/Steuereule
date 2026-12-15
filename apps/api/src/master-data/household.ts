import { MASTER_DATA_FIELDS, type MasterDataRecord } from './master-data.repository.js'

export function emptyMasterData(): MasterDataRecord {
  const values = Object.fromEntries(MASTER_DATA_FIELDS.map((field) => [field, null])) as Pick<MasterDataRecord, (typeof MASTER_DATA_FIELDS)[number]>
  return { ...values, religionEinwilligungAm: null }
}

/** Interview Familienstand → master data value; „Geschieden oder getrennt“ is two values there, so it is left to the user. */
const MARITAL_STATUS_FROM_INTERVIEW: Readonly<Record<string, 'ledig' | 'verheiratet' | 'verwitwet'>> = {
  Ledig: 'ledig',
  Verheiratet: 'verheiratet',
  Verwitwet: 'verwitwet',
}

export function interviewMaritalStatus(answer: string | undefined) {
  return answer && Object.hasOwn(MARITAL_STATUS_FROM_INTERVIEW, answer) ? MARITAL_STATUS_FROM_INTERVIEW[answer] : undefined
}
