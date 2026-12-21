import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const deriveKey = promisify(scrypt)
const options = { N: 2 ** 15, r: 8, p: 3, maxmem: 40 * 1024 * 1024 }
const keyLength = 64

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const hash = await deriveKey(password, salt, keyLength, options)
  return { salt, hash: hash.toString('hex') }
}

export async function passwordMatches(password, user) {
  // Run the same derivation for an unknown username.
  const salt = user?.salt ?? '0'.repeat(32)
  const storedHash = Buffer.from(user?.passwordHash ?? '0'.repeat(keyLength * 2), 'hex')
  const hash = await deriveKey(password, salt, keyLength, options)
  return timingSafeEqual(hash, storedHash) && Boolean(user)
}
