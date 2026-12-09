export class AuthApiError extends Error {
  constructor(kind, status = 0) {
    super(kind === 'network' ? 'Не удалось связаться с сервером.' : 'Сервер вернул неожиданный ответ.');
    this.name = 'AuthApiError';
    this.kind = kind;
    this.status = status;
  }
}

function isSafeUser(user) {
  return Boolean(
    user &&
    (typeof user.id === 'number' || typeof user.id === 'string') &&
    typeof user.username === 'string' &&
    typeof user.createdAt === 'string'
  );
}

async function request(path, options) {
  try {
    return await fetch(path, options);
  } catch {
    throw new AuthApiError('network');
  }
}

async function readUser(response) {
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new AuthApiError('invalid-response', response.status);
  }

  if (!isSafeUser(payload?.user)) {
    throw new AuthApiError('invalid-response', response.status);
  }
  return payload.user;
}

export async function checkCurrentSession() {
  const response = await request('/api/auth/me', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store'
  });

  if (response.status === 401) return null;
  if (!response.ok) throw new AuthApiError('http', response.status);
  return readUser(response);
}

async function sendCredentials(path, credentials) {
  const response = await request(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: credentials.username,
      password: credentials.password
    })
  });

  if (!response.ok) throw new AuthApiError('http', response.status);
  return readUser(response);
}

export function login(credentials) {
  return sendCredentials('/api/auth/login', credentials);
}

export function register(credentials) {
  return sendCredentials('/api/auth/register', credentials);
}

export async function logout() {
  const response = await request('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin'
  });

  if (!response.ok) throw new AuthApiError('http', response.status);
}
