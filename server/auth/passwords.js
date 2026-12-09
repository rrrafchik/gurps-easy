import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const SCRYPT_COST = 32_768;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;
const SALT_BYTES = 16;
const DERIVED_KEY_BYTES = 64;
const SCRYPT_MAX_MEMORY_BYTES = 64 * 1024 * 1024;
const DUMMY_SALT = randomBytes(SALT_BYTES);
const DUMMY_HASH = Buffer.alloc(DERIVED_KEY_BYTES);

function deriveKey(password, salt) {
  return scrypt(password, salt, DERIVED_KEY_BYTES, {
    N: SCRYPT_COST,
    r: SCRYPT_BLOCK_SIZE,
    p: SCRYPT_PARALLELIZATION,
    maxmem: SCRYPT_MAX_MEMORY_BYTES
  });
}

export function normalizeUsername(username) {
  if (typeof username !== 'string') return null;

  const displayName = username.trim();
  if (!displayName) return null;

  const normalizedName = displayName.normalize('NFKC').toLowerCase().normalize('NFKC');
  if (!normalizedName) return null;

  return { displayName, normalizedName };
}

export async function hashPassword(password) {
  const salt = randomBytes(SALT_BYTES);
  const key = await deriveKey(password, salt);
  return [
    'scrypt',
    SCRYPT_COST,
    SCRYPT_BLOCK_SIZE,
    SCRYPT_PARALLELIZATION,
    salt.toString('base64url'),
    key.toString('base64url')
  ].join('$');
}

export async function verifyPassword(password, storedHash) {
  let salt = DUMMY_SALT;
  let expectedKey = DUMMY_HASH;
  let hasValidHash = false;

  if (typeof storedHash === 'string') {
    const parts = storedHash.split('$');
    if (
      parts.length === 6 &&
      parts[0] === 'scrypt' &&
      Number(parts[1]) === SCRYPT_COST &&
      Number(parts[2]) === SCRYPT_BLOCK_SIZE &&
      Number(parts[3]) === SCRYPT_PARALLELIZATION
    ) {
      const parsedSalt = Buffer.from(parts[4], 'base64url');
      const parsedKey = Buffer.from(parts[5], 'base64url');
      if (parsedSalt.length === SALT_BYTES && parsedKey.length === DERIVED_KEY_BYTES) {
        salt = parsedSalt;
        expectedKey = parsedKey;
        hasValidHash = true;
      }
    }
  }

  const candidateKey = await deriveKey(password, salt);
  return timingSafeEqual(candidateKey, expectedKey) && hasValidHash;
}
