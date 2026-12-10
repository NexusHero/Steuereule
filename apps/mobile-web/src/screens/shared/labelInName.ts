const words = (text: string) => text.toLocaleLowerCase('de').split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/**
 * The accessible name of a control that shows `visible` and is called `label`: the label alone where it
 * already holds the visible words in their order, else the visible words first. Who speaks to the device
 * says what they see, so the name has to contain it (WCAG 2.5.3, label in name).
 */
export function labelInName(label: string, visible: string): string {
  const inLabel = words(label)
  const shown = words(visible)
  const holds = shown.length === 0 || inLabel.some((_, start) => shown.every((word, i) => inLabel[start + i] === word))
  return holds ? label : `${visible}: ${label}`
}
