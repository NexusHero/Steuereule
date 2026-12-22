// #755. Run on a local synthetic account only. Each path is driven sequentially in the browser.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderTextPdf, syntheticLstbLines } from '../fixtures/synthetic-documents.mjs'
import { SCENARIO_1_LENA as employee } from '../fixtures/scenarios-2025.fixture.mjs'
import { waitForStromStep, answerBasis, runStandaloneScenario, selectTaxYear2025, leaveStrom } from '../scenarios/helpers/scenario-harness.mjs'
import { startPersona, completeCommute, completeLstbSettled } from '../scenarios/helpers/persona-steps.mjs'

const year = 2025
const running = Number(new Intl.DateTimeFormat('sv-SE',{year:'numeric',timeZone:'Europe/Berlin'}).format(new Date()))
async function run(browser,origin) {
  assert.ok(['localhost','127.0.0.1'].includes(new URL(origin).hostname))
  const {ctx,page} = await startPersona(browser,origin,'five-paths',{
    ...employee.profile,password:employee.password,email:'du+five-'+Date.now()+'@beispiel.de',
  },process.env.FIVE_WIDTH ?? 'l')
  const directory = await mkdtemp(join(tmpdir(),'five-paths-'))
  const id = name => page.getByTestId(name)
  const click = name => id(name).click()
  const fill = (name,value) => id(name).fill(value)
  const text = name => id(name).innerText()
  const goto = path => page.goto(origin+'/app/'+path,{waitUntil:'networkidle'})
  const openReceipts = async () => {
    await goto('')
    await selectTaxYear2025(page)
    await page.getByRole('tab',{name:'Belege'}).click()
  }
  const action = async (label,fn) => {
    const start = Date.now()
    console.log('Starting',label)
    await fn()
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1),'Horizontal overflow '+label)
    console.log('PASS',label,Date.now()-start,'ms')
  }
  const send = async (button,payload) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'),click(button)])
    await chooser.setFiles(payload)
  }
  const save = async (button,area) => {
    const [response] = await Promise.all([page.waitForResponse(r=>r.request().method()==='PUT' && r.url().includes('/entwurf/'+area)),click(button)])
    assert.equal(response.status(),200,area+' save')
    return (await response.json()).payload
  }
  const pdf = async (name,lines) => ({name,mimeType:'application/pdf',buffer:await renderTextPdf(browser,lines)})
  const download = async (name,control) => {
    const [item] = await Promise.all([page.waitForEvent('download',{timeout:20000}),control.click()])
    const path = join(process.env.E2E_SCREENSHOT_DIR ?? directory,name)
    await item.saveAs(path)
    return readFile(path)
  }
  try {
    if (process.env.FIVE_FOLDER === '47') {
      await action('47 files with restart',async()=>{
        await openReceipts()
        const folders = [join(directory,'01'),join(directory,'02')]
        for (const folder of folders) await mkdir(folder)
        for(let i=0;i<40;i++) {
          const doc = await pdf('gift.pdf',['Zuwendungsbestätigung','Aussteller: Stiftung '+(i+1),'Tag der Zuwendung 08.03.2025','Betrag der Zuwendung '+(i+10)+',01 EUR'])
          await writeFile(join(folders[Math.floor(i/20)],String(i%20).padStart(2,'0')+'.pdf'),doc.buffer)
          if (i<3) await writeFile(join(folders[1],'copy-'+i+'.pdf'),doc.buffer)
        }
        for(const n of [1,2]) {
          await writeFile(join(folders[1],'damaged-'+n+'.pdf'),'broken'+n)
          await writeFile(join(folders[1],'excluded-'+n+'.txt'),'excluded'+n)
        }
        const choose = async () => {
          await click('folder-toggle')
          await send('folder-pick',directory)
          await page.getByText(/47 Dateien ·/).first().waitFor()
          assert.match(await text('folder-duplicate'),/· 3$/)
          assert.match(await text('folder-excluded'),/· 2$/)
        }
        await choose()
        let sent = 0
        const seventeenth = page.waitForRequest(r=>r.method()==='POST' && r.url().endsWith('/belege/upload') && ++sent===17,{timeout:150000})
        await click('folder-start')
        await seventeenth
        await click('folder-stop')
        await id('folder-start').waitFor({timeout:30000})
        console.log('After stop',await text('folder-recognized'),await text('folder-failed'))
        assert.match(await text('folder-recognized'),/· 17$/)
        await page.reload({waitUntil:'networkidle'})
        await choose()
        assert.match(await text('folder-recognized'),/· 17$/)
        await click('folder-start')
        await id('folder-start').waitFor({timeout:180000})
        console.log('After reload',await text('folder-recognized'),await text('folder-failed'))
        for(const [state,count] of Object.entries({open:0,recognized:40,failed:2,excluded:2,duplicate:3}))
          assert.equal((await text('folder-'+state)).split(' · ').at(-1),String(count))
      })
      await ctx.close()
      return
    }
    await action('prior',async () => {
      await selectTaxYear2025(page)
      await click('cockpit-interview')
      await answerBasis(page,employee.interview)
      await completeLstbSettled(page, employee.lstb)
      await completeCommute(page, employee.commute)
      await waitForStromStep(page, 'auswahl')
      await leaveStrom(page)
    })
    await action('folder',async () => {
      await openReceipts()
      await click('folder-toggle')
      const sub = join(directory,'2025')
      await mkdir(sub)
      const wage = await pdf('Lohn.pdf',syntheticLstbLines())
      await writeFile(join(sub,'Lohn.pdf'),wage.buffer)
      await writeFile(join(sub,'Kopie.pdf'),wage.buffer)
      const donation = await pdf('Spende.pdf',['Bestätigung über Geldzuwendungen','Musterverein e.V.','Spende vom 01.03.2025','Betrag der Zuwendung 25,01 EUR','Gemeinnützige Zwecke'])
      await writeFile(join(sub,'Spende.pdf'),donation.buffer)
      await send('folder-files',[donation,wage])
      assert.match(await text('folder-summary'),/2 Dateien/)
      await send('folder-pick',directory)
      await page.getByText(/3 Dateien ·/).first().waitFor()
      assert.match(await text('folder-duplicate'),/1/)
      await click('folder-start')
      await click('folder-stop')
      await id('folder-start').waitFor()
      await click('folder-start')
      await id('folder-start').waitFor({timeout:90000})
      assert.match(await text('folder-open'),/0/)
      await click('receipt-decisions')
      await id('decisions-count').waitFor()
      assert.equal(await id('decision-error').count(),0)
    })
    await action('calendar',async () => {
      await goto('steuerjahr/'+year+'/arbeitstage')
      await click('daybook')
      await fill('day-from','02.06.2025')
      await fill('day-to','02.06.2025')
      await click('day-kind-office')
      await click('day-add')
      await fill('day-to','06.06.2025')
      const calendar = ['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:remote','DTSTART;VALUE=DATE:20250603','SUMMARY:Homeoffice Secret','END:VEVENT','END:VCALENDAR',''].join('\r\n')
      await send('day-ics',{name:'kalender.ics',mimeType:'text/calendar',buffer:Buffer.from(calendar)})
      await click('day-stage')
      assert.match(await text('day-total'),/2 Arbeitstage.*Homeoffice 1/)
      const record = await save('day-save','calendar')
      assert.equal(record.days.length,2)
      assert.ok(!JSON.stringify(record).includes('Secret'))
      for(let n=0;n<2;n++) assert.equal((await save('day-apply','calendar')).applied.length,2)
      assert.match((await download('tage.csv',page.getByText('Tagesliste als CSV',{exact:true}))).toString(),/2025-06-03/)
      assert.equal((await download('tage.pdf',page.getByText('Tagesliste als PDF',{exact:true}))).subarray(0,4).toString(),'%PDF')
    })
    await action('comparison',async () => {
      await goto('verlauf/2025')
      await click('compare-open')
      for (const [source,credit,paid,refund] of [['advisor',250,90,40],['office',370,0,70]]) {
        await send('compare-'+source,await pdf(source+'.pdf',['Steuerjahr 2025','Anrechenbare Steuern '+credit,'Vorauszahlungen '+paid,'Erstattung '+refund]))
        await page.getByText(/· Ich habe Jahr und Personen geprüft/).click()
      }
      await click('bridge-advisor-office')
      assert.match(await text('bridge-result'),/30,00.*30,00.*0,00/)
      await click('source-office-anrechnung')
      assert.match(await text('source-quote'),/Steuern 370/)
      await click('bridge-reverse')
      assert.match(await text('bridge-result'),/-30,00/)
      await page.getByText('Annahmen im Steuerfall vergleichen',{exact:true}).click()
      await page.getByText(/Modell für 2025/).first().waitFor()
      await page.getByText('Annahmen ausblenden',{exact:true}).click()
      assert.equal(await page.getByText(/Modell für 2025/).count(),0)
      assert.equal(await id('bridge-result').count(),1)
    })
    await action('planning',async () => {
      await goto('steuerjahr/'+running+'/vorschau')
      await click('plan-toggle')
      await fill('plan-from','01.01.'+running)
      await fill('plan-until','30.06.'+running)
      await fill('plan-pay','4000')
      await page.getByText('Abgerechnet',{exact:true}).first().click()
      await click('plan-add')
      assert.match(await text('plan-current'),/48.000,00/)
      await fill('plan-due','10.09.'+running)
      await fill('plan-set','500')
      await fill('plan-paid','200')
      await click('plan-rate')
      await fill('plan-saved','250,01')
      assert.match(await text('plan-reserve'),/200,00.*300,00.*250,01/)
      await fill('plan-from','01.07.'+running)
      await fill('plan-pay','4000')
      await fill('plan-percent','80')
      await click('plan-try')
      assert.match(await text('plan-alternative'),/43.200,00/)
      assert.match(await text('plan-other-reserve'),/250,01/)
      await click('plan-discard')
      assert.equal(await id('plan-alternative').count(),0)
      const data = await save('plan-save','plan')
      assert.deepEqual(data.rates,[{due:running+'-09-10',set:50000,paid:20000}])
      assert.equal(data.saved,25001)
      assert.equal(data.income.length,1)
    })
    await action('letter',async () => {
      await openReceipts()
      await click('office-entry')
      await click('office-manual')
      await click('office-add')
      await page.getByText('Neu laden und Änderungen verwerfen',{exact:true}).first().click()
      const letter = await pdf('Bitte.pdf',['Finanzamt Musterstadt','Aktenzeichen AB-100/5','Anforderung Einkommensteuer 2025','Bitte reichen Sie folgende Unterlagen ein','1. Lohnsteuerbescheinigung','2. Nachweis der einbehaltenen Lohnsteuer','Frist bis zum 18.06.2026'])
      await send('office-read',letter)
      await click('office-confirm')
      for (const i of [0,1]) {
        await click('office-without-'+i)
        await fill('office-answer-'+i,'Die Auskunft für Łukasz wird gesondert nachgereicht.')
        await click('office-check-'+i)
      }
      const record = await save('office-save','letter')
      assert.equal(record.sent,null)
      assert.equal(record.items.length,2)
      await click('office-preview')
      await click('office-approve')
      const zip = await download('antwort.zip',id('office-download'))
      assert.equal(zip.subarray(0,2).toString(),'PK')
      assert.ok(zip.includes(Buffer.from('01-Antwort.pdf')))
      assert.ok(!zip.includes(Buffer.from('Anlage-01')))
      await fill('office-ref','AB-100/6')
      assert.equal(await id('office-download').count(),0)
      await click('office-confirm')
      const files = page.locator('[data-testid^="office-file-0-"]')
      await files.first().waitFor({timeout:8000})
      const original = (await files.first().getAttribute('data-testid')).slice('office-file-0-'.length)
      for (const i of [0,1]) {
        await click('office-file-'+i+'-'+original)
        await page.getByText('Ausgewählt',{exact:true}).nth(i).waitFor()
        await fill('office-answer-'+i,'Die Auskunft für Łukasz finden Sie in der Anlage.')
        await click('office-check-'+i)
      }
      const updated = await save('office-save','letter')
      assert.equal(updated.items[0].files[0].hash,updated.items[1].files[0].hash)
      await click('office-approve')
      const shared = await download('nachweise.zip',id('office-download'))
      assert.ok(shared.includes(Buffer.from('Anlage-01.pdf')))
      assert.ok(!shared.includes(Buffer.from('Anlage-02')))
      await page.getByPlaceholder(/Tatsächlicher Versandtag/).fill('01.02.2026')
      await page.getByPlaceholder(/Nachweis oder Referenz/).fill('LOKAL-TEST')
      await page.getByText('Externen Versand vermerken',{exact:true}).click()
      await page.getByText(/Keine technische Empfangsbestätigung/).first().waitFor()
    })
    await ctx.close()
  } finally { await rm(directory,{force:true,recursive:true}) }
}

await runStandaloneScenario('SteuerEule 2.0 · five paths',run)
