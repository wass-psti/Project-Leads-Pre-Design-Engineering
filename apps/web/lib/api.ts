export class ApiError extends Error {
  readonly status: number;
  readonly payload: unknown;

  constructor(message: string, status: number, payload: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

const apiBaseUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

function errorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object") return fallback;
  const value = payload as { message?: unknown; detail?: unknown; missing?: unknown };
  if (Array.isArray(value.message)) return value.message.join(", ");
  if (typeof value.message === "string") return value.message;
  if (typeof value.detail === "string") return value.detail;
  if (Array.isArray(value.missing)) return value.missing.join(" ");
  return fallback;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  if (typeof window !== "undefined") {
    const actorId = window.localStorage.getItem("plpde.operatorId");
    if (actorId) headers.set("x-actor-id", actorId);
  }

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      headers,
      cache: "no-store"
    });
  } catch {
    throw new ApiError(
      "Couldn't reach the Project Leads API. Check that the API service is running and try again.",
      0,
      null
    );
  }

  const payload: unknown = response.status === 204
    ? null
    : await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(
      errorMessage(payload, `The request failed with status ${response.status}.`),
      response.status,
      payload
    );
  }

  return payload as T;
}
