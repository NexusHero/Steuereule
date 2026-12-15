import { MASTER_DATA_FIELDS, type MasterDataRecord } from './master-data.repository.js'

export function emptyMasterData(): MasterDataRecord {
  const values = Object.fromEntries(MASTER_DATA_FIELDS.map((field) => [field, null])) as Pick<MasterDataRecord, (typeof MASTER_DATA_FIELDS)[number]>
  return { ...values, religionEinwilligungAm: null }
}

export { interviewMaritalStatus, maritalStatusFor } from '@steuereule/core'
