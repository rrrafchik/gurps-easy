import { ApiError } from "../api/http-client.mjs";

const STORAGE_KEY = "gurps-easy.auth.refresh-token";

function isInvalidRefresh(error) {
  if (!(error instanceof ApiError)) return false;
  return error.status === 400 || error.status === 401 || error.code === "refresh_token_not_found";
}

function normalizeSession(payload) {
  if (!payload || typeof payload.access_token !== "string" || !payload.access_token) {
    throw new ApiError("Сервер не вернул действительную сессию.", { code: "INVALID_AUTH_RESPONSE" });
  }
  if (typeof payload.refresh_token !== "string" || !payload.refresh_token) {
    throw new ApiError("Сервер не вернул токен обновления.", { code: "INVALID_AUTH_RESPONSE" });
  }
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresIn: Number.isFinite(payload.expires_in) ? payload.expires_in : 3600,
    tokenType: payload.token_type || "bearer",
    user: payload.user || null
  };
}

export function createSessionManager({ authApi, storage = globalThis.localStorage, onChange = () => {}, now = Date.now }) {
  if (!authApi) throw new TypeError("Для менеджера сессии необходим authApi.");

  let accessToken = null;
  let refreshToken = null;
  let user = null;
  let expiresAt = 0;
  let refreshPromise = null;
  let initialized = false;

  function snapshot() {
    return Object.freeze({
      authenticated: Boolean(accessToken && user),
      accessToken,
      user,
      expiresAt,
      initialized
    });
  }

  function publish() {
    onChange(snapshot());
  }

  function persistRefreshToken(token) {
    refreshToken = token;
    if (token) storage?.setItem(STORAGE_KEY, token);
    else storage?.removeItem(STORAGE_KEY);
  }

  function applySession(payload) {
    const session = normalizeSession(payload);
    accessToken = session.accessToken;
    user = session.user;
    expiresAt = now() + Math.max(0, session.expiresIn) * 1000;
    persistRefreshToken(session.refreshToken);
    initialized = true;
    publish();
    return snapshot();
  }

  function clearSession() {
    accessToken = null;
    refreshToken = null;
    user = null;
    expiresAt = 0;
    storage?.removeItem(STORAGE_KEY);
    initialized = true;
    publish();
  }

  async function refreshSession(expectedRefreshToken = refreshToken) {
    if (!expectedRefreshToken) {
      clearSession();
      return null;
    }
    if (refreshToken && refreshToken !== expectedRefreshToken && accessToken) {
      return snapshot();
    }
    if (refreshPromise) return refreshPromise;

    refreshPromise = (async () => {
      try {
        const payload = await authApi.refresh(expectedRefreshToken);
        return applySession(payload);
      } catch (error) {
        if (isInvalidRefresh(error)) clearSession();
        throw error;
      } finally {
        refreshPromise = null;
      }
    })();
    return refreshPromise;
  }

  async function initialize() {
    if (initialized) return snapshot();
    const stored = storage?.getItem(STORAGE_KEY) || null;
    if (!stored) {
      initialized = true;
      publish();
      return snapshot();
    }
    refreshToken = stored;
    try {
      return await refreshSession(stored);
    } catch (error) {
      // Network/server failures do not destroy a potentially valid refresh token.
      if (isInvalidRefresh(error)) return snapshot();
      initialized = true;
      publish();
      throw error;
    }
  }

  async function signIn(credentials) {
    const payload = await authApi.signIn(credentials);
    return applySession(payload);
  }

  async function signUp(details) {
    const payload = await authApi.signUp(details);
    if (payload?.access_token && payload?.refresh_token) return applySession(payload);
    return payload;
  }

  async function signOut() {
    const token = accessToken;
    try {
      if (token) await authApi.signOut(token);
    } finally {
      clearSession();
    }
  }

  async function getValidAccessToken() {
    if (!accessToken) return null;
    if (expiresAt - now() > 30_000) return accessToken;
    const result = await refreshSession();
    return result?.accessToken || null;
  }

  async function requestWithAuth(request) {
    try {
      return await request();
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401 || !refreshToken) throw error;
      const previousRefreshToken = refreshToken;
      await refreshSession(previousRefreshToken);
      if (!accessToken) throw error;
      return request();
    }
  }

  return Object.freeze({
    initialize,
    signIn,
    signUp,
    signOut,
    refresh: () => refreshSession(),
    getValidAccessToken,
    requestWithAuth,
    getAccessToken: () => accessToken,
    getUser: () => user,
    getSnapshot: snapshot
  });
}

export { STORAGE_KEY as SESSION_STORAGE_KEY };
