export function el(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function link(path, label, className = "form-link") {
  const node = el("a", className, label);
  node.href = `#${path}`;
  return node;
}

export function notice(container, message, kind = "info") {
  let region = container.querySelector(":scope > .form-feedback");
  if (!region) {
    region = el("div", "form-feedback");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-atomic", "true");
    container.prepend(region);
  }
  const node = el("p", `form-notice notice-${kind}`, message);
  node.setAttribute("role", kind === "error" ? "alert" : "status");
  region.replaceChildren(node);
}

export function errorText(error) {
  if (error instanceof TypeError) return error.message;
  if (error?.code === "NETWORK_ERROR" || error?.code === "TIMEOUT") return "Нет связи с сервером. Повторите попытку.";
  if (error?.status === 401) return "Сессия истекла. Войдите снова.";
  if (error?.status === 403 || error?.code === "42501") return "Недостаточно прав для этого действия.";
  if (error?.status === 404 || error?.code === "P0002") return "Запись не найдена или недоступна.";
  if (error?.status === 429) return "Слишком много попыток. Подождите и повторите.";
  return "Не удалось выполнить действие. Проверьте данные и повторите попытку.";
}

export function field(form, name, label, { type = "text", required = true, value = "", maxLength, rows } = {}) {
  const wrap = el("label", "form-field");
  wrap.append(el("span", "", label));
  const input = rows ? el("textarea", "form-input") : el("input", "form-input");
  input.name = name;
  input.required = required;
  input.value = value;
  if (type !== "text" && !rows) input.type = type;
  if (maxLength) input.maxLength = maxLength;
  if (rows) {
    input.rows = rows;
    input.maxLength = maxLength || 10000;
  }
  wrap.append(input);
  form.append(wrap);
  return input;
}

export function selectField(form, name, label, options) {
  const wrap = el("label", "form-field");
  wrap.append(el("span", "", label));
  const select = el("select", "form-input");
  select.name = name;
  for (const [value, text] of options) {
    const option = el("option", "", text);
    option.value = value;
    select.append(option);
  }
  wrap.append(select);
  form.append(wrap);
  return select;
}

export function button(label, className = "button button-primary") {
  const node = el("button", className, label);
  node.type = "submit";
  return node;
}

export function card(title, description = "") {
  const node = el("section", "hero-card compact-card form-card");
  node.append(el("p", "eyebrow", "GURPS Easy"));
  node.append(el("h1", "", title));
  if (description) node.append(el("p", "lead", description));
  return node;
}
