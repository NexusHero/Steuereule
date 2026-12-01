// node --test scripts/elster-lines/download.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { captureUrl } from './download-formulare.mjs'
import { withoutTags } from './elster-help.mjs'

const LETTER = 'https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/x.pdf'

test('a capture address is built only from a timestamp and the letter’s own address (CodeQL #140)', () => {
  assert.equal(captureUrl(`20240101120000 ${LETTER}?__blob=publicationFile application/pdf 200`, LETTER), `https://web.archive.org/web/20240101120000id_/${LETTER}?__blob=publicationFile`)
  for (const row of [
    `20240101120000 ${LETTER} text/html 200`,
    `20240101120000 ${LETTER} application/pdf 404`,
    `2024 ${LETTER} application/pdf 200`,
    `../../evil ${LETTER} application/pdf 200`,
    '20240101120000 https://evil.example/x.pdf application/pdf 200',
    '',
  ]) {
    assert.equal(captureUrl(row, LETTER), null, row)
  }
})

test('the help text keeps no tag, however tags are nested (CodeQL #121)', () => {
  assert.equal(withoutTags('<scr<b>ipt>alert(1)</script>'), 'alert(1)')
  assert.equal(withoutTags('<<b>b>x'), 'x')
  assert.equal(withoutTags('<p class="a">Gewinn <em>aus</em> Gewerbebetrieb</p>'), 'Gewinn aus Gewerbebetrieb')
})
