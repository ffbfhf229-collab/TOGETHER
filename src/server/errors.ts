import "server-only";

/** An error that is safe to show to the member, with an HTTP status. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, fields?: Record<string, string>) => new ApiError(400, "bad_request", message, fields);
export const unauthorized = (message = "Please sign in.") => new ApiError(401, "unauthorized", message);
export const forbidden = (message = "You can't do that.") => new ApiError(403, "forbidden", message);
export const notFound = (message = "Not found.") => new ApiError(404, "not_found", message);
export const conflict = (message: string, fields?: Record<string, string>) => new ApiError(409, "conflict", message, fields);
export const tooMany = (message: string, retryAfterSec?: number) => {
  const e = new ApiError(429, "rate_limited", message);
  (e as ApiError & { retryAfter?: number }).retryAfter = retryAfterSec;
  return e;
};
export const paymentRequired = (message: string) => new ApiError(402, "plan_limit", message);
