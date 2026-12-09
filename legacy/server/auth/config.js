export const MAX_JSON_BODY_BYTES = 16 * 1024;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE_NAME = 'gurps_easy_session';

export function cookieIsSecure(request) {
  return getRequestProtocol(request) === 'https:' || process.env.GURPS_COOKIE_SECURE === 'true';
}

export function getRequestProtocol(request) {
  if (request.socket.encrypted) return 'https:';

  if (process.env.GURPS_TRUST_PROXY === 'true') {
    const forwardedProtocol = request.headers['x-forwarded-proto']
      ?.split(',')[0]
      ?.trim()
      ?.toLowerCase();
    if (forwardedProtocol === 'https') return 'https:';
    if (forwardedProtocol === 'http') return 'http:';
  }

  return 'http:';
}
