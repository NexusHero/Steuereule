// A throwaway chain shaped like Apple's (root, intermediate with Apple's marker OID 1.2.840.113635.100.6.2.1, leaf with
// 1.2.840.113635.100.6.11.1), made with openssl for the tests only: it stands in for Apple's signing chain, whose
// private keys nobody here has. Synthetic, valid for 100 years, never trusted by anything in src.
import { createSign, X509Certificate } from 'node:crypto'

export const TEST_ROOT_DER_BASE64 = 'MIIBiDCCAS6gAwIBAgIUIoIWzuce7FhZjBOhgzLWHLXQu94wCgYIKoZIzj0EAwIwKTEYMBYGA1UEAwwPVGVzdCBBcHBsZSBSb290MQ0wCwYDVQQKDARUZXN0MCAXDTI2MTIwNDE4NDg0M1oYDzIxMjYxMTEwMTg0ODQzWjApMRgwFgYDVQQDDA9UZXN0IEFwcGxlIFJvb3QxDTALBgNVBAoMBFRlc3QwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAAQpj5Y27HdgRkESgwWvrwbeb0xg1ny/XWIdjqur+05RNi3/zoUV9nsOo/+2SNdIVFiwbc6XZutZOloL9pm/hBAgozIwMDAdBgNVHQ4EFgQUhRtvsmkeN/FhCvCgADPSSLD5H58wDwYDVR0TAQH/BAUwAwEB/zAKBggqhkjOPQQDAgNIADBFAiBaB7WoYDYmv1ixxtrtRcnRn7+KPiOAkrw6NdMRi2Ml9AIhAOfsLVC4x4OsHYMvnCpma+5L/9pAXIdhnLf5HZzcNRuG'
export const TEST_INTERMEDIATE_DER_BASE64 = 'MIIBhDCCASmgAwIBAgIUSe4e6pdUIxcsSxMSS80J7z6hVxYwCgYIKoZIzj0EAwIwKTEYMBYGA1UEAwwPVGVzdCBBcHBsZSBSb290MQ0wCwYDVQQKDARUZXN0MCAXDTI2MTIwNDE4NDg0M1oYDzIxMjYxMTEwMTg0ODQzWjAxMSAwHgYDVQQDDBdUZXN0IEFwcGxlIEludGVybWVkaWF0ZTENMAsGA1UECgwEVGVzdDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABIfHnaXNtxSkRVZB8/rDm4VJP5mrmjG0DpxKp/BEiZbh4v2GfjjAqzQ2zD5FWy1exhI4DNrPe79uxzwV8iu3xrOjJTAjMA8GA1UdEwEB/wQFMAMBAf8wEAYKKoZIhvdjZAYCAQQCBQAwCgYIKoZIzj0EAwIDSQAwRgIhAJj8Mp1pUKNOkBBgid5LTITbIfzgculdK1unbTGshCZeAiEAge3PHWipcmAbpTcenmTpaO9dAPNwJEDCQ95sie69Dq4='
export const TEST_LEAF_DER_BASE64 = 'MIIBcjCCARigAwIBAgIUKbxOmGK9XRY/Uew9zWiK6PzDhmYwCgYIKoZIzj0EAwIwMTEgMB4GA1UEAwwXVGVzdCBBcHBsZSBJbnRlcm1lZGlhdGUxDTALBgNVBAoMBFRlc3QwIBcNMjYxMjA0MTg0ODQzWhgPMjEyNjExMTAxODQ4NDNaMCkxGDAWBgNVBAMMD1Rlc3QgQXBwbGUgTGVhZjENMAsGA1UECgwEVGVzdDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABIo9GyZWKGgmyYiikJhDznDUxuDgZMDC0zYqFKAtrnXXpYcG8uiugJ3BPVHMPSUVWy8j8GwyprYgTfqOu4iUDn2jFDASMBAGCiqGSIb3Y2QGCwEEAgUAMAoGCCqGSM49BAMCA0gAMEUCICqHl2dXIqVZ/NqM5yGX20K2giY2wc35VvRRxR8SGzy4AiEA4V5IW8VKyvDSUWVcoMxG45lLuglpF62ZJd9Bwj+hn5U='
export const TEST_LEAF_PRIVATE_KEY_PEM = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgpl+rOQ2oimEmnd9B
0TIy2xCeqlpM6zEWPOHNLj/ZBLuhRANCAASKPRsmVihoJsmIopCYQ85w1Mbg4GTA
wtM2KhSgLa5116WHBvLoroCdwT1RzD0lFVsvI/BsMqa2IE36jruIlA59
-----END PRIVATE KEY-----`

export const testRoot = (): X509Certificate => new X509Certificate(Buffer.from(TEST_ROOT_DER_BASE64, 'base64'))

/** A JWS the way Apple signs transactions and notifications: ES256, the chain in `x5c`. */
export function signAppleJws(payload: Record<string, unknown>, chain: readonly string[] = [TEST_LEAF_DER_BASE64, TEST_INTERMEDIATE_DER_BASE64, TEST_ROOT_DER_BASE64], key = TEST_LEAF_PRIVATE_KEY_PEM): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = `${encode({ alg: 'ES256', x5c: chain })}.${encode(payload)}`
  return `${unsigned}.${createSign('SHA256').update(unsigned).sign({ key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
}
