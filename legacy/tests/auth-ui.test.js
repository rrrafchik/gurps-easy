import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bindEvents } from '../src/ui/events.js';
import { renderApp } from '../src/ui/render.js';

class FakeElement {
  constructor(tagName = 'DIV', dataset = {}) {
    this.tagName = tagName;
    this.dataset = dataset;
    this.value = '';
    this.disabled = false;
    this.readOnly = false;
    this.textContent = '';
    this.attributes = {};
  }

  closest(selector) {
    if (selector === '[data-auth-field]' && this.dataset.authField) return this;
    if (selector === 'form[data-action]' && this.tagName === 'FORM' && this.dataset.action) return this;
    if (selector === 'button[data-action], a[data-action]' && ['BUTTON', 'A'].includes(this.tagName) && this.dataset.action) return this;
    return null;
  }

  setAttribute(name, value) { this.attributes[name] = value; }
}

class FakeRoot extends FakeElement {
  constructor() {
    super();
    this.dataset = {};
    this.listeners = new Map();
    this.innerHTMLWrites = 0;
    this.controls = [];
    this.username = null;
    this.password = null;
    this.submit = null;
    this.switchView = null;
    this.error = null;
  }

  set innerHTML(markup) {
    this.markup = markup;
    this.innerHTMLWrites += 1;
    this.username = new FakeElement('INPUT', { authField: 'username' });
    this.password = new FakeElement('INPUT', { authField: 'password' });
    this.submit = new FakeElement('BUTTON', { submitButton: '' });
    this.switchView = new FakeElement('BUTTON', {
      action: markup.includes('data-action="show-login"') ? 'show-login' : 'show-register'
    });
    this.error = new FakeElement('P', { authError: '' });
    this.controls = [this.username, this.password, this.submit, this.switchView];
  }

  get innerHTML() { return this.markup; }
  addEventListener(type, handler) { this.listeners.set(type, handler); }
  contains() { return true; }

  querySelector(selector) {
    return ({
      '[name="username"]': this.username,
      '[name="password"]': this.password,
      '[data-submit-button]': this.submit,
      '[data-auth-error]': this.error
    })[selector] ?? null;
  }

  querySelectorAll() { return this.controls; }

  dispatch(type, target) {
    let prevented = false;
    this.listeners.get(type)?.({
      target,
      preventDefault() { prevented = true; }
    });
    return prevented;
  }
}

function makeState() {
  return {
    auth: {
      status: 'anonymous', view: 'register', username: '', password: '',
      pending: false, error: '', user: null
    },
    campaigns: { pending: false, activation: { pending: false }, invitations: { pending: false }, join: { pending: false } },
    connection: null
  };
}

function withDocument(callback) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const document = { activeElement: null, querySelector: () => null };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
  try { callback(document); }
  finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete globalThis.document;
  }
}

describe('форма авторизации', () => {
  it('обрабатывает ввод без submit и сохраняет фокус и значения между рендерами', () => {
    withDocument((document) => {
      const root = new FakeRoot();
      const state = makeState();
      const actions = [];
      renderApp(root, state);
      bindEvents(root, (...args) => actions.push(args), (field, value) => {
        state.auth[field] = value;
      });

      const originalUsername = root.username;
      document.activeElement = originalUsername;
      originalUsername.value = 'Игрок';
      root.dispatch('input', originalUsername);
      assert.equal(state.auth.username, 'Игрок');
      assert.equal(root.innerHTMLWrites, 1);
      assert.equal(document.activeElement, originalUsername);
      assert.deepEqual(actions, []);

      const originalPassword = root.password;
      document.activeElement = originalPassword;
      originalPassword.value = 'пароль';
      root.dispatch('input', originalPassword);
      assert.equal(state.auth.password, 'пароль');
      assert.equal(root.innerHTMLWrites, 1);
      assert.equal(document.activeElement, originalPassword);

      renderApp(root, state);
      assert.equal(root.username, originalUsername);
      assert.equal(root.password, originalPassword);
      assert.equal(root.username.value, 'Игрок');
      assert.equal(root.password.value, 'пароль');
    });
  });

  it('при ожидании запроса не отключает сфокусированное поле и восстанавливает его после переключения экранов', () => {
    withDocument((document) => {
      const root = new FakeRoot();
      const state = makeState();
      renderApp(root, state);
      bindEvents(root, (action) => {
        if (action !== 'show-login' && action !== 'show-register') return;
        state.auth.view = action === 'show-register' ? 'register' : 'login';
        state.auth.error = '';
        renderApp(root, state);
      });
      const username = root.username;
      username.value = 'Player';
      state.auth.username = 'Player';
      const password = root.password;
      password.value = 'secure password';
      state.auth.password = 'secure password';
      document.activeElement = password;

      state.auth.pending = true;
      renderApp(root, state);
      assert.equal(root.password, password);
      assert.equal(password.disabled, false);
      assert.equal(password.readOnly, true);
      assert.equal(root.submit.disabled, true);
      assert.equal(document.activeElement, password);

      state.auth.pending = false;
      renderApp(root, state);
      const switchButton = root.switchView;
      document.activeElement = switchButton;
      root.dispatch('click', switchButton);
      assert.equal(root.innerHTMLWrites, 2);
      assert.match(root.markup, /С возвращением/u);

      document.activeElement = root.switchView;
      root.dispatch('click', root.switchView);
      assert.equal(root.innerHTMLWrites, 3);
      assert.equal(root.username.value, 'Player');
      assert.equal(root.password.value, 'secure password');
    });
  });

  it('отправляет действие только при submit и предотвращает браузерную отправку формы', () => {
    const root = new FakeRoot();
    const actions = [];
    bindEvents(root, (...args) => actions.push(args));
    const field = new FakeElement('INPUT', { authField: 'username' });
    field.value = 'Player';
    root.dispatch('input', field);
    assert.equal(actions.length, 0);

    const form = new FakeElement('FORM', { action: 'register' });
    root.dispatch('click', form);
    assert.equal(actions.length, 0);
    const defaultPrevented = root.dispatch('submit', form);
    assert.equal(defaultPrevented, true);
    assert.equal(actions.length, 1);
    assert.equal(actions[0][0], 'register');
    assert.equal(actions[0][1].form, form);
  });
});
