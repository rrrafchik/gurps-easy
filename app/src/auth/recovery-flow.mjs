function readParams(value) {
  const raw = String(value || "");
  if (!raw) return new URLSearchParams();
  if (/^[a-z][a-z\\d+.-]*:\/\//i.test(raw)) {
    const url = new URL(raw);
    const query = new URLSearchParams(url.search);
    const fragment = url.hash.replace(/^#/, "");
    const fragmentParams = new URLSearchParams(fragment.includes("?") ? fragment.slice(fragment.indexOf("?") + 1) : fragment.replace(/^\//, ""));
    for (const [key, value] of fragmentParams) if (!query.has(key)) query.set(key, value);
    return query;
  }
  const normalized = raw.replace(/^#/, "");
  const paramsPart = normalized.includes("?") && normalized.startsWith("/")
    ? normalized.slice(normalized.indexOf("?") + 1)
    : normalized.replace(/^\//, "");
  return new URLSearchParams(paramsPart);
}

export function parseRecoveryRedirect(input) {
  const params = readParams(input);
  const type = params.get("type");
  const accessToken = params.get("access_token");
  const code = params.get("code");
  const error = params.get("error_description") || params.get("error") || params.get("error_code");
  if (type !== "recovery" && !accessToken && !code && !error) {
    return { type: null, accessToken: null, code: null, error: null };
  }
  return {
    type: "recovery",
    accessToken: type === "recovery" && accessToken ? accessToken : null,
    code: type === "recovery" || code ? code : null,
    error
  };
}
