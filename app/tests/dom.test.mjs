import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { button, card, el, errorText, field, link, notice, selectField } from "../src/core/dom.mjs";

class FakeNode {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = {};
  }
  append(...nodes) { this.children.push(...nodes); }
  prepend(node) { this.children.unshift(node); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  querySelector(selector) {
    if (selector !== ":scope > .form-feedback") return null;
    return this.children.find(node => node.className === "form-feedback") ?? null;
  }
}

const previousDocument = globalThis.document;
const fakeDocument = { createElement: tagName => new FakeNode(tagName) };
beforeEach(() => {
  globalThis.document = fakeDocument;
});
afterEach(() => {
  globalThis.document = previousDocument;
});

test("element, link, button and card helpers create expected semantic elements", () => {
  const paragraph = el("p", "lead", "Описание");
  assert.equal(paragraph.tagName, "p");
  assert.equal(paragraph.className, "lead");
  assert.equal(paragraph.textContent, "Описание");

  const anchor = link("/profile", "Профиль", "nav-link");
  assert.equal(anchor.href, "#/profile");
  assert.equal(anchor.className, "nav-link");

  const submit = button("Сохранить");
  assert.equal(submit.type, "submit");
  assert.equal(submit.className, "button button-primary");

  const panel = card("Персонаж", "Текст карточки");
  assert.equal(panel.tagName, "section");
  assert.deepEqual(panel.children.map(node => node.textContent), ["GURPS Easy", "Персонаж", "Текст карточки"]);
});

test("field helpers preserve values, constraints and options", () => {
  const form = new FakeNode("form");
  const input = field(form, "email", "Email", { type: "email", value: "a@example.com", maxLength: 80 });
  assert.equal(input.tagName, "input");
  assert.equal(input.type, "email");
  assert.equal(input.value, "a@example.com");
  assert.equal(input.maxLength, 80);
  assert.equal(input.required, true);

  const textarea = field(form, "notes", "Заметки", { required: false, rows: 4 });
  assert.equal(textarea.tagName, "textarea");
  assert.equal(textarea.rows, 4);
  assert.equal(textarea.maxLength, 10000);
  assert.equal(textarea.required, false);

  const select = selectField(form, "locale", "Язык", [["ru", "Русский"], ["en", "English"]]);
  assert.equal(select.name, "locale");
  assert.deepEqual(select.children.map(option => [option.value, option.textContent]), [["ru", "Русский"], ["en", "English"]]);
  assert.equal(form.children.length, 3);
});

test("notice creates an accessible region once and replaces its message", () => {
  const panel = new FakeNode("section");
  notice(panel, "Ошибка", "error");
  assert.equal(panel.children.length, 1);
  const region = panel.children[0];
  assert.equal(region.attributes["aria-live"], "polite");
  assert.equal(region.attributes["aria-atomic"], "true");
  assert.equal(region.children[0].attributes.role, "alert");
  assert.equal(region.children[0].textContent, "Ошибка");

  notice(panel, "Готово", "success");
  assert.equal(panel.children.length, 1);
  assert.equal(region.children[0].attributes.role, "status");
  assert.equal(region.children[0].textContent, "Готово");
});

test("errorText maps common auth, permission and network failures", () => {
  assert.equal(errorText(new TypeError("Плохие данные")), "Плохие данные");
  assert.match(errorText({ code: "NETWORK_ERROR" }), /Нет связи/);
  assert.match(errorText({ status: 401 }), /Сессия истекла/);
  assert.match(errorText({ status: 403 }), /Недостаточно прав/);
  assert.match(errorText({ status: 404 }), /не найдена/);
  assert.match(errorText({ status: 429 }), /Слишком много попыток/);
  assert.match(errorText(new Error("unknown")), /Не удалось выполнить/);
});
