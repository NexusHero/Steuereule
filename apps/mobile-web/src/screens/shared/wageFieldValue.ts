import type { ChSalaryCertificateResponseDto } from '@steuereule/api-client'

export function wageFieldValue(salaryCertificate: ChSalaryCertificateResponseDto, id: string): number | null {
  const field = salaryCertificate.fields.find((f) => f.id === id)
  return field?.kind === 'erfasst' && field.value !== undefined ? field.value : null
}
