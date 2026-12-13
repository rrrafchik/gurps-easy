const PKCE_VERIFIER_KEY = "gurps-easy.auth.pkce-verifier";

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function createPkcePair(cryptoImpl = globalThis.crypto) {
  if (!cryptoImpl?.subtle || !cryptoImpl?.getRandomValues) {
    throw new Error("Браузер не поддерживает безопасное восстановление пароля.");
  }
  const random = new Uint8Array(32);
  cryptoImpl.getRandomValues(random);
  const verifier = base64Url(random);
  const digest = await cryptoImpl.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export function createAuthApi(http, {
  storage = globalThis.localStorage,
  cryptoImpl = globalThis.crypto
} = {}) {
  const request = (path, options = {}) => http.request(path, { ...options, auth: false });

  return Object.freeze({
    signUp({ email, password, displayName }) {
      return request("/auth/v1/signup", {
        method: "POST",
        body: {
          email: String(email).trim(),
          password,
          ...(displayName ? { data: { display_name: String(displayName).trim() } } : {})
        }
      });
    },
    signIn({ email, password }) {
      return request("/auth/v1/token?grant_type=password", {
        method: "POST",
        body: { email: String(email).trim(), password }
      });
    },
    refresh(refreshToken) {
      return request("/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        body: { refresh_token: refreshToken }
      });
    },
    signOut(accessToken) {
      return request("/auth/v1/logout", {
        method: "POST",
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
      });
    },
    getUser(accessToken) {
      return request("/auth/v1/user", {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
      });
    },
    async recoverPassword(email, redirectTo) {
      const { verifier, challenge } = await createPkcePair(cryptoImpl);
      storage?.setItem(PKCE_VERIFIER_KEY, verifier);
      const query = redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : "";
      try {
        return await request(`/auth/v1/recover${query}`, {
          method: "POST",
          body: {
            email: String(email).trim(),
            code_challenge: challenge,
            code_challenge_method: "s256"
          }
        });
      } catch (error) {
        storage?.removeItem(PKCE_VERIFIER_KEY);
        throw error;
      }
    },
    async exchangeRecoveryCode(code) {
      const verifier = storage?.getItem(PKCE_VERIFIER_KEY);
      if (!verifier) throw new Error("Не удалось подтвердить ссылку восстановления. Запросите новое письмо в этом браузере.");
      const session = await request("/auth/v1/token?grant_type=pkce", {
        method: "POST",
        body: { auth_code: code, code_verifier: verifier }
      });
      storage?.removeItem(PKCE_VERIFIER_KEY);
      return session;
    },
    updatePassword(accessToken, password) {
      return request("/auth/v1/user", {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: { password }
      });
    }
  });
}

export { PKCE_VERIFIER_KEY };
