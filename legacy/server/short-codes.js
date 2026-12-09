import { createHash, randomInt } from 'node:crypto';

export const SHORT_CODE_PATTERN = /^\d{4}$/u;
export const SHORT_CODE_SPACE = 10_000;
const DEFAULT_MAX_ATTEMPTS = 100;

export function formatShortCode(value) {
  if (!Number.isInteger(value) || value < 0 || value >= SHORT_CODE_SPACE) {
    throw new RangeError('Значение кода должно быть целым числом от 0 до 9999.');
  }
  return String(value).padStart(4, '0');
}

export function hashShortCode(code) {
  if (typeof code !== 'string' || !SHORT_CODE_PATTERN.test(code)) {
    throw new TypeError('Ожидается четырёхзначный цифровой код.');
  }
  return createHash('sha256').update(code, 'utf8').digest('hex');
}

export function generateAvailableShortCode(isHashTaken, {
  random = () => randomInt(0, SHORT_CODE_SPACE),
  maxAttempts = DEFAULT_MAX_ATTEMPTS
} = {}) {
  if (typeof isHashTaken !== 'function') throw new TypeError('Нужна проверка занятости хеша кода.');
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new RangeError('Некорректное число попыток генерации.');

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const code = formatShortCode(random());
    const hash = hashShortCode(code);
    if (!isHashTaken(hash)) return { code, hash };
  }
  throw new Error('Не удалось подобрать свободный четырёхзначный код после нескольких попыток.');
}
