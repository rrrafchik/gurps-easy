import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createCodeAttemptLimiter } from '../server/auth/code-attempt-limiter.js';
import {
  formatShortCode,
  generateAvailableShortCode,
  hashShortCode,
  SHORT_CODE_PATTERN
} from '../server/short-codes.js';
import { copyTextWithFallback, selectTextContents } from '../src/ui/clipboard.js';

describe('четырёхзначные коды', () => {
  it('покрывает весь цифровой диапазон и сохраняет ведущие нули', () => {
    const codes = new Set();
    for (let value = 0; value <= 9999; value += 1) {
      const code = formatShortCode(value);
      assert.match(code, SHORT_CODE_PATTERN);
      assert.equal(code.length, 4);
      codes.add(code);
    }
    assert.equal(codes.size, 10_000);
    assert.equal(formatShortCode(0), '0000');
    assert.equal(formatShortCode(9), '0009');
    assert.equal(formatShortCode(10), '0010');
    assert.equal(formatShortCode(9999), '9999');
    for (const value of ['', '000', '00000', ' 0001', '-001', '+001', '１２３４', 'A123']) {
      assert.equal(SHORT_CODE_PATTERN.test(value), false);
    }
    for (const invalid of [-1, 10_000, 1.5, NaN]) assert.throws(() => formatShortCode(invalid), RangeError);
  });

  it('хеширует только значения точного формата и повторяет генерацию при коллизии', () => {
    assert.equal(hashShortCode('0007').length, 64);
    assert.throws(() => hashShortCode('007'), TypeError);
    assert.throws(() => hashShortCode('10000'), TypeError);
    const values = [7, 8];
    let checks = 0;
    const generated = generateAvailableShortCode((hash) => {
      checks += 1;
      return hash === hashShortCode('0007');
    }, { random: () => values.shift() });
    assert.deepEqual(generated, { code: '0008', hash: hashShortCode('0008') });
    assert.equal(checks, 2);
  });
});

describe('лимит попыток коротких кодов', () => {
  it('ограничивает по IP и аккаунту и снимает лимит после окна', () => {
    const limiter = createCodeAttemptLimiter({ windowMs: 1000, maxAttempts: 2 });
    const firstIp = { socket: { remoteAddress: '192.0.2.10' } };
    const secondIp = { socket: { remoteAddress: '192.0.2.11' } };
    assert.equal(limiter.allow(firstIp, 1, 0), true);
    assert.equal(limiter.allow(firstIp, 2, 1), true);
    assert.equal(limiter.allow(firstIp, 3, 2), false);
    assert.equal(limiter.allow(secondIp, 1, 3), true);
    assert.equal(limiter.allow(secondIp, 1, 4), false);
    assert.equal(limiter.allow(secondIp, 1, 1004), true);
  });
});

describe('копирование кода приглашения', () => {
  function createFakeDocument(copyResult) {
    const children = [];
    const document = {
      body: {
        appendChild(element) { children.push(element); }
      },
      createElement() {
        return {
          style: {},
          setAttribute() {},
          select() {},
          remove() { children.splice(children.indexOf(this), 1); }
        };
      },
      execCommand(command) { assert.equal(command, 'copy'); return copyResult; }
    };
    return { document, children };
  }

  it('использует Clipboard API при наличии', async () => {
    let copied;
    const { document } = createFakeDocument(false);
    const result = await copyTextWithFallback('0042', {
      navigator: { clipboard: { async writeText(text) { copied = text; } } },
      document
    });
    assert.equal(result, true);
    assert.equal(copied, '0042');
  });

  it('использует резервный copy command, включая случай HTTP без Clipboard API', async () => {
    const { document, children } = createFakeDocument(true);
    const result = await copyTextWithFallback('0007', { navigator: {}, document });
    assert.equal(result, true);
    assert.equal(children.length, 0);
  });

  it('сообщает о неудаче при отказе API и резервного способа, чтобы интерфейс выделил код', async () => {
    const { document } = createFakeDocument(false);
    const result = await copyTextWithFallback('0007', {
      navigator: { clipboard: { async writeText() { throw new Error('denied'); } } },
      document
    });
    assert.equal(result, false);
    let selected = false;
    const range = { selectNodeContents(element) { assert.equal(element.textContent, '0007'); } };
    const selection = { removeAllRanges() {}, addRange() { selected = true; } };
    assert.equal(selectTextContents(
      { textContent: '0007' },
      { getSelection: () => selection },
      { createRange: () => range }
    ), true);
    assert.equal(selected, true);
  });
});
