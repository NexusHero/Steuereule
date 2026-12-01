// node --test scripts/lib/html-text.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { htmlText } from './html-text.mjs'

test('keeps the text and drops every tag', () => {
  assert.equal(htmlText('<p class="a">Ein<b>kommen</b>steuer <span>1.234,00</span> Euro</p>'), 'Einkommensteuer 1.234,00 Euro')
  assert.equal(htmlText('<p>a</p><p>b</p>', { tagSeparator: ' ' }), ' a  b ')
})

test('drops script and style bodies, however the end tag is written (CodeQL #117, #118)', () => {
  for (const html of [
    'a<script>x = "<b>"</script>b',
    'a<SCRIPT type="text/javascript">x()</SCRIPT>b',
    'a<script>x()</script >b',
    'a<script>x()</script\n>b',
    'a<Style>p { color: red }</sTyLe>b',
    'a<!-- <p>gone</p> -->b',
    'a<!-- x --!>b',
  ]) {
    assert.equal(htmlText(html), 'ab', html)
  }
})

test('leaves no markup behind, even from nested or broken tags (CodeQL #120, #121, #122)', () => {
  for (const html of ['<scr<script>ipt>alert(1)</script>', '<<script>script>alert(1)</script>', 'a<scri<x>pt>b', '<script', 'a<b', '<img src=x onerror=alert(1)//']) {
    const text = htmlText(html)
    assert.ok(!text.includes('<'), `${JSON.stringify(html)} → ${JSON.stringify(text)}`)
  }
})

test('an unterminated script swallows the rest, as a browser would', () => {
  assert.equal(htmlText('a<script>x()'), 'a')
})

test('leaves entities to the caller', () => {
  assert.equal(htmlText('a &lt;b&gt; &amp; c'), 'a &lt;b&gt; &amp; c')
})
