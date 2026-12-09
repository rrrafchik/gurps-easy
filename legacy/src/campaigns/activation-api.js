export class ActivationApiError extends Error {
  constructor(status, code) {
    super('Не удалось активировать право мастера.');
    this.name = 'ActivationApiError';
    this.status = status;
    this.code = code;
  }
}

export async function redeemMasterActivation(code) {
  let response;
  try {
    response = await fetch('/api/master-activation/redeem', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    });
  } catch {
    throw new ActivationApiError(0, 'network_error');
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new ActivationApiError(response.status, 'invalid_response');
  }
  if (!response.ok) throw new ActivationApiError(response.status, payload?.code ?? 'request_failed');
  return payload;
}
