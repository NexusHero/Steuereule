import { expect, it } from 'vitest'
import { asCents, asRappen } from '../common/cents'
import { planBalance, planIncome, changeSalary, reserveSchedule, type PlannedIncome } from './monthly-plan'
import { projectHousehold } from './monthly-plan'

const salary: PlannedIncome = { kind: 'wage', from: '2026-01-01', to: '2026-06-30', source: 'actual', pay: { cent: asCents(400000) }, percent: 100, job: '1' }
it('projects six months without repeating the bonus and switches employer and currency once', () => {
  const premium: PlannedIncome = { ...salary, source: 'bonus', from: salary.to }
  const input = [salary, premium]
  const before = planIncome(2026, input)
  expect(before.total).toBe(5200000)
  expect(before.months[6]?.projected).toBe(true)
  const reduced = changeSalary(2026, input, 7, { ...salary, percent: 80 })
  expect(planIncome(2026, reduced).total).toBe(4720000)
  const swiss = changeSalary(2026, reduced, 11, { ...salary, job: '2', pay: { rappen: asRappen(500001), rate: 1.05, rateSource: 'model' } })
  expect(planIncome(2026, swiss).total).toBe(5130002)
  expect(planIncome(2026, swiss).months.slice(0,6)).toEqual(before.months.slice(0,6))
  // The new employer is a distinct source. Only the matching job's assumptions are replaced.
  expect(planIncome(2026, [...swiss, { ...salary, to: '2026-12-31', source: 'annual' }]).total).toBe(1450002)
  expect(planIncome(2026, [...input, { ...salary, to: '2026-12-31', source: 'annual' }]).total).toBe(400000)
  expect(planIncome(2026, input)).toEqual(before)
})
it('prevents overlap, surfaces incomplete periods and never guesses a rate', () => {
  expect(planIncome(2026, [salary, salary]).total).toBeNull()
  expect(planIncome(2026, [{ ...salary, pay: { rappen: asRappen(90), rate: null, rateSource: 'model' } }]).total).toBeNull()
  expect(planIncome(2026, [{ ...salary, from: '2026-01-16', to: '2026-01-31' }]).months[0]?.amount).toBe(206452)
  expect(planIncome(2026, []).total).toBeNull()
})
it('separates scheduled, paid, previously credited payments and remaining reserve to the cent', () => {
  const input = { balance: { from: asCents(-120001), to: asCents(-110000) }, included: asCents(0), saved: asCents(20000), remaining: 4 }
  const run = (paid: number) => reserveSchedule({ ...input, rates: [{ due: '2026-09-10', set: asCents(50000), paid: asCents(paid) }] })
  expect(run(0)).toMatchObject({ open: 50000, remainingBalance: { from: -70001, to: -60000 }, months: [25001, 25000, 25000, 25000] })
  expect(run(25000)?.need.to).toBe(75001)
  expect(run(50000)?.need.to).toBe(50001)
  expect(reserveSchedule({ ...input, rates: [], balance: null })).toBeNull()
  expect(reserveSchedule({ ...input, rates: [], remaining: 0 })?.months).toEqual([])
  expect(reserveSchedule({ ...input, rates: [], saved: asCents(150000) })?.months).toEqual([0,0,0,0])
  expect(reserveSchedule({ ...input, rates: [{ due: '2026-01-01', set: asCents(10000), paid: asCents(10000) }], included: asCents(10000) })?.need.to).toBe(100001)
})

it('replaces an estimate with annual evidence, keeps the other person and never doubles payments', () => {
  const wage = (cent: number) => ({ kind: 'wage' as const, cent: asCents(cent), prior: false })
  const a = { person: 'A' as const, evidence: [wage(7300000)], gaps: [], plan: { rates: [], saved: asCents(0), income: [] } }
  const b = { ...a, person: 'B' as const, evidence: [wage(2100000)] }
  const baseline = { from: asCents(-120001), to: asCents(-110000) }
  const got = projectHousehold(2025, [a,b], 4, { joint: true, balance: baseline, taxable: baseline, included: asCents(30000) })
  expect(got.people.map(p => p.total)).toEqual([7300000,2100000])
  expect(got.reserve?.need.to).toBe(120001)
  expect(got.reserve?.paid).toBe(30000)
})

it('preserves the first half of a prior-year fallback when July salary is unchanged', () => {
  const baseline = { from: asCents(-120001), to: asCents(-120000) }
  const taxable = { from: asCents(3200000), to: asCents(3200000) }
  const run = (income: PlannedIncome[]) => projectHousehold(2026, [{ person:'A',gaps:[],
    evidence:[{kind:'wage',prior:true,cent:asCents(3600000)}],plan:{income,rates:[],saved:asCents(0)} }],4,
    {joint:false,balance:baseline,taxable,included:asCents(0)})
  const july = run(changeSalary(2026,[],7,{...salary,pay:{cent:asCents(300000)}}))
  expect(july.people[0]!.total).toBe(3600000)
  expect(july.people[0]!.months.slice(0,6)).toEqual(run([]).people[0]!.months.slice(0,6))
  expect(july.balance).toEqual(baseline)
})

it('keeps the second domestic employer and leaves an ambiguous assignment open', () => {
  const first:PlannedIncome = {...salary,job:'Alpha',pay:{cent:asCents(300000)},from:'2026-01-01',to:'2026-10-31',source:'actual'}
  const second:PlannedIncome = {...first,job:'Beta',from:'2026-11-01',to:'2026-12-31',pay:{cent:asCents(249900)},source:'plan'}
  const run = (income:PlannedIncome[])=>projectHousehold(2026,[{person:'A',gaps:[],
    evidence:[{kind:'wage',cent:asCents(3000000),prior:false,currency:'EUR'}],plan:{income,rates:[],saved:asCents(0)}}],2).people[0]!
  expect(run([first,second]).total).toBe(3499800)
  expect(run([{...first,source:'plan'},second]).total).toBeNull()
})

it('keeps estimates open for unsupported years, incomplete sources and missing tax details',()=>{
  const band = {from:asCents(4500000),to:asCents(4700000)}
  expect(planBalance(2098,false,band,band,asCents(123))).toBeNull()
  for (const joint of [false,true]) {
    expect(planBalance(2025,joint,band,band,asCents(100000))!.from).toBeLessThan(band.from)
    expect(planBalance(2025,joint,band,band,asCents(-100000))!.to).toBeGreaterThan(band.to)
  }
  for(const row of [{from:'2026-02-30'},{to:'2027-01-01'},{from:'2026-11-01'},{from:'2025-01-01'},{source:'bonus' as const}]) {
    expect(planIncome(2026,[{...salary,...row}]).issues).toContain('dates')
  }
  const annual = {...salary,source:'annual' as const}
  expect(planIncome(2026,[annual,annual]).issues).toContain('overlap')
  expect(planIncome(2026,[{...annual,pay:{rappen:asRappen(1000),rate:null,rateSource:'model'}}]).issues).toContain('rate')
  const result = projectHousehold(2026,[{person:'A',gaps:[],evidence:[],plan:{income:[{...salary,kind:'business'},{...salary,kind:'pension'}],
    rates:[],saved:asCents(0)}}],5,{joint:false, balance:band,taxable:band,included:asCents(0)})
  expect(result.people[0]!.issues).toEqual(['pensionTax','businessTax'])
  expect(result.reserve).toBeNull()
  const spread = planIncome(2026,[],{rent:asCents(-1205)})
  expect(spread.months[4]!.amount).toBe(-101)
  expect(spread.months[5]!.amount).toBe(-100)
  expect(spread.total).toBe(-1205)
})

it('does not project the previous employer into two months already covered by the Swiss certificate',()=>{
  const first:PlannedIncome={...salary,job:'Alpha',pay:{cent:asCents(300000)},to:'2026-10-31'}
  const second:PlannedIncome={...salary,job:'Beta',from:'2026-11-01',to:'2026-12-31',source:'plan',
    pay:{rappen:asRappen(245000),rate:1.02,rateSource:'model'}}
  const annual:PlannedIncome={...second,source:'annual',from:'2026-01-01',pay:{rappen:asRappen(490000),rate:1.02,rateSource:'document'}}
  for(const rows of [[first,second],[first,second,annual],[annual,second,first]]) expect(planIncome(2026,rows).total).toBe(3499800)
  const report=projectHousehold(2026,[{person:'A',gaps:[],plan:{income:[first,second],rates:[],saved:asCents(0)},
    evidence:[{kind:'wage',prior:false,cent:asCents(499800),currency:'CHF'}]}],2)
  expect(report.people[0]!.total).toBe(3499800)
  expect(report.people[0]!.months[10]?.projected).toBe(false)
})

it('respects the employment interval on an annual certificate without needing a monthly plan',()=>{
  const first:PlannedIncome={...salary,job:'Old',pay:{cent:asCents(200000)},to:'2026-10-31'}
  const second:PlannedIncome={...salary,job:'New',source:'annual',from:'2026-11-01',to:'2026-12-31',
    pay:{rappen:asRappen(400000),rate:1.10,rateSource:'document'}}
  for (const income of [[first,second],[second,first]]) {
    expect(planIncome(2026,income).total).toBe(2440000)
    const result = projectHousehold(2026,[{person:'A',gaps:[],plan:{income,rates:[],saved:asCents(0)},
      evidence:[{kind:'wage',prior:false,cent:asCents(440000),currency:'CHF'}]}],2)
    expect(result.people[0]!.total).toBe(2440000)
  }
  expect(planIncome(2026,[first,{...second,to:'2026-11-30'}]).total).toBe(2440000)
  expect(planIncome(2026,[{...first,from:'2026-07-01'},{...second,from:'2026-01-01',to:'2026-06-30'}]).total).toBe(1640000)
})

it('never loses months outside the certificate, even when the default job number was kept',()=>{
  const janOct:PlannedIncome={...salary,to:'2026-10-31',pay:{cent:asCents(200000)}}
  const yearEnd:PlannedIncome={...salary,from:'2026-11-01',to:'2026-12-31',source:'annual',
    pay:{rappen:asRappen(400000),rate:1.10,rateSource:'document'}}
  for(const period of [janOct,{...janOct,to:'2026-12-31'}]) {
    for(const proof of [yearEnd,{...yearEnd,pay:{cent:asCents(440000)}}]) {
      const bonus:PlannedIncome={...janOct,source:'bonus',from:janOct.to}
      const income = [period,proof,bonus]
      expect(planIncome(2026,income).total).toBe(2640000)
      expect(planIncome(2026,[bonus,proof,period]).total).toBe(2640000)
    }
  }
  expect(planIncome(2026,[janOct,yearEnd]).total).toBe(2440000)
  expect(planIncome(2026,[{...janOct,to:'2026-12-31'},{...yearEnd,from:'2026-04-01',to:'2026-06-30'}]).total).toBe(2240000)
})
