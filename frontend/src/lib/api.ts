const API_BASE = `${import.meta.env.VITE_API_URL}/api`;

function getToken(): string | null {
  return localStorage.getItem('db_token');
}

export async function api<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 204) return undefined as T;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const authApi = {
  login: (email: string, password: string) =>
    api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  register: (payload: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    companyName: string;
  }) => api('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  me: () => api('/auth/me'),
};

export const dashboardApi = {
  get: () => api('/dashboard'),
};

export const projectsApi = {
  list: () => api('/projects'),
  get: (id: string) => api(`/projects/${id}`),
  create: (data: { name: string; description?: string }) =>
    api('/projects', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) =>
    api(`/projects/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  remove: (id: string) => api(`/projects/${id}`, { method: 'DELETE' }),
};

export const dataSourcesApi = {
  list: (params?: { projectId?: string; role?: string }) => {
    const q = new URLSearchParams(params as any).toString();
    return api(`/datasources${q ? `?${q}` : ''}`);
  },
  get: (id: string) => api(`/datasources/${id}`),
  profile: (id: string) => api(`/datasources/${id}/profile`),
  upload: (file: File, meta: { projectId?: string; role?: string; name?: string }) => {
    const fd = new FormData();
    fd.append('file', file);
    if (meta.projectId) fd.append('projectId', meta.projectId);
    if (meta.role) fd.append('role', meta.role);
    if (meta.name) fd.append('name', meta.name);
    return api('/datasources/upload', { method: 'POST', body: fd });
  },
  update: (id: string, data: { name?: string; role?: 'source' | 'destination' }) =>
    api(`/datasources/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  remove: (id: string) => api(`/datasources/${id}`, { method: 'DELETE' }),
  compare: (sourceId: string, destinationId: string, projectId?: string) =>
    api('/datasources/compare', {
      method: 'POST',
      body: JSON.stringify({ sourceId, destinationId, projectId }),
    }),
  preview: (sourceId: string, rules: any[], limit = 20) =>
    api('/datasources/preview', {
      method: 'POST',
      body: JSON.stringify({ sourceId, rules, limit }),
    }),
  simulate: (payload: {
    sourceId: string;
    destinationId?: string;
    rules: any[];
  }) =>
    api('/datasources/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  report: (payload: {
    sourceId: string;
    destinationId?: string;
    mappingId?: string;
    projectId?: string;
    rules: any[];
    format?: 'json' | 'html';
  }) =>
    api('/datasources/report', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  transform: (payload: {
    sourceId: string;
    rules: any[];
    format?: string;
    projectId?: string;
    mappingId?: string;
    forceExport?: boolean;
  }) =>
    api('/datasources/transform', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};


/** Authenticated file download (sends JWT, triggers browser save) */
export async function downloadFile(url: string, filename?: string): Promise<void> {
  const token = getToken();
  const res = await fetch(url.startsWith('http') ? url : url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  // Prefer server filename from Content-Disposition if present
  let name = filename || 'export';
  const cd = res.headers.get('Content-Disposition');
  if (cd) {
    const m = cd.match(/filename="?([^";]+)"?/i);
    if (m?.[1]) name = m[1];
  }
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}

export const mappingsApi = {
  list: (projectId?: string) =>
    api(`/mappings${projectId ? `?projectId=${projectId}` : ''}`),
  get: (id: string) => api(`/mappings/${id}`),
  update: (id: string, data: any) =>
    api(`/mappings/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (id: string) => api(`/mappings/${id}`, { method: 'DELETE' }),
};
