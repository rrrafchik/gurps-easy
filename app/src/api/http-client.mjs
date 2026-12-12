export class ApiError extends Error {
  constructor(message, { status = 0, code = "UNKNOWN_ERROR", details = null, hint = null, payload = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.hint = hint;
    this.payload = payload;
  }
}

function joinUrl(baseUrl, path) {
  const base = String(baseUrl).replace(/\/+$/, "");
  const suffix = String(path).startsWith("/") ? path : `/${path}`;
  return `${base}${suffix}`;
}

async function readPayload(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function createHttpClient({
  baseUrl,
  apiKey,
  getAccessToken = () => null,
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000
}) {
  if (!baseUrl || !apiKey) {
    throw new TypeError("Для HTTP-клиента необходимы baseUrl и публичный apiKey.");
  }
  if (typeof fetchImpl !== "function") {
    throw new TypeError("В этой среде отсутствует fetch.");
  }

  async function request(path, options = {}) {
    const {
      method = "GET",
      headers: suppliedHeaders = {},
      body,
      auth = true,
      signal: externalSignal,
      timeout = timeoutMs
    } = options;

    const headers = new Headers(suppliedHeaders);
    headers.set("apikey", apiKey);
    headers.set("Accept", "application/json");

    if (auth) {
      const token = getAccessToken();
      if (token) headers.set("Authorization", `Bearer ${token}`);
    }

    let requestBody = body;
    if (body !== undefined && body !== null && typeof body !== "string" && !(typeof FormData !== "undefined" && body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
      requestBody = JSON.stringify(body);
    } else if (typeof body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "text/plain;charset=UTF-8");
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = timeout > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeout)
      : null;

    const abortFromCaller = () => controller.abort(externalSignal?.reason);
    if (externalSignal) {
      if (externalSignal.aborted) abortFromCaller();
      else externalSignal.addEventListener("abort", abortFromCaller, { once: true });
    }

    try {
      const response = await fetchImpl(joinUrl(baseUrl, path), {
        method,
        headers,
        body: requestBody,
        signal: controller.signal
      });

      const payload = response.status === 204 ? null : await readPayload(response);
      if (!response.ok) {
        const errorPayload = payload && typeof payload === "object" ? payload : {};
        throw new ApiError(
          errorPayload.message || errorPayload.msg || `Ошибка HTTP ${response.status}`,
          {
            status: response.status,
            code: errorPayload.code || "HTTP_ERROR",
            details: errorPayload.details ?? null,
            hint: errorPayload.hint ?? null,
            payload
          }
        );
      }
      return payload;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (timedOut) {
        throw new ApiError("Время ожидания ответа сервера истекло.", { code: "TIMEOUT" });
      }
      if (externalSignal?.aborted) {
        throw new ApiError("Запрос отменён.", { code: "REQUEST_ABORTED" });
      }
      throw new ApiError("Не удалось связаться с сервером.", {
        code: "NETWORK_ERROR",
        details: error instanceof Error ? error.message : String(error)
      });
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", abortFromCaller);
    }
  }

  return Object.freeze({
    request,
    get: (path, options = {}) => request(path, { ...options, method: "GET" }),
    post: (path, body, options = {}) => request(path, { ...options, method: "POST", body }),
    patch: (path, body, options = {}) => request(path, { ...options, method: "PATCH", body }),
    delete: (path, options = {}) => request(path, { ...options, method: "DELETE" })
  });
}
