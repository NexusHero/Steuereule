import { useCockpitLayout } from './HorizonFrame'
import type { TextStyle } from 'react-native'
import { useTheme } from '@steuereule/ui'
import { StrokeIcon } from '../../icons/StrokeIcon'
import type { TileStatus } from '../shared/tiles'

/** Tiles side by side: two on a tablet, three on a wide screen; the last row keeps the others' width. */
export const TILE_COLUMNS = { s: 1, m: 2, l: 3 } as const

export function useTileLayout() {
  const { bp, beside } = useCockpitLayout()
  return { narrow: beside || bp === 's', columns: beside ? { m: 1, l: 1 } : TILE_COLUMNS }
}

/** The mark in a tile's status pill, shared by the user's tiles and the partner's: a line icon, never a typed sign. */
export function StatusMark({ status, color }: { readonly status: TileStatus; readonly color: TextStyle['color'] }) {
  const t = useTheme()
  const name = status === 'erledigt' ? 'check' : status === 'betrag-offen' ? 'status' : status === 'kein-thema' ? null : 'alert'
  if (name === null) return null
  return <StrokeIcon name={name} size={14} strokeWidth={2.5} color={typeof color === 'string' ? color : t.color.tinte} />
}
