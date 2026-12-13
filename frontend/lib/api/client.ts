/**
 * CONTEXTA - API Client
 * Central HTTP client with JWT token management, auto-refresh on 401,
 * and typed request execution.
 */

const TOKEN_KEY =
  process.env.NEXT_PUBLIC_TOKEN_KEY || "contexta_access_token";
const REFRESH_TOKEN_KEY =
  process.env.NEXT_PUBLIC_REFRESH_TOKEN_KEY || "contexta_refresh_token";
const BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "/api";

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(status: number, message: string, data?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

export class ApiClient {
  private baseUrl: string;
  private isRefreshing: boolean = false;
  private refreshPromise: Promise<string | null> | null = null;

  constructor(baseUrl: string = BASE_URL) {
    // Remove trailing slash from base URL
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  // ─── Token Management ───────────────────────────────────────────────────

  public getAccessToken(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(TOKEN_KEY);
  }

  public getRefreshToken(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  }

  public setTokens(accessToken: string, refreshToken?: string): void {
    if (typeof window === "undefined") return;
    localStorage.setItem(TOKEN_KEY, accessToken);
    if (refreshToken) {
      localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    }
  }

  public clearTokens(): void {
    if (typeof window === "undefined") return;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  }

  public isAuthenticated(): boolean {
    return !!this.getAccessToken();
  }

  // ─── HTTP Requests ──────────────────────────────────────────────────────

  public async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const url = this.buildUrl(endpoint);
    const headers = new Headers(options.headers || {});

    const isAuthEndpoint =
      endpoint.includes("/auth/login") ||
      endpoint.includes("/auth/refresh") ||
      endpoint.includes("/auth/register");

    // Attach Authorization header if token exists and not already provided (skip on login/register/refresh)
    const token = this.getAccessToken();
    if (token && !isAuthEndpoint && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    // Default Content-Type to application/json unless body is FormData / URLSearchParams
    if (
      options.body &&
      !(options.body instanceof FormData) &&
      !(options.body instanceof URLSearchParams) &&
      !headers.has("Content-Type")
    ) {
      headers.set("Content-Type", "application/json");
    }

    const config: RequestInit = {
      ...options,
      headers,
    };

    let response: Response;
    try {
      response = await fetch(url, config);
    } catch (err) {
      throw new ApiError(
        0,
        `Network request failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    // Handle 401 Unauthorized by attempting a token refresh once
    if (response.status === 401 && !isAuthEndpoint) {
      const refreshedToken = await this.tryRefreshToken();
      if (refreshedToken) {
        headers.set("Authorization", `Bearer ${refreshedToken}`);
        try {
          response = await fetch(url, { ...config, headers });
        } catch (err) {
          throw new ApiError(
            0,
            `Network request failed: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
    }

    // Parse response
    if (response.status === 204) {
      return {} as T;
    }

    const contentType = response.headers.get("content-type") || "";
    let data: unknown;
    if (contentType.includes("application/json")) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    } else {
      data = await response.text();
    }

    if (!response.ok) {
      let message = `Request failed with status ${response.status}`;
      if (typeof data === "object" && data !== null) {
        const errObj = data as Record<string, unknown>;
        if (typeof errObj.detail === "string") {
          message = errObj.detail;
        } else if (Array.isArray(errObj.detail)) {
          message = errObj.detail
            .map((d: { msg?: string }) => d.msg || JSON.stringify(d))
            .join("; ");
        } else if (typeof errObj.message === "string") {
          message = errObj.message;
        }
      } else if (typeof data === "string" && data.length > 0) {
        message = data;
      }
      throw new ApiError(response.status, message, data);
    }

    return data as T;
  }

  // ─── Convenience Helpers ────────────────────────────────────────────────

  public get<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: "GET" });
  }

  public post<T>(
    endpoint: string,
    body?: unknown,
    options: RequestInit = {}
  ): Promise<T> {
    const formattedBody =
      body instanceof FormData || body instanceof URLSearchParams
        ? body
        : body !== undefined
        ? JSON.stringify(body)
        : undefined;

    return this.request<T>(endpoint, {
      ...options,
      method: "POST",
      body: formattedBody,
    });
  }

  public put<T>(
    endpoint: string,
    body?: unknown,
    options: RequestInit = {}
  ): Promise<T> {
    const formattedBody =
      body instanceof FormData || body instanceof URLSearchParams
        ? body
        : body !== undefined
        ? JSON.stringify(body)
        : undefined;

    return this.request<T>(endpoint, {
      ...options,
      method: "PUT",
      body: formattedBody,
    });
  }

  public delete<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: "DELETE" });
  }

  // ─── URL Normalization ──────────────────────────────────────────────────

  private buildUrl(endpoint: string): string {
    if (endpoint.startsWith("http://") || endpoint.startsWith("https://")) {
      return endpoint;
    }
    const cleanPath = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    return `${this.baseUrl}${cleanPath}`;
  }

  // ─── Token Refresh ──────────────────────────────────────────────────────

  private async tryRefreshToken(): Promise<string | null> {
    const refreshToken = this.getRefreshToken();
    if (!refreshToken) {
      this.clearTokens();
      return null;
    }

    if (this.isRefreshing && this.refreshPromise) {
      return this.refreshPromise;
    }

    this.isRefreshing = true;
    this.refreshPromise = (async () => {
      try {
        // Token goes in the JSON body (not the URL) so it never lands in logs/history.
        const res = await fetch(`${this.baseUrl}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });

        if (!res.ok) {
          // Only a definite "this token is no good" ends the session. A 429 or an
          // outage must not sign the operator out.
          if ([400, 401, 403, 422].includes(res.status)) this.clearTokens();
          return null;
        }

        const data = await res.json();
        const newAccess = data.access_token;
        const newRefresh = data.refresh_token || refreshToken;
        if (newAccess) {
          this.setTokens(newAccess, newRefresh);
          return newAccess;
        }
        this.clearTokens();
        return null;
      } catch {
        return null; // network failure: keep the tokens and let the caller retry
      } finally {
        this.isRefreshing = false;
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }
}

export const apiClient = new ApiClient();

