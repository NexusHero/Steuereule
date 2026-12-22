import type { ComponentProps } from 'react'
import { beforeEach, it, expect, vi } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import DayBook from './DayBook'

const { save, pdf } = vi.hoisted(() => ({ save:vi.fn(), pdf:vi.fn() }))
vi.mock('../shared/documentExport', async original => ({
  ...await original<typeof import('../shared/documentExport')>(), downloadBytes:save, paperPdf:pdf,
}))
const route = '*/v1/steuerjahre/2025/entwurf/calendar'
const day = { date:'2025-01-03', job:1, country:'CH', kind:'office', returned:true, night:false, origin:'manual', separate:false }
const get = (name:string) => screen.getByTestId('day-'+name)
const click = (name:string) => fireEvent.click(screen.getByText(name))
const fill = (name:string, value:string) => fireEvent.change(get(name),{target:{value}})
async function open(payload:unknown=null) {
  const submitted = vi.fn()
  server.use(http.get(route,()=>HttpResponse.json({revision:1,payload})),
    http.put(route,async ({request})=>{
      const body=await request.json()
      submitted(body)
      return HttpResponse.json({...body as object,revision:2})
    }))
  const fields = { changed:true, firstFrom:'01.01.2025',firstUntil:'30.06.2025',secondFrom:'01.07.2025',
    lastUntil:'31.12.2025',region:'BW',secondRegion:'',workdays:[1,2,3,4,5],workplace:'Werk',secondWorkplace:'Büro' }
  const form = { fields,applyDays:vi.fn().mockResolvedValue(false) } as unknown as ComponentProps<typeof DayBook>['form']
  renderWithQuery(<DayBook form={form} year={2025} person="B" />)
  await screen.findByTestId('day-add')
  return submitted
}
beforeEach(()=>{ save.mockReset(); pdf.mockReset().mockResolvedValue(new Uint8Array([37])) })

it('previews a week across a holiday and weekend, allows deselection and a change of workplace',async()=>{
  const put=await open()
  fill('from','02.01.2025')
  expect(screen.getByText(/Datum oder Zeitraum/)).toBeTruthy()
  fill('to','05.01.2025')
  fill('from','01.01.2025')
  click('Tage im Zeitraum ansehen')
  click('Wochenmuster vorschlagen')
  expect(screen.getByText(/5 Vorschläge/)).toBeTruthy()
  const omit = screen.getByText(/02.01.2025 · Weg 1/)
  fireEvent.click(omit)
  fireEvent.click(omit)
  click('Vorschlag verwerfen')
  click('Wochenmuster vorschlagen')
  fireEvent.click(get('stage'))
  click('Monatssummen ansehen')
  expect(screen.getByText(/^12 · 0 Arbeitstage/)).toBeTruthy()
  fireEvent.click(screen.getByText(/^03.01.2025 · Büro/))
  click('Eintrag vom 03.01.2025 löschen')
  click('Arbeitsweg 2')
  click('Getrennte Tätigkeiten an diesem Tag')
  click('CH')
  fireEvent.click(screen.getAllByText('Nein')[0]!)
  fireEvent.click(screen.getAllByText('Ja')[1]!)
  fireEvent.click(get('kind-trip'))
  fireEvent.click(get('add'))
  fireEvent.click(get('save'))
  await screen.findByText('Kalender gespeichert')
  expect(put.mock.calls[0]![0].payload.days).toContainEqual(expect.objectContaining({
    job:2,country:'CH',night:true,returned:false,kind:'trip',date:'2025-07-01',
  }))
})

it('recovers after a broken calendar, imports a selected day and offers undo',async()=>{
  await open()
  const read=(text:string)=>fireEvent.change(get('ics-input'),{target:{files:[{size:text.length,text:async()=>text}]}})
  read('unreadable')
  await screen.findByText(/Datei unlesbar/)
  read('BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:one\nDTSTART;VALUE=DATE:20250101\nSUMMARY:Homeoffice\nEND:VEVENT\nEND:VCALENDAR')
  fireEvent.click(await screen.findByTestId('day-stage'))
  expect(get('total').textContent).toContain('Homeoffice 1')
  click('Letzten Import zurücknehmen')
  expect(get('total').textContent).toContain('Homeoffice 0')
  click('Änderungen verwerfen und neu laden')
  await waitFor(()=>expect(screen.queryByText('Ungespeicherte Kalendertage')).toBeNull())
})

it('selects and removes stale days outside a shortened contract without applying',async()=>{
  const outside={...day,date:'2025-09-10'}
  await open({days:[outside],applied:[day]})
  click('2025-09-10')
  click('Eintrag vom 10.09.2025 löschen')
  expect(screen.queryByText('Ungeklärte Tage öffnen')).toBeNull()
  expect(screen.getByText(/Seit der letzten Übernahme/)).toBeTruthy()
})

it('exports both formats from saved days and keeps the original when the commute update fails',async()=>{
  await open({days:[day,{...day,date:'2025-01-04',country:'other',kind:'free'}],applied:[day]})
  click('Tagesliste als CSV')
  expect(save).toHaveBeenCalledWith(expect.anything(),'text/csv',expect.stringContaining('B 2025'))
  click('Tagesliste als PDF')
  await waitFor(()=>expect(save).toHaveBeenCalledTimes(2))
  pdf.mockRejectedValueOnce(new Error('offline'))
  click('Tagesliste als PDF')
  await screen.findByText(/Tagesliste konnte nicht/)
  fireEvent.click(get('apply'))
  await screen.findByText(/Bitte prüfe den Arbeitsweg/)
  expect(get('total').textContent).toContain('1 Arbeitstage')
})
