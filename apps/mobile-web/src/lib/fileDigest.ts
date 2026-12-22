export const fileDigest = (bytes:ArrayBuffer) => crypto.subtle.digest('SHA-256',bytes)
