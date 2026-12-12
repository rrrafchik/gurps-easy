export function createAuthApi(http) {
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
    recoverPassword(email, redirectTo) {
      const query = redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : "";
      return request(`/auth/v1/recover${query}`, {
        method: "POST",
        body: { email: String(email).trim() }
      });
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
