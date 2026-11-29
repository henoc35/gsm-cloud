/** Errors carried to the client as { error, code } (messages in French, shown as-is). */
export class HttpError extends Error {
  constructor(public status: number, message: string, public code: string = defaultCode(status), public details?: unknown) { super(message); }
}

function defaultCode(status: number): string {
  return ({ 400: 'bad_request', 401: 'unauthenticated', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 422: 'validation_failed', 429: 'rate_limited' } as Record<number, string>)[status] ?? 'error';
}

export const notFound = (what = 'Ressource') => new HttpError(404, `${what} introuvable`, 'not_found');
export const forbidden = (msg = 'Accès refusé : votre rôle ne permet pas cette action') => new HttpError(403, msg, 'forbidden');
export const conflict = (msg: string, code = 'conflict') => new HttpError(409, msg, code);
export const unprocessable = (msg: string, code = 'validation_failed') => new HttpError(422, msg, code);
