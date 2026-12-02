import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cookieJar, euro } from './bmf-form.mjs'

test('euro reads the German notation of the BMF result pages', () => {
  assert.equal(euro('1.234,56'), 1234.56)
  assert.equal(euro('0,00'), 0)
  assert.equal(euro('10.112'), 10112)
})

test('the cookie jar keeps the last value of each cookie and sends them all', () => {
  const jar = cookieJar()
  const response = (cookies) => ({ headers: { getSetCookie: () => cookies } })
  jar.store(response(['JSESSIONID=abc; Path=/; HttpOnly', 'route=r1=x; Secure']))
  jar.store(response(['JSESSIONID=def; Path=/']))
  assert.equal(jar.header(), 'JSESSIONID=def; route=r1=x')
  jar.store({ headers: {} })
  assert.equal(jar.header(), 'JSESSIONID=def; route=r1=x')
})
