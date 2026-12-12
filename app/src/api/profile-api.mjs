export function createProfileApi(http, session = null) {
  function requireUserId(userId) {
    if (typeof userId !== "string" || !userId) {
      throw new TypeError("Для работы с профилем необходим идентификатор текущего пользователя.");
    }
    return encodeURIComponent(userId);
  }
  const run = request => session ? session.requestWithAuth(request) : request();

  return Object.freeze({
    async getCurrent(userId) {
      const id = requireUserId(userId);
      const rows = await run(() => http.get(
        `/rest/v1/profiles?id=eq.${id}&select=id,display_name,locale,avatar_path,created_at,updated_at`
      ));
      return Array.isArray(rows) ? rows[0] || null : rows;
    },
    async updateCurrent(userId, { displayName, locale, avatarPath } = {}) {
      const id = requireUserId(userId);
      const patch = {};
      if (displayName !== undefined) patch.display_name = String(displayName).trim();
      if (locale !== undefined) patch.locale = locale;
      if (avatarPath !== undefined) patch.avatar_path = avatarPath;
      if (Object.keys(patch).length === 0) throw new TypeError("Не указаны поля профиля для изменения.");
      const rows = await run(() => http.patch(`/rest/v1/profiles?id=eq.${id}`, patch, {
        headers: { Prefer: "return=representation" }
      }));
      return Array.isArray(rows) ? rows[0] || null : rows;
    }
  });
}
