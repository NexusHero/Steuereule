import { createContext, useContext, type ComponentType } from 'react'

interface EmbeddedProps {
  readonly taxYear: number
  readonly onBack: () => void
  readonly onDone: () => void
}

/** Navigation owns the lazy screens. The interview and advisor only request a mask and its return actions. */
export type EmbeddedMasks = Readonly<Record<'assessment' | 'kapital' | 'vermietung', ComponentType<EmbeddedProps>>>
export const EmbeddedMaskContext = createContext<EmbeddedMasks | null>(null)

export function EmbeddedMask({ mask, ...props }: EmbeddedProps & { readonly mask: keyof EmbeddedMasks }) {
  const masks = useContext(EmbeddedMaskContext)
  if (!masks) throw new Error('Missing EmbeddedMaskContext')
  const Screen = masks[mask]
  return <Screen {...props} />
}
