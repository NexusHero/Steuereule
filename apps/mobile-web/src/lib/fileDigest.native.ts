import * as Crypto from 'expo-crypto'

export const fileDigest = (bytes:ArrayBuffer) => Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256,new Uint8Array(bytes))
