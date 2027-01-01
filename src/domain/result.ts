export type DomainErrorCode =
  | "INVALID_ID"
  | "INVALID_ISSUE_KEY"
  | "INVALID_ORDER_KEY"
  | "INVALID_ORDER_BOUNDS"
  | "VALIDATION_ERROR";

export interface DomainError {
  readonly code: DomainErrorCode;
  readonly message: string;
  readonly path?: readonly (string | number)[] | undefined;
}

export type Result<T, E = DomainError> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function mapResult<T, U, E>(
  result: Result<T, E>,
  fn: (value: T) => U,
): Result<U, E> {
  return result.ok ? ok(fn(result.value)) : result;
}

export function andThenResult<T, U, E>(
  result: Result<T, E>,
  fn: (value: T) => Result<U, E>,
): Result<U, E> {
  return result.ok ? fn(result.value) : result;
}

export function unwrapOr<T, E>(result: Result<T, E>, fallback: T): T {
  return result.ok ? result.value : fallback;
}
