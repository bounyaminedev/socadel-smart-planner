const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8787').replace(/\/$/, '');

export type ProgramSummary = {
  id: string;
  programDate: string;
  status: 'REVIEW_REQUIRED' | 'VALIDATED' | 'FAILED' | string;
  createdAt: string;
  _count: { entries: number };
};

type ApiErrorBody = { error?: string; code?: string };

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...init.headers
    }
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as ApiErrorBody;
    const error = new Error(body.error || `Erreur serveur (${response.status})`);
    Object.assign(error, { status: response.status, code: body.code });
    throw error;
  }
  return response.json() as Promise<T>;
}

export const api = {
  login: (password: string) => request<{ authenticated: true }>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password })
  }),
  session: () => request<{ authenticated: true }>('/api/v1/auth/session'),
  logout: () => request<{ authenticated: false }>('/api/v1/auth/logout', { method: 'POST' }),
  programs: () => request<{ programs: ProgramSummary[] }>('/api/v1/programs'),
  upload: (files: File[]) => {
    const body = new FormData();
    files.forEach((file) => body.append('images', file));
    return request<{ batchId: string; status: string; accepted: { id: string; originalName: string; size: number }[]; rejected: { name: string; reason: string }[]; message: string }>('/api/v1/sources', {
      method: 'POST',
      body
    });
  }
};
