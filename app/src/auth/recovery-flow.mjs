export function parseRecoveryRedirect(hash) {
  const raw = String(hash || "").replace(/^#/, "");
  if (!raw || raw.startsWith("/")) return { type: null, accessToken: null, error: null };
  const params = new URLSearchParams(raw);
  const type = params.get("type");
  const accessToken = params.get("access_token");
  const error = params.get("error_description") || params.get("error");
  if (type !== "recovery" && !error) return { type: null, accessToken: null, error: null };
  return {
    type: type === "recovery" ? "recovery" : null,
    accessToken: type === "recovery" && accessToken ? accessToken : null,
    error
  };
}
