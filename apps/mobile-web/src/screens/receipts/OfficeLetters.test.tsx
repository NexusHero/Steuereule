import {beforeEach, expect, it, vi} from 'vitest'
import {fireEvent, screen, waitFor} from '@testing-library/react'
import {http, HttpResponse} from 'msw'
import type {OfficeLetter} from '@steuereule/core'
import {server} from '../../../test/test-msw-server'
import {renderWithQuery} from '../../../test/test-render'
import {receiptInboxHandler} from '../../../test/test-receipt-inbox'
import {useReceiptReader} from '../../lib/receipts/useReceiptReader'
import OfficeLetters from './OfficeLetters'

const {download,extract,getFile} = vi.hoisted(()=>({download:vi.fn(),extract:vi.fn(),getFile:vi.fn()}))
vi.mock('../../lib/browserDownload',()=>({triggerBrowserDownload:download}))
vi.mock('../../lib/documentOcr',async original=>({...await original<typeof import('../../lib/documentOcr')>(),extractDocumentTextOnDevice:extract}))
vi.mock('../../lib/receipts/storedReceiptFile',()=>({storedReceiptFile:getFile}))

const draftUrl='*/v1/steuerjahre/2025/entwurf/letter'
const original=new File(['abc'],'beleg.pdf',{type:'application/pdf'})
const evidence = {id:'one',fileName:'beleg.pdf',byteLength:3,mimeType:'application/pdf',kind:'Sonstiges',hasFile:true,
  holders:['A'],holderTaxYear:2025,assignment:{kind:'zugeordnet' as const,taxYear:2025},filledFields:[]}
const get=(id:string)=>screen.getByTestId('office-'+id)
const click=(id:string)=>fireEvent.click(get(id))
const fill=(id:string,value:string)=>fireEvent.change(get(id),{target:{value}})
const label=(s:string)=>fireEvent.click(screen.getByText(s))
function Entry(){
  const reader=useReceiptReader({taxYear:2025})
  return <OfficeLetters year={2025} reader={reader}/>
}
let writes:(OfficeLetter|null)[]
beforeEach(()=>{
  vi.clearAllMocks()
  writes=[]
  server.use(receiptInboxHandler([evidence]),
    http.get('*/v1/steuerjahre/2025/kopplung',()=>HttpResponse.json({filingType:'zusammen',personBUserId:'shadow'})),
    http.get(draftUrl,()=>HttpResponse.json({revision:writes.length,payload:writes.at(-1) ?? null})),
    http.put(draftUrl,async({request})=>{
      const body=await request.json() as {revision:number;payload:OfficeLetter|null}
      if(body.revision!==writes.length) return HttpResponse.json({code:'DRAFT_CHANGED'},{status:409})
      writes.push(body.payload)
      return HttpResponse.json({revision:writes.length,payload:body.payload})
    }))
  getFile.mockResolvedValue(original)
})

it('allows a reminder before the answer, requires approval and records an external handoff only after export',async()=>{
  renderWithQuery(<Entry/>)
  fireEvent.click(await screen.findByTestId('office-manual'))
  click('confirm')
  click('add')
  fireEvent.click(screen.getAllByText('Punkt entfernen')[1]!)
  fill('office','Finanzamt Stadt')
  fill('due','10.02.2026')
  fill('ref','DE-15')
  fill('task-0','Spenden')
  click('confirm')
  click('save')
  fireEvent.click(await screen.findByText('Bestätigte Frist als Kalendertermin herunterladen'))
  expect(download.mock.calls[0]?.[1]).toMatch(/\.ics$/)
  click('preview')
  expect(screen.getByText('Unvollständiger Entwurf')).toBeTruthy()
  expect(screen.queryByTestId('office-approve')).toBeNull()
  label('Betroffene Person B')
  expect(screen.queryByTestId('office-file-0-one')).toBeNull()
  label('Betroffene Person A')
  click('file-0-one')
  await screen.findByText('Ausgewählt')
  label('Textvorlage verwenden')
  label('Absatz verwerfen')
  click('file-0-one')
  click('without-0')
  fill('answer-0','Antwort')
  click('check-0')
  click('save')
  fireEvent.click(await screen.findByTestId('office-approve'))
  await waitFor(()=>expect(get('download').getAttribute('aria-disabled')).not.toBe('true'))
  click('download')
  await screen.findByText('Paket erstellt. Noch kein Versand vermerkt.')
  expect(writes.at(-1)?.sent).toBeNull()
  expect(download.mock.calls[1]?.[1]).toBe('Antwort-2025.zip')
  const day=screen.getByPlaceholderText(/Tatsächlicher Versandtag/)
  fireEvent.change(day,{target:{value:'01.01.2099'}})
  label('Externen Versand vermerken')
  await screen.findByText(/Vorgang gestoppt/)
  expect(writes).toHaveLength(2)
  fireEvent.change(day,{target:{value:'01.02.2026'}})
  fireEvent.change(screen.getByPlaceholderText(/Nachweis oder Referenz/),{target:{value:'TEST'}})
  label('Externen Versand vermerken')
  await screen.findByText(/Keine technische Empfangsbestätigung/)
  expect(writes.at(-1)?.sent).toMatchObject({proof:'TEST',day:'2026-02-01'})
  label('Entwurf entfernen')
  label('Gespeicherten Entwurf wirklich löschen')
  await screen.findByTestId('office-read')
  expect(writes.at(-1)).toBeNull()
})

it('keeps untrusted pages local, allows reclassification and invalidates changes',async()=>{
  renderWithQuery(<Entry/>)
  extract.mockResolvedValueOnce({kind:'xml'})
  const pick=()=>fireEvent.change(get('read-input'),{target:{files:[original]}})
  await screen.findByTestId('office-read-input')
  pick()
  await screen.findByText(/Vorgang gestoppt/)
  extract.mockImplementationOnce(async (_file,opts)=>{
    opts.onPages(['Vorauszahlungsbescheid 2025'],2)
    return {kind:'pdf',text:''}
  })
  pick()
  await screen.findByText(/Vorauszahlungsbescheid ·/)
  label('Anfrage manuell erfassen')
  label('Neu laden und Änderungen verwerfen')
  await screen.findByTestId('office-read')
  extract.mockResolvedValueOnce({kind:'pdf',text:'Finanzamt Stadt\nAnforderung Einkommensteuer 2025\nAz. ABC\n1. Spendenbelege\nFrist bis zum 18.06.2026'})
  pick()
  await screen.findByText(/Frist bis zum/)
  click('confirm')
  click('file-0-one')
  await screen.findByText('Ausgewählt')
  click('check-0')
  fill('ref','ABC2')
  click('preview')
  expect(screen.queryByTestId('office-approve')).toBeNull()
  expect(writes).toEqual([])
})

it('preserves edits to another task while an attachment is being verified',async()=>{
  let finish!:(file:File)=>void
  getFile.mockReturnValueOnce(new Promise<File>(resolve=>{finish=resolve}))
  renderWithQuery(<Entry/>)
  fireEvent.click(await screen.findByTestId('office-manual'))
  fill('office','Finanzamt Stadt')
  fill('due','10.02.2026')
  fill('ref','ABC')
  fill('task-0','Spenden')
  click('add')
  click('confirm')
  click('file-0-one')
  fill('answer-1','Nachgereicht')
  finish(original)
  await screen.findByText('Ausgewählt')
  expect((get('answer-1') as HTMLTextAreaElement).value).toBe('Nachgereicht')
})

it('does not restore an old reference or confirmation after a slow file read',async()=>{
  let finish!:(file:File)=>void
  getFile.mockReturnValueOnce(new Promise<File>(resolve=>{finish=resolve}))
  renderWithQuery(<Entry/>)
  fireEvent.click(await screen.findByTestId('office-manual'))
  fill('office','Finanzamt Stadt')
  fill('due','10.02.2026')
  fill('ref','ALT')
  fill('task-0','Spenden')
  click('confirm')
  click('file-0-one')
  fill('ref','NEU')
  finish(original)
  await waitFor(()=>expect(get('upload-0').getAttribute('aria-disabled')).not.toBe('true'))
  expect((get('ref') as HTMLInputElement).value).toBe('NEU')
  expect(screen.queryByTestId('office-file-0-one')).toBeNull()
  click('save')
  await waitFor(()=>expect(writes[0]).toMatchObject({confirmed:false,ref:'NEU',items:[{files:[]}]}))
})
