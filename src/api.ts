const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8787').replace(/\/$/, '');

export type ProgramSummary = {
  id: string;
  programDate: string;
  status: 'REVIEW_REQUIRED' | 'VALIDATED' | 'FAILED' | string;
  createdAt: string;
  _count: { entries: number };
};

export type ScheduleEntry = {
  id: string;
  programId: string;
  region: string;
  city: string;
  sector: string | null;
  startTime: string;
  endTime: string;
  endsNextDay: boolean;
  rawText: string | null;
  reviewStatus: 'PENDING' | 'VALIDATED' | 'REJECTED';
  sourceAssetId: string | null;
  sourcePage: number | null;
  sourceRow: number | null;
  sourceColumn: number | null;
  confidence: number | null;
};

export type ProgramDetail = Omit<ProgramSummary, '_count'> & {
  batchId: string;
  batch: {
    id: string;
    status: string;
    sources: {
      id: string;
      originalName: string;
      mimeType: string;
      size: number;
      sha256: string;
      createdAt: string;
    }[];
  };
  entries: ScheduleEntry[];
};

export type EntryUpdate = Pick<ScheduleEntry,
  'region' | 'city' | 'sector' | 'startTime' | 'endTime' | 'endsNextDay' | 'rawText'
>;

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

async function sourceContent(sourceId: string): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}/api/v1/sources/${sourceId}/content`, {
    credentials: 'include'
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as ApiErrorBody;
    throw new Error(body.error || `Impossible de charger l’image source (${response.status}).`);
  }
  return response.blob();
}

async function programPdf(programId: string): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}/api/v1/programs/${programId}/pdf`, {
    credentials: 'include'
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as ApiErrorBody;
    throw new Error(body.error || `Impossible de générer le PDF (${response.status}).`);
  }
  return response.blob();
}

export const api = {
  login: (password: string) => request<{ authenticated: true }>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password })
  }),
  session: () => request<{ authenticated: true }>('/api/v1/auth/session'),
  logout: () => request<{ authenticated: false }>('/api/v1/auth/logout', { method: 'POST' }),
  programs: () => request<{ programs: ProgramSummary[] }>('/api/v1/programs'),
  program: (programId: string) => request<{ program: ProgramDetail }>(`/api/v1/programs/${programId}`),
  deleteProgram: (programId: string) => request<{ deleted: true; filesPendingCleanup: number; message: string }>(`/api/v1/programs/${programId}`, { method: 'DELETE' }),
  sourceContent,
  programPdf,
  extractBatch: (batchId: string) => request<{ programId: string; programDate: string; entriesCreated: number; warnings: string[] }>(`/api/v1/batches/${batchId}/extract`, { method: 'POST' }),
  updateProgramDate: (programId: string, programDate: string) => request<{ message: string }>(`/api/v1/programs/${programId}`, {
    method: 'PATCH',
    body: JSON.stringify({ programDate })
  }),
  updateEntry: (entryId: string, entry: EntryUpdate) => request<{ entry: ScheduleEntry; message: string }>(`/api/v1/entries/${entryId}`, {
    method: 'PATCH',
    body: JSON.stringify(entry)
  }),
  reviewEntry: (entryId: string, reviewStatus: 'VALIDATED' | 'REJECTED') => request<{ entry: ScheduleEntry }>(`/api/v1/entries/${entryId}/review`, {
    method: 'PATCH',
    body: JSON.stringify({ reviewStatus })
  }),
  validateProgram: (programId: string) => request<{ status: 'VALIDATED'; entriesValidated: number }>(`/api/v1/programs/${programId}/validate`, {
    method: 'POST'
  }),
  upload: (files: File[]) => {
    const body = new FormData();
    files.forEach((file) => body.append('images', file));
    return request<{ batchId: string; status: string; accepted: { id: string; originalName: string; size: number }[]; rejected: { name: string; reason: string }[]; message: string }>('/api/v1/sources', {
      method: 'POST',
      body
    });
  }
};
