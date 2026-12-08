import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { roleKeys } from "./operation-access.js";
import type { RoleKey } from "./operation-access.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

export type IdentityConfiguration = Readonly<{ origin: string; publishableKey: string; subjects: ReadonlyMap<string,string> }>;
export type VerifiedIdentity = Readonly<{ issuer: string; subject: string; sessionId: string }>;
export type HostedActor = Readonly<{ id: string; role: RoleKey; identity: VerifiedIdentity }>;

function unavailable(): never { throw new ServiceUnavailableException("Hosted identity configuration or provider is unavailable."); }
function unauthorized(): never { throw new UnauthorizedException("A valid authenticated session is required."); }

// Configuration is server-only; no email matching, auto-enrollment or user-supplied roles.
export function identityConfiguration(env: NodeJS.ProcessEnv): IdentityConfiguration {
  if (env.CI === "true" || env.PLPDE_SYNTHETIC_COSTING === "true") return unavailable();
  let origin: URL;
  try { origin = new URL(env.PLPDE_AUTH_PROVIDER_URL ?? ""); } catch { return unavailable(); }
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) return unavailable();
  const publishableKey = env.PLPDE_AUTH_PUBLISHABLE_KEY ?? "";
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) return unavailable();
  let raw: unknown;
  try { raw = JSON.parse(env.PLPDE_AUTH_SUBJECT_MAP ?? ""); } catch { return unavailable(); }
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 10000) return unavailable();
  const subjects = new Map<string,string>(), users = new Set<string>();
  for (const value of raw) {
    const row = record(value);
    if (typeof row?.subject !== "string" || typeof row.userId !== "string" || !uuid.test(row.subject) || !uuid.test(row.userId)) return unavailable();
    const subject = row.subject.toLowerCase(), user = row.userId.toLowerCase();
    if (subjects.has(subject) || users.has(user)) return unavailable();
    subjects.set(subject,user); users.add(user);
  }
  return {origin:origin.origin,publishableKey,subjects};
}

// Claims decoded here are never proof of identity. The configured Auth server
// must independently validate the exact token and return the same subject.
export async function verifyProviderIdentity(config: IdentityConfiguration, authorization: string | undefined, request: typeof fetch = fetch): Promise<VerifiedIdentity> {
  const token = authorization?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i)?.[1];
  if (!token || token.length > 16384) return unauthorized();
  let claims: Record<string,unknown> | null;
  try { claims = record(JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"))); } catch { return unauthorized(); }
  const issuer = config.origin + "/auth/v1";
  const now = Math.floor(Date.now()/1000);
  if (!claims || claims.iss !== issuer || claims.aud !== "authenticated" || claims.role !== "authenticated" ||
      typeof claims.sub !== "string" || !uuid.test(claims.sub) ||
      typeof claims.session_id !== "string" || !uuid.test(claims.session_id) ||
      typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp <= now ||
      (claims.nbf !== undefined && (typeof claims.nbf !== "number" || !Number.isFinite(claims.nbf) || claims.nbf > now)) ||
      claims.is_anonymous === true) return unauthorized();
  let response: Response;
  try {
    response = await request(issuer + "/user", {
      headers: { apikey: config.publishableKey, authorization: "Bearer " + token },
      method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000)
    });
  } catch { return unavailable(); }
  if ([400,401,403,404].includes(response.status)) return unauthorized();
  if (!response.ok) return unavailable();
  let user: Record<string,unknown> | null;
  try { user = record(await response.json()); } catch { return unavailable(); }
  if (!user || user.id !== claims.sub || user.is_anonymous !== false || user.deleted_at ||
      (typeof user.banned_until === "string" && Date.parse(user.banned_until) > Date.now())) return unauthorized();
  return { issuer, subject: claims.sub.toLowerCase(), sessionId: claims.session_id.toLowerCase() };
}

export async function resolveHostedActor(tx: Pick<Prisma.TransactionClient,"user">, config: IdentityConfiguration, identity: VerifiedIdentity): Promise<HostedActor> {
  if (identity.issuer !== config.origin + "/auth/v1") return unauthorized();
  const id = config.subjects.get(identity.subject);
  if (!id) throw new ForbiddenException("This authenticated identity is not enrolled in Project Leads.");
  const user = await tx.user.findFirst({
    where:{id,status:"ACTIVE",archivedAt:null,role:{isActive:true,archivedAt:null}},
    select:{id:true,role:{select:{key:true}}}
  });
  if (!user || !roleKeys.includes(user.role.key as RoleKey)) throw new ForbiddenException("The enrolled application user is unavailable.");
  return { id:user.id, role:user.role.key as RoleKey, identity };
}

// Server-side entry point for a future authenticated guard. All role decisions
// come from the current local user record; provider metadata is not consulted.
export async function authenticateHostedRequest(tx: Pick<Prisma.TransactionClient,"user">, env: NodeJS.ProcessEnv, authorization: string | undefined, request: typeof fetch = fetch) {
  const configuration = identityConfiguration(env);
  return resolveHostedActor(tx,configuration,await verifyProviderIdentity(configuration,authorization,request));
}
