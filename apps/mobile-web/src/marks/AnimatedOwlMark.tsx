import { OwlMark } from './OwlMark'
import { useOwlEntrance } from './useOwlEntrance'

/** The entrance is opt-in. The static mark needs no animation state. */
export function AnimatedOwlMark({ size }: { readonly size: number }) {
  const owl = useOwlEntrance()
  return <OwlMark variant="tinte" size={size} {...owl} />
}
