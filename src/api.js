const TOKEN_KEY = 'slipradar_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request(path, options = {}) {
  const token = getStoredToken();
  const res = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  register(payload) {
    return request('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });
  },
  login(payload) {
    return request('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) });
  },
  logout() {
    return request('/api/auth/logout', { method: 'POST' });
  },
  getDashboard(params = {}) {
    const qs = new URLSearchParams();
    if (params.period) qs.set('period', params.period);
    const localMidnight = new Date();
    localMidnight.setHours(0, 0, 0, 0);
    qs.set('todayStart', localMidnight.toISOString());
    if (params.favoritesOnly) qs.set('favoritesOnly', 'true');
    if (params.punterId) qs.set('punterId', String(params.punterId));
    if (params.bookmaker && params.bookmaker !== 'all') qs.set('bookmaker', params.bookmaker);
    if (params.search) qs.set('search', params.search);
    return request(`/api/dashboard?${qs.toString()}`);
  },
  addPunters(payload) {
    return request('/api/punters', { method: 'POST', body: JSON.stringify(payload) });
  },
  updatePunter(id, payload) {
    return request(`/api/punters/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },
  bulkSelect(isSelected) {
    return request('/api/punters/bulk-select', {
      method: 'POST',
      body: JSON.stringify({ is_selected: isSelected })
    });
  },
  deletePunter(id) {
    return request(`/api/punters/${id}`, { method: 'DELETE' });
  },
  clearDemo() {
    return request('/api/demo', { method: 'DELETE' });
  },
  scan(payload = {}) {
    return request('/api/scan', { method: 'POST', body: JSON.stringify(payload) });
  },
  ingestTweets(punterId, tweetsText) {
    return request(`/api/punters/${punterId}/ingest`, {
      method: 'POST',
      body: JSON.stringify({ tweetsText })
    });
  },
  ingestScreenshot(punterId, payload) {
    return request(`/api/punters/${punterId}/ingest-screenshot`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },
  recognizePreview(text, defaultBookmaker) {
    return request('/api/recognize-preview', {
      method: 'POST',
      body: JSON.stringify({ text, defaultBookmaker })
    });
  },
  recognizeScreenshotPreview(imageBase64, defaultBookmaker) {
    return request('/api/recognize-screenshot-preview', {
      method: 'POST',
      body: JSON.stringify({ imageBase64, defaultBookmaker })
    });
  },
  recordCopy(codeId) {
    return request(`/api/codes/${codeId}/copy`, { method: 'POST' });
  },
  getScanLogs(punterId) {
    const qs = punterId ? `?punterId=${punterId}` : '';
    return request(`/api/scan-logs${qs}`);
  },
  saveSettings(payload) {
    return request('/api/settings', { method: 'POST', body: JSON.stringify(payload) });
  }
};
