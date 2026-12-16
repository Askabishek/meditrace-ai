const TOKEN_STORAGE_KEY = 'meditrace_local_token';

type TokenResolver = () => Promise<string | null>;

let tokenResolver: TokenResolver = async () => localStorage.getItem(TOKEN_STORAGE_KEY);

export function setApiTokenResolver(resolver: TokenResolver): void {
  tokenResolver = resolver;
}

export function getStoredLocalToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredLocalToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = await tokenResolver();
  const headers = new Headers(options.headers || {});

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const message =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: string }).error)
        : `Request failed with status ${response.status}`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}

export async function fetchProtectedFileBlobUrl(docId: string): Promise<string> {
  const token = await tokenResolver();
  const headers = new Headers();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const response = await fetch(`/api/documents/${docId}/file`, { headers });
  if (!response.ok) {
    throw new ApiError('Unable to load document preview.', response.status);
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}
