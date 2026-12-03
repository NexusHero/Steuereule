import type { ConsumerPriceIndex } from './real-figures'

/**
 * Verbraucherpreisindex für Deutschland, annual average, 2020 = 100.
 *
 * Source: Statistisches Bundesamt (Destatis), GENESIS table 61111-0001 („Verbraucherpreisindex: Deutschland, Jahre“),
 * data status 20.11.2026; 2025 confirmed final in press release no. 019 of 16.01.2026. Updated by hand once a year,
 * after Destatis publishes the January figures; a new base year changes every value, so all of them are replaced at once.
 * https://www-genesis.destatis.de/datenbank/online/statistic/61111/table/61111-0001
 */
export const CONSUMER_PRICE_INDEX: ConsumerPriceIndex = {
  source: 'Statistisches Bundesamt, Verbraucherpreisindex (Tabelle 61111-0001), 2020 = 100',
  dataYear: 2025,
  finalThroughYear: 2025,
  index: { 2018: 98.1, 2019: 99.5, 2020: 100.0, 2021: 103.1, 2022: 110.2, 2023: 116.7, 2024: 119.3, 2025: 121.9 },
}
