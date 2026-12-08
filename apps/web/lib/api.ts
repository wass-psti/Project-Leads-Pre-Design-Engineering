import { hostedSessionMode,restoreSession } from "./hosted-session";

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
  const message = Array.isArray(value.message)
    ? value.message.join(", ")
    : typeof value.message === "string"
      ? value.message
      : typeof value.detail === "string"
        ? value.detail
        : "";
  const missing = Array.isArray(value.missing) ? value.missing.join(" ") : "";
  if (message && missing) return `${message} ${missing}`;
  if (message) return message;
  if (missing) return missing;
  return fallback;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  if (typeof window !== "undefined" && !hostedSessionMode) {
    const actorId = window.localStorage.getItem("plpde.operatorId");
    if (actorId) headers.set("x-actor-id", actorId);
  }

  let response: Response;
  try {
    const send=()=>fetch(`${apiBaseUrl}${path}`,{...init,headers,cache:"no-store"});
    response=await send();
    if(hostedSessionMode&&typeof window!=="undefined"&&response.status===401){
      const priorActor=window.localStorage.getItem("plpde.operatorId");
      const session=await restoreSession();
      if(!session.authenticated)window.dispatchEvent(new Event("plpde:session-ended"));
      else if(session.actor?.id!==priorActor)window.dispatchEvent(new Event("plpde:session-changed"));
      else if(!init.method||init.method.toUpperCase()==="GET")response=await send();
      // Never replay a business mutation automatically.
    }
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
