export class CampaignApiError extends Error {
  constructor(status, code = 'request_failed') {
    super('Не удалось выполнить запрос к кампаниям.');
    this.name = 'CampaignApiError';
    this.status = status;
    this.code = code;
  }
}

async function request(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      ...(body === undefined ? {} : {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
    });
  } catch {
    throw new CampaignApiError(0, 'network_error');
  }

  let payload = null;
  if (response.status !== 204) {
    try {
      payload = await response.json();
    } catch {
      throw new CampaignApiError(response.status, 'invalid_response');
    }
  }
  if (!response.ok) throw new CampaignApiError(response.status, payload?.code);
  return payload;
}

export async function listCampaigns() {
  return request('/api/campaigns');
}

export async function getCampaign(campaignId) {
  return request(`/api/campaigns/${encodeURIComponent(campaignId)}`);
}

export async function getCampaignMembers(campaignId) {
  return request(`/api/campaigns/${encodeURIComponent(campaignId)}/members`);
}

export async function createCampaign(fields) {
  return request('/api/campaigns', { method: 'POST', body: fields });
}

export async function updateCampaign(campaignId, fields) {
  return request(`/api/campaigns/${encodeURIComponent(campaignId)}`, {
    method: 'PATCH',
    body: fields
  });
}

export async function createInvitation(campaignId) {
  return request(`/api/campaigns/${encodeURIComponent(campaignId)}/invitations`, {
    method: 'POST', body: {}
  });
}

export async function listInvitations(campaignId) {
  return request(`/api/campaigns/${encodeURIComponent(campaignId)}/invitations`);
}

export async function revokeInvitation(campaignId, invitationId) {
  return request(`/api/campaigns/${encodeURIComponent(campaignId)}/invitations/${encodeURIComponent(invitationId)}/revoke`, {
    method: 'POST', body: {}
  });
}

export async function redeemCampaignInvitation(code) {
  return request('/api/campaign-invitations/redeem', {
    method: 'POST', body: { code }
  });
}
