// What the scripts that ask the BMF calculators (scripts/tax-reference) share: the session cookies a JSF form
// needs between its requests, and the German amounts its result pages print.

/** The cookies of one form session: stored from each response, sent with the next request. */
export function cookieJar() {
  const jar = new Map()
  return {
    header: () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; '),
    store: (res) => {
      for (const line of res.headers.getSetCookie?.() ?? []) {
        const [pair] = line.split(';')
        const [k, ...v] = pair.split('=')
        jar.set(k.trim(), v.join('='))
      }
    },
  }
}

/** An amount as the BMF prints it, "1.234,56", as a number. */
export const euro = (s) => Number(s.replace(/\./g, '').replace(',', '.'))
