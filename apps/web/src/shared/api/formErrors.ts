import { ApiError } from './client';

type ShowToast = (message: string, kind?: 'error' | 'success' | 'info') => void;

/** Plain-English text for any error (API, network or unexpected). */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong. Please try again.';
}

/**
 * One way for every form to show a failed save: messages go next to the fields they belong to,
 * and a toast always says what went wrong (so nothing fails silently, e.g. when the server is unreachable).
 */
export function showFormError(error: unknown, setErrors: (errors: Record<string, string>) => void, showToast: ShowToast): void {
  if (error instanceof ApiError && error.details.length > 0) {
    setErrors(error.fieldErrors());
    showToast(error.details.length > 1 ? 'Some details need fixing — see the messages below.' : error.message, 'error');
    return;
  }
  showToast(errorMessage(error), 'error');
}
