import type { ReceiptReader } from '../../lib/receipts/useReceiptReader'
import { useEffect, useRef, useState } from 'react'
import { View, Text, TextInput } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, Chip, Input, useTheme } from '@steuereule/ui'
import { letterCandidates, letterIssues, readRequest, requestItem, toGermanDate, todayIso, toIsoDate, type OfficeLetter, type RequestItem } from '@steuereule/core'
import { getReceiptControllerListQueryKey, uploadReceiptFile, useLinkControllerGet } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useReceiptInbox } from '../../lib/receipts/useReceiptInbox'
import { useYearDraft } from '../../forms/useYearDraft'
import { ReceiptPickerButton } from '../../documents/ReceiptPickerButton'
import { ReceiptFileModal } from '../../documents/ReceiptFileModal'
import { downloadBytes } from '../shared/documentExport'
import { replyCopy, buildPackage, canRecord, replyPages, sources, verifiedOriginal, versionOf, type Source } from './letterPackage'

type Draft = ReturnType<typeof useYearDraft<'letter'>>
type Props = {reader: ReceiptReader;year: number; letter: OfficeLetter; list: Source[]; draft: Draft}
function useMail() {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const label = (name:string,vars:Record<string,string|number> = {}) => t(`officeMail.${name}`,vars)
  return { label, body:{ ...theme.type.body, color:theme.color.tinte }, gap: { gap:theme.space.s2 } }
}

export default function OfficeLetters({year,reader}: {year:number;reader:ReceiptReader}) {
  const { label,body,gap } = useMail()
  const draft = useYearDraft<'letter'>(year,'A','letter',null)
  const link = useLinkControllerGet(year)
  const inbox = useReceiptInbox({})
  const [reset,clear] = useState(false)
  const [reading,read] = useState(false)
  const [error,setError] = useState('')
  const letter = draft.data
  const { t } = useTranslation(APP_NS)
  async function pick(file: File) {
    read(true)
    setError('')
    try {
      const {extractDocumentTextOnDevice} = await import('../../lib/documentOcr')
      let pages: readonly string[] = []
      let total = 0
      const result = await extractDocumentTextOnDevice(file,{onPages:(texts,n) => { pages = texts; total = n }})
      if (result.kind === 'xml' || result.einvoice) throw new Error('type')
      const next = readRequest(pages.length ? pages : [result.text], year)
      if (total > pages.length || !next.items.length) setError(label('unsupported'))
      draft.change(next)
    } catch { setError(label('error')) }
    finally { read(false) }
  }
  if (draft.loading || inbox.isPending || link.isPending) return <Text style={body}>{t('belege.loading')}</Text>
  if (inbox.isError || link.isError || draft.unavailable) return <Button onPress={() => { void inbox.refetch(); void link.refetch(); draft.reload() }}>{draft.error || label('error')}</Button>
  if (inbox.hasNextPage) return <Button onPress={() => void inbox.fetchNextPage()}>{t('evidenceReview.more')}</Button>
  const partner = canRecord(link.data.data)
  const list = sources(inbox.data.pages.flatMap(p => p.items),year,partner)
  return <Card variant="default"><View style={gap}>
    <Text style={body}>{label('privacy')}</Text>
    {!letter ? <>
      <ReceiptPickerButton testID="office-read" variant="leise" disabled={reading} onFile={file => void pick(file)}>{label('read')}</ReceiptPickerButton>
      <Button testID="office-manual" disabled={reading} variant="ghost" onPress={() => draft.change({...readRequest([],year),kind:'request',items:[requestItem()]})}>{label('manual')}</Button>
    </> : <>
      {!letter.sent && <Editor reader={reader} letter={letter} year={year} draft={draft} list={list} partner={partner} />}
      {letter.sent && <Text style={body}>{label('sent',{...letter.sent,day:toGermanDate(letter.sent.day)!})}</Text>}
      <Button variant="ghost" onPress={async () => {
        if (!reset) return clear(true)
        if (await draft.save(null)) {clear(false);setError('')}
      }}>{label(reset ? 'really' : 'delete')}</Button>
    </>}
    {!!(error || draft.error) && <Text accessibilityRole="alert" style={body}>{draft.error || error}</Text>}
    {(draft.dirty || !!draft.error) && <Button variant="ghost" onPress={() => {draft.reload();clear(false);setError('')}}>{label('reload')}</Button>}
  </View></Card>
}

function Editor(props: Props & {partner: boolean}) {
  const { year, draft, letter, list, partner } = props
  const { label, body } = useMail()
  const issues = letterIssues(letter,year,list)
  if (!partner && letter.items.some(i=>i.person==='B')) issues.push('noPartner')
  function change(part:Partial<OfficeLetter>) { draft.change({...letter,...part}) }
  function update(i:number,item:RequestItem) { change({items:letter.items.map((row,j) => i===j ? item : row)}) }
  return <>
    <Text style={body}>{label(letter.kind)}</Text>
    {letter.kind !== 'request' && <Button variant="leise" onPress={() => change({kind:'request',items:[requestItem()]})}>{label('manual')}</Button>}
    <Text style={body}>{label('year',{year,found:letter.years.join(', ') || '–'})}</Text>
    {(['office','ref','due'] as const).map(key => <View key={key}>
      <Text style={body}>{label(key)}</Text>
      <Input value={key==='due' ? toGermanDate(letter.due) ?? letter.due : letter[key]} testID={'office-' + key}
        accessibilityLabel={label(key)} onChange={v => change({[key]:v,confirmed:false})} />
    </View>)}
    {letter.dueQuote && <Text style={body}>{label('page',{page:letter.duePage})} · {letter.dueQuote}</Text>}
    <Chip testID="office-confirm" active={letter.confirmed} onPress={() => {
      const iso = toIsoDate(letter.due)
      if (letter.kind === 'request' && iso && letter.office.trim() && letter.ref.trim()) change({due:iso,confirmed:!letter.confirmed})
    }}>{label(letter.confirmed ? 'confirmed' : 'confirm')}</Chip>
    {letter.items.map((item,i) => <Task reader={props.reader} key={i} item={item} index={i} year={year} list={list} partner={partner} confirmed={letter.confirmed}
      update={next => update(i,next)} remove={() => change({items:letter.items.filter((_,j) => j!==i)})} />)}
    <Button testID="office-add" variant="leise" disabled={letter.items.length>=40} onPress={() => change({items:[...letter.items,requestItem()]})}>{label('add')}</Button>
    <Button testID="office-save" disabled={draft.blocked || !draft.dirty} onPress={() => void draft.save()}>{label(draft.dirty ? 'save' : 'saved')}</Button>
    {issues.map(key => <Text style={body} key={key}>{label(key)}</Text>)}
    <Handoff {...props} blocked={!!issues.length || draft.blocked || draft.dirty} />
  </>
}

type Row = {reader:ReceiptReader;item:RequestItem; index:number; year:number; list:Source[]; partner:boolean; confirmed:boolean; update:(item:RequestItem)=>void; remove:()=>void}
function Task({reader,item,index,year,list,partner,confirmed,update,remove}: Row) {
  const {label,body,gap} = useMail()
  const [preview,setPreview] = useState('')
  const [note,message] = useState('')
  const [loading,setLoading] = useState(false)
  const client = useQueryClient()
  const candidates = confirmed ? letterCandidates(item,year,list) as Source[] : []
  const current = candidates.find(s => s.id === preview)
  const change = (patch:Partial<RequestItem>) => update({...item,checked:false,...patch})
  // Verifying an original may take several seconds. Never merge its result through
  // a callback that closed over older answers, a removed row or a revoked approval.
  const selection = useRef<{item:RequestItem; update:Row['update']} | null>(null)
  useEffect(() => {
    selection.current = confirmed ? {item,update} : null
    return () => {selection.current=null}
  },[confirmed,item,update])
  async function toggle(source:Source) {
    if (item.files.some(f => f.id===source.id)) return change({files:item.files.filter(f => f.id!==source.id)})
    setLoading(true); message('')
    try {
      const {hash} = await verifiedOriginal(source)
      const latest = selection.current
      if (latest?.item !== item) return
      latest.update({...item,checked:false,files:[...item.files,{id:source.id,hash}],without:false})
    } catch { message(label('error')) }
    finally {setLoading(false)}
  }
  async function upload(file: File) {
    setLoading(true)
    try {
      const result = await uploadReceiptFile({file,kind:'Sonstiges',resume:true})
      if (!result.ok) throw new Error('upload')
      if (result.data.processing.state==='neu' || result.data.processing.state==='nicht_lesbar') {
        await reader.read(result.data.id,file,result.data.id)
      }
      await client.invalidateQueries({queryKey:getReceiptControllerListQueryKey()})
      message(label('assign'))
    } catch { message(label('error')) }
    finally {setLoading(false)}
  }
  return <View style={gap}>
    <Text style={body}>{label('topic',{number:index+1})}</Text>
    {!!item.excerpt && <Text style={body}>{label('page',{page:item.page})} · {item.excerpt}</Text>}
    <Input value={item.task} testID={'office-task-'+index} accessibilityLabel={label('topic',{number:index+1})} onChange={task => change({task})} />
    {(['A','B'] as const).filter(p => p==='A' || partner).map(person =>
      <Chip key={person} active={item.person===person} onPress={() => change({person,files:[]})}>{label('person',{person})}</Chip>)}
    <Input value={item.object} placeholder={label('object')} accessibilityLabel={label('object')} onChange={object=>change({object,files:[]})} />
    {!candidates.length && !item.without && <Text style={body}>{label('gap')}</Text>}
    {candidates.map(s => {
      const selected = item.files.some(f => f.id === s.id)
      return <View key={s.id}>
        <Text style={body}>{s.year} · {item.person} · {!s.kind || s.kind==='Sonstiges' ? label('checkType') : s.kind}{s.objects.length ? ' · '+s.objects.join(', ') : ''} · {s.doc.fileName}</Text>
        <Button variant="ghost" onPress={() => setPreview(s.id)}>{label('openFile')}</Button>
        <Button variant="leise" disabled={loading} testID={'office-file-'+index+'-'+s.id} onPress={() => void toggle(s)}>{label(selected ? 'selected' : 'candidate')}</Button>
      </View>
    })}
    {current && <ReceiptFileModal receiptId={current.id} fileName={current.doc.fileName} onClose={() => setPreview('')} />}
    {item.files.length>0 && <Button variant="ghost" onPress={() => change({files:[]})}>{label('undo')}</Button>}
    <ReceiptPickerButton testID={'office-upload-'+index} disabled={loading} variant="leise" onFile={file => void upload(file)}>{label('missing')}</ReceiptPickerButton>
    {!!note && <Text style={body} accessibilityRole="alert">{note}</Text>}
    <Chip testID={'office-without-'+index} active={item.without} onPress={() => change({without:!item.without,files:[]})}>{label('without')}</Chip>
    <Text style={body}>{label('answerLabel')}</Text>
    <TextInput testID={'office-answer-'+index} accessibilityLabel={label('answerLabel')} multiline style={{...body,minHeight:94,padding:8,borderWidth:1,borderColor:body.color}}
      value={item.text} onChangeText={text => change({text})} />
    <Button variant="leise" onPress={() => change({text:item.text ? '' : item.files.length ? replyCopy.pdfEnclosed : ''})}
      disabled={!item.text && !item.files.length}>{label(item.text ? 'clear' : 'template')}</Button>
    <Chip testID={'office-check-'+index} active={item.checked} onPress={() => update({...item,checked:!item.checked})}>{label('checked')}</Chip>
    <Button variant="ghost" onPress={remove}>{label('remove')}</Button>
  </View>
}

function Handoff({letter,year,list,draft,blocked}:Props & {blocked:boolean}) {
  const {label,body,gap} = useMail()
  const [review,set] = useState(false)
  const [approved,allow] = useState('')
  const [exported,mark] = useState('')
  const [day,date] = useState('')
  const [proof,reference] = useState('')
  const [error,fail] = useState(false)
  const [working,busy] = useState(false)
  const pages = replyPages(letter,year,list)
  const snapshot = JSON.stringify([blocked,draft.revision,letter,pages,list.map(s=>s.id)])
  const current = useRef('')
  useEffect(() => {
    current.current = snapshot
    allow('');mark('');fail(false)
    return () => {current.current = ''}
  },[snapshot])
  async function run(action:'approve'|'export'|'record') {
    if (working || blocked || !review || draft.revision === undefined) return
    busy(true);fail(false)
    try {
      const version = await versionOf(letter,year,list)
      if (current.current!==snapshot) return
      if (action==='approve') return allow(approved ? '' : version)
      if (version!==approved) return fail(true)
      if (action==='record') {
        const iso = toIsoDate(day)
        if (version !== exported || !iso || iso>todayIso()) return fail(true)
        await draft.save({...letter,sent:{version,day:iso,proof}})
        return
      }
      const zip = await buildPackage(letter,year,draft.revision,version)
      if (current.current!==snapshot) return
      downloadBytes(zip,'application/zip','Antwort-'+year+'.zip')
      mark(version)
    } catch {allow('');mark('');fail(true)}
    finally {busy(false)}
  }
  return <>
    {draft.dirty && <Text style={body}>{label('prepare')}</Text>}
    {letter.confirmed && !draft.dirty && !draft.blocked && letter.year===year && (!letter.years.length || letter.years.includes(year)) && toIsoDate(letter.due) && <Button variant="ghost" onPress={() => deadlineFile(letter)}>{label('reminder')}</Button>}
    <Button testID="office-preview" variant="leise" disabled={working} onPress={() => {set(!review);allow('');mark('')}}>{label('preview')}</Button>
    {review && <View style={gap}>
      {blocked && <Text style={body}>{label('draft')}</Text>}
      {(['reply','index'] as const).map(part => pages[part].map((lines,i) => <View key={part+i}>
        <Text style={body}>{label(part)} · {label('page',{page:i+1})}</Text>
        <Text selectable style={body}>{lines.join('\n')}</Text>
      </View>))}
      <Text style={body}>{label('channel')}</Text>
      {!blocked && <>
        <Chip testID="office-approve" active={!!approved} onPress={() => void run('approve')}>{label('approve')}</Chip>
        <Button testID="office-download" disabled={!approved || working} onPress={() => void run('export')}>{label('download')}</Button>
        {!!exported && <>
          <Text style={body}>{label('downloaded')}</Text>
          <Input value={day} placeholder={label('day')} accessibilityLabel={label('day')} onChange={date} />
          <Input value={proof} placeholder={label('proof')} accessibilityLabel={label('proof')} onChange={reference} />
          <Button disabled={working || !day} onPress={() => void run('record')}>{label('external')}</Button>
        </>}
      </>}
      {error && <Text accessibilityRole="alert" style={body}>{label('error')}</Text>}
    </View>}
  </>
}

function deadlineFile(letter:OfficeLetter) {
  const day = letter.due.replaceAll('-','')
  const stamp = new Date().toISOString().replaceAll(/[-:]/g,'').slice(0,15)+'Z'
  const text = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//SteuerEule//DE','BEGIN:VEVENT',
    'UID:antwort-'+letter.year+'-'+day+'@steuereule.local','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+day,
    'SUMMARY:Antwort ans Finanzamt '+letter.year,'BEGIN:VALARM','TRIGGER:-P7D','ACTION:DISPLAY',
    'DESCRIPTION:Antwort vorbereiten','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n')
  downloadBytes(new TextEncoder().encode(text),'text/calendar','Antwort-'+letter.year+'.ics')
}
