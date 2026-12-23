/** The tabs in which the user works on the return of the tax year in view (ADR-0126 §6). */
const WORK_TABS: ReadonlySet<string> = new Set(['Cockpit', 'Owl', 'Receipts'])

/** Only work on the return counts as active time: reading the Verlauf or changing the profile saves no tax. */
export const isWorkTab = (tab: string): boolean => WORK_TABS.has(tab)
