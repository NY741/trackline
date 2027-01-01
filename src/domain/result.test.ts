import { describe, expect, it } from "vitest";

import {
  andThenResult,
  type DomainError,
  err,
  mapResult,
  ok,
  type Result,
  unwrapOr,
} from "./result.ts";

describe("Result helpers", () => {
  it("constructs ok and err values and maps ok values without mutating err", () => {
    const success: Result<number> = ok(21);
    const mapped = mapResult(success, (n) => n * 2);
    expect(mapped).toEqual({ ok: true, value: 42 });
    expect(unwrapOr(mapped, 0)).toBe(42);

    const failureError: DomainError = {
      code: "INVALID_ID",
      message: "ID cannot be empty",
    };
    const failure: Result<number> = err(failureError);
    expect(mapResult(failure, (n) => n * 2)).toEqual({
      ok: false,
      error: failureError,
    });
    expect(unwrapOr(failure, 99)).toBe(99);
  });

  it("chains dependent computations with andThenResult and short-circuits on first error", () => {
    const parsePositive = (n: number): Result<number> =>
      n > 0
        ? ok(n)
        : err({ code: "VALIDATION_ERROR", message: "Expected positive number" });

    expect(andThenResult(ok(5), (n) => parsePositive(n - 2))).toEqual({
      ok: true,
      value: 3,
    });
    expect(andThenResult(ok(2), (n) => parsePositive(n - 5))).toEqual({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "Expected positive number" },
    });
    const initialErr: Result<number> = err({
      code: "INVALID_ID",
      message: "bad id",
    });
    expect(andThenResult(initialErr, (n) => parsePositive(n))).toEqual(initialErr);
  });
});
