import { expect, it } from 'vitest'
import { attendance, type WorkDay } from '@steuereule/core'
import { dayExport } from './dayExport'

it('repeats day headings on every page, retains every day once and provides a rectangular CSV with monthly and yearly totals', () => {
  const days = Array.from({length:47},(_,i):WorkDay=>({
    date:new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),kind:'office',country:'DE',job:1,night:null,returned:true,separate:false,origin:'manual',
  }))
  const data = dayExport(2025,'A','Date,Route,Country,Activity,Returned,Overnight','Person,Work,R1,R2,Home,Trip,Sick,Leave,Abroad,Night,Away',
    days.map(d=>[d.date,'1','DE','Office','yes','unknown']),attendance(days))
  expect(data.pages).toHaveLength(2)
  expect(data.pages.every(page=>page.length<=45 && page.some(line=>line.startsWith('Date ')) && page.every(line=>line.length<=78))).toBe(true)
  expect(data.pages.flat().filter(s=>s.startsWith('2025-'))).toHaveLength(days.length)
  expect(data.pages[0]![0]).toMatch(/12 +2025$/)
  expect(data.pages[0]!.join(' ')).toMatch(/Work +31 +16.*47/)
  const csv = data.csv.split('\r\n').map(line=>line.split(','))
  expect(new Set(csv.map(line=>line.length))).toEqual(new Set([17]))
  expect(csv.at(-1)?.slice(0,3)).toEqual(['A','2025',''])
  expect(csv.at(-1)?.[7]).toBe('47')
})
