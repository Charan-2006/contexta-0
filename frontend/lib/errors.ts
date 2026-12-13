import { ApiError } from "@/lib/api/client";

export interface UserFacingError {
  title: string;
  message: string;
  /** "warning" = the request was understood but refused or delayed; "error" = it failed. */
  kind: "warning" | "error";
}

function retryAfterSeconds(data: unknown): number | null {
  const value = (data as { retry_after?: unknown } | null | undefined)?.retry_after;
  return typeof value === "number" && value > 0 ? Math.ceil(value) : null;
}

/** Turn any thrown value into text an operator can act on. */
export function describeError(err: unknown, fallback = "Request failed"): UserFacingError {
  if (!(err instanceof ApiError)) {
    return { title: "Error", message: err instanceof Error ? err.message : fallback, kind: "error" };
  }
  switch (err.status) {
    case 0:
    case 502:
    case 503:
    case 504:
      return {
        title: "Backend unreachable",
        message: err.status === 0 ? "The server could not be reached. Check your connection and try again." : err.message,
        kind: "error",
      };
    case 401:
      return { title: "Not signed in", message: err.message || "Your session has expired. Sign in again.", kind: "warning" };
    case 403:
      return { title: "Not allowed", message: err.message || "Your role does not permit this action.", kind: "warning" };
    case 404:
      return { title: "Not found", message: err.message, kind: "error" };
    case 409:
      return { title: "Already changed", message: err.message, kind: "warning" };
    case 422:
      return { title: "Invalid input", message: err.message, kind: "warning" };
    case 429: {
      const wait = retryAfterSeconds(err.data);
      return {
        title: "Rate limit reached",
        message: `Too many requests. ${wait ? `Try again in ${wait} seconds.` : "Wait a minute and try again."}`,
        kind: "warning",
      };
    }
    default:
      return {
        title: err.status >= 500 ? "Server error" : "Request failed",
        message: err.status >= 500 ? `${fallback}. The server reported an error (HTTP ${err.status}).` : err.message || fallback,
        kind: "error",
      };
  }
}

/** One-line form for inline banners: "Not allowed: …". */
export function errorText(err: unknown, fallback = "Request failed"): string {
  const { title, message } = describeError(err, fallback);
  return title === "Error" ? message : `${title}: ${message}`;
}
