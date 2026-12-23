export interface SocialInsuranceLinesProps {
  readonly hasTotal?: boolean
  readonly taxYear: number
  readonly params: { readonly person: 'B' } | undefined
  readonly track: (line: string, promise: Promise<unknown>) => void
}
