import type { attendance } from '@steuereule/core'

const columns = ['work','first','second','home','trip','sick','leave','foreign','nights','nonReturn'] as const
const widths = [13,8,15,16,12,14]

/** The CSV uses the same columns across day, month and year rows. The A4 totals transpose
 * those columns so a reader can compare all twelve months without turning the page. */
export function dayExport(year:number, person:string, header:string, totals:string, rows:string[][], summary:ReturnType<typeof attendance>) {
  const [owner,...labels] = totals.split(',')
  const months = summary.months.map((_,i)=>String(i+1).padStart(2,'0'))
  const sums = [...summary.months,summary.annual]
  const csv = [
    [owner,...header.split(','),...labels],
    ...rows.map(row=>[person,...row,...columns.map(()=>'')]),
    ...sums.map((sum,i)=>[person,months[i] ? year+'-'+months[i] : String(year),'','','','','',...columns.map(key=>sum[key])]),
  ].map(row=>row.join(',')).join('\r\n')
  const grid = (label:string,values:string[]) => label.padEnd(21)+values.map((v,i)=>v.padStart(i===12 ? 6 : 4)).join('')
  const line = (values:string[])=>values.map((v,i)=>v.padEnd(widths[i]!)).join('').trimEnd()
  const separator = '-'.repeat(77)
  const pages = [[grid('',[...months,String(year)]),separator,
    ...columns.map((key,i)=>grid(labels[i]!,sums.map(sum=>String(sum[key])))),'','']]
  for (const [i,row] of rows.entries()) {
    if (pages.at(-1)!.length >= 45) pages.push([])
    const page = pages.at(-1)!
    if (!i || !page.length) page.push(line(header.split(',')),separator)
    page.push(line(row))
  }
  return {pages,csv}
}
