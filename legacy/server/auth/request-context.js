import { getRequestProtocol, SESSION_COOKIE_NAME } from './config.js';
import { findSessionUser, isSessionToken } from './sessions.js';

export function getSessionToken(request) {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) return null;

  const matchingCookies = cookieHeader.split(';')
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (matchingCookies.length !== 1) return null;

  const token = matchingCookies[0].slice(SESSION_COOKIE_NAME.length + 1);
  return isSessionToken(token) ? token : null;
}

export function getSessionUser(request, database) {
  return findSessionUser(database, getSessionToken(request));
}

export function isSameOriginRequest(request) {
  const originHeader = request.headers.origin;
  const hostHeader = request.headers.host;
  if (!originHeader || !hostHeader || originHeader === 'null') return false;

  try {
    const origin = new URL(originHeader);
    const expectedOrigin = new URL(`${getRequestProtocol(request)}//${hostHeader}`);
    return (
      (origin.protocol === 'http:' || origin.protocol === 'https:') &&
      !origin.username &&
      !origin.password &&
      !origin.search &&
      !origin.hash &&
      origin.pathname === '/' &&
      origin.origin === expectedOrigin.origin
    );
  } catch {
    return false;
  }
}
