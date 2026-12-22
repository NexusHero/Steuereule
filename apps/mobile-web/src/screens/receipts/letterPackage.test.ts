import { describe, it, expect, vi } from 'vitest'
import { http,HttpResponse } from 'msw'
import { unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { readRequest } from '@steuereule/core'
import type { ReceiptResponseDto } from '@steuereule/api-client'
import { receiptInboxHandler } from '../../../test/test-receipt-inbox'
import { server } from '../../../test/test-msw-server'
import { buildPackage, sources, versionOf, replyPages, verifiedOriginal } from './letterPackage'
import { contentKey } from './folderImport'

const receipt:ReceiptResponseDto = {
  id:'gift',fileName:'gift.pdf',kind:'Sonstiges',mimeType:'application/pdf',byteLength:3,belegdatum:null,zahlungsdatum:null,
  assignment:{kind:'zugeordnet',taxYear:2025},holders:['A'],holderTaxYear:2025,hasFile:true,filledFields:[],duplicateOf:null,
  processing:{state:'neu',reason:null,pending:0,applied:0,dismissed:0,draftsTaxYear:null,open:true},
}
const read = vi.hoisted(()=>vi.fn())
vi.mock('../../lib/receipts/storedReceiptFile',()=>({storedReceiptFile:read}))

function setup(){
  let joint = true
  const draft = {revision:1,payload:null}
  const link = () => joint ? {filingType:'zusammen',personBUserId:'shadow'} : {filingType:'einzeln'}
  server.use(receiptInboxHandler([receipt]),http.get('*/v1/steuerjahre/2025/kopplung',()=>HttpResponse.json(link())),
    http.get('*/v1/steuerjahre/2025/entwurf/letter',()=>HttpResponse.json(draft)))
  const letter = readRequest(['Finanzamt Stadt\nAktenzeichen TEST\nAnforderung Einkommensteuer 2025\n1. Spendenbeleg\n2. Zahlungsnachweis\nFrist 10.02.2026'],2025)
  letter.confirmed = true
  letter.items = letter.items.map(i=>({...i,without:true,text:'Antwort',checked:true}))
  return {draft,letter,revoke:()=>{joint=false}}
}

describe('manual handoff',()=>{
  it('checks access to B for a written answer without attachments',async()=>{
    const {letter,revoke} = setup()
    letter.items[0]!.person='B'
    const version = await versionOf(letter,2025,[])
    revoke()
    await expect(buildPackage(letter,2025,1,version)).rejects.toThrow('changed')
  })
  it('includes a shared attachment once and verifies the revision and the exact bytes',async()=>{
    const {letter,draft} = setup()
    const file = new File(['abc'],'gift.pdf',{type:'application/pdf'})
    const list = sources([receipt],2025,false)
    const hash = await contentKey(file)
    read.mockResolvedValue(file)
    letter.items = letter.items.map(i=>({...i,text:'Antwort '.repeat(400),without:false,files:[{id:'gift',hash}]}))
    const version = await versionOf(letter,2025,list)
    const pages = replyPages(letter,2025,list)
    expect(pages.index.flat().join(' ')).toContain('Punkt 1, 2')
    const zip = unzipSync(await buildPackage(letter,2025,1,version))
    expect(Object.keys(zip)).toEqual(['01-Antwort.pdf','02-Anlagenverzeichnis.pdf','Anlage-01.pdf'])
    expect((await PDFDocument.load(zip['01-Antwort.pdf']!)).getPageCount()).toBe(pages.reply.length)
    expect(pages.reply.length).toBeGreaterThan(1)
    expect(new TextDecoder().decode(zip['Anlage-01.pdf']!)).toBe('abc')
    read.mockResolvedValueOnce(new File(['xyz'],'gift.pdf',{type:'application/pdf'}))
    await expect(buildPackage(letter,2025,1,version)).rejects.toThrow('changed')
    read.mockResolvedValueOnce(null)
    await expect(verifiedOriginal(list[0]!)).rejects.toThrow('source')
    draft.revision++
    await expect(buildPackage(letter,2025,1,version)).rejects.toThrow('revision')
  })
})
