import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { AuthApiError, checkCurrentSession, login, logout, register } from '../src/auth/auth-api.js';
import { authErrorMessage } from '../src/ui/render.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function response(status, body = null) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      if (body instanceof Error) throw body;
      return body;
    }
  };
}

const user = { id: 7, username: 'Player', createdAt: '2026-01-01T00:00:00.000Z' };

describe('клиентский API авторизации', () => {
  it('показывает отдельные понятные ошибки входа и регистрации', () => {
    assert.equal(authErrorMessage({ status: 401 }, 'login'), 'Неверное имя пользователя или пароль.');
    assert.equal(authErrorMessage({ status: 400 }, 'login'), 'Введите имя пользователя и пароль для входа.');
    assert.equal(authErrorMessage({ status: 400 }, 'register'), 'Проверьте имя пользователя и пароль для регистрации.');
    assert.equal(authErrorMessage({ status: 409 }, 'register'), 'Это имя пользователя уже занято. Выберите другое.');
    assert.equal(authErrorMessage({ status: 500 }, 'register'), 'Не удалось выполнить запрос. Попробуйте ещё раз позже.');
  });

  it('проверяет текущую сессию через same-origin credentials', async () => {
    let captured;
    globalThis.fetch = async (...args) => {
      captured = args;
      return response(200, { user });
    };

    assert.deepEqual(await checkCurrentSession(), user);
    assert.equal(captured[0], '/api/auth/me');
    assert.equal(captured[1].method, 'GET');
    assert.equal(captured[1].credentials, 'same-origin');
    assert.equal(captured[1].cache, 'no-store');
  });

  it('отличает отсутствие сессии от серверной ошибки и недоступности сети', async () => {
    globalThis.fetch = async () => response(401, { error: 'ignored' });
    assert.equal(await checkCurrentSession(), null);

    globalThis.fetch = async () => response(503);
    await assert.rejects(checkCurrentSession(), (error) => {
      assert.ok(error instanceof AuthApiError);
      assert.equal(error.kind, 'http');
      assert.equal(error.status, 503);
      return true;
    });

    globalThis.fetch = async () => { throw new Error('network internals'); };
    await assert.rejects(checkCurrentSession(), (error) => {
      assert.ok(error instanceof AuthApiError);
      assert.equal(error.kind, 'network');
      assert.equal(error.message.includes('network internals'), false);
      return true;
    });
  });

  it('посылает на регистрацию и вход только имя и пароль', async () => {
    const calls = [];
    globalThis.fetch = async (...args) => {
      calls.push(args);
      return response(200, { user });
    };

    const credentials = { username: 'Player', password: 'secret', role: 'master', user_id: 999 };
    assert.deepEqual(await login(credentials), user);
    assert.deepEqual(await register(credentials), user);

    assert.deepEqual(calls.map(([path]) => path), ['/api/auth/login', '/api/auth/register']);
    for (const [, options] of calls) {
      assert.equal(options.method, 'POST');
      assert.equal(options.credentials, 'same-origin');
      assert.equal(options.headers['Content-Type'], 'application/json');
      assert.deepEqual(JSON.parse(options.body), { username: 'Player', password: 'secret' });
    }
  });

  it('выходит через same-origin POST и не использует Web Storage', async () => {
    let captured;
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: new Proxy({}, {
        get() { throw new Error('Web Storage must not be accessed by auth API'); }
      })
    });
    globalThis.fetch = async (...args) => {
      captured = args;
      return response(204);
    };

    try {
      await logout();
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
      else delete globalThis.window;
    }

    assert.equal(captured[0], '/api/auth/logout');
    assert.equal(captured[1].method, 'POST');
    assert.equal(captured[1].credentials, 'same-origin');
    assert.equal(Object.hasOwn(captured[1], 'body'), false);
  });

  it('возвращает только безопасную ошибку, если ответ сервера некорректен', async () => {
    globalThis.fetch = async () => response(200, new SyntaxError('sensitive backend details'));
    await assert.rejects(login({ username: 'Player', password: 'secret' }), (error) => {
      assert.ok(error instanceof AuthApiError);
      assert.equal(error.kind, 'invalid-response');
      assert.equal(error.message.includes('sensitive backend details'), false);
      return true;
    });
  });
});
