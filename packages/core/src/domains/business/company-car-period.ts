/**
 * The months of the year the car is in the business, from its acquisition date (ISO yyyy-mm-dd): a car
 * bought before the year counts twelve, one bought during it the months from the month of purchase on,
 * that month included (R 8.1 Abs. 9 Nr. 1 Satz 1 LStR), one bought after it none. A sale is not known
 * here: the user corrects the count for it.
 */
export function monthsInBusinessFrom(acquired: string, year: number): number | null {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(acquired)
  if (match === null) return null
  const acquiredYear = Number(match[1])
  const month = Number(match[2])
  if (month < 1 || month > 12) return null
  if (acquiredYear < year) return 12
  if (acquiredYear > year) return 0
  return 13 - month
}

/**
 * The logbook's private share (0–1, three places) from the private and the total km, the share the
 * Fahrtenbuchmethode applies to the car's whole cost (§ 6 Abs. 1 Nr. 4 Satz 3 EStG); null without both.
 */
export function logbookPrivateShare(privateKm: number | undefined, totalKm: number | undefined): number | null {
  if (privateKm === undefined || totalKm === undefined || totalKm <= 0 || privateKm < 0 || privateKm > totalKm) return null
  return Number((privateKm / totalKm).toFixed(3))
}
