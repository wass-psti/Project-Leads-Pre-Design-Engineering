import { createHash, createHmac } from "node:crypto";
import { Injectable, ServiceUnavailableException } from "@nestjs/common";

type StorageConfig = { endpoint: string; publicEndpoint: string; bucket: string; region: string; accessKey: string; secretKey: string; sessionToken?: string };
function config(): StorageConfig {
  const endpoint = process.env.S3_ENDPOINT;
  const bucket = process.env.S3_BUCKET;
  const accessKey = process.env.S3_ACCESS_KEY_ID;
  const secretKey = process.env.S3_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKey || !secretKey) throw new ServiceUnavailableException("Photo storage is not configured.");
  return { endpoint, publicEndpoint: process.env.S3_PUBLIC_ENDPOINT || endpoint, bucket, accessKey, secretKey, region: process.env.S3_REGION || "us-east-1", ...(process.env.S3_SESSION_TOKEN ? { sessionToken: process.env.S3_SESSION_TOKEN } : {}) };
}

const encode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (character) => "%" + character.charCodeAt(0).toString(16).toUpperCase());
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const hmac = (key: string | Buffer, value: string) => createHmac("sha256", key).update(value).digest();

// AWS Signature V4, path-style S3. Sign the exact host/path used by the recipient.
export function presign(settings: StorageConfig, method: "GET" | "PUT" | "DELETE", key: string, now: Date, expires = 300, extra: Record<string, string> = {}) {
  const url = new URL(method === "GET" ? settings.publicEndpoint : settings.endpoint);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new ServiceUnavailableException("Photo storage endpoint configuration is invalid.");
  }
  const path = "/" + [settings.bucket, ...key.split("/").filter(Boolean)].map(encode).join("/");
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = stamp.slice(0, 8);
  const scope = day + "/" + settings.region + "/s3/aws4_request";
  const params: Record<string, string> = {
    ...extra,
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": settings.accessKey + "/" + scope,
    "X-Amz-Date": stamp, "X-Amz-Expires": String(expires), "X-Amz-SignedHeaders": "host"
  };
  if (settings.sessionToken) params["X-Amz-Security-Token"] = settings.sessionToken;
  const query = Object.entries(params).map(([name,value]) => [encode(name), encode(value)] as const).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([name,value]) => name + "=" + value).join("&");
  const request = [method, path, query, "host:" + url.host + "\n", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, hash(request)].join("\n");
  const signingKey = hmac(hmac(hmac(hmac("AWS4" + settings.secretKey, day), settings.region), "s3"), "aws4_request");
  const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  return url.origin + path + "?" + query + "&X-Amz-Signature=" + signature;
}

@Injectable()
export class SitePhotoStorage {
  async put(key: string, bytes: Buffer, mimeType: string) {
    const url = presign(config(), "PUT", key, new Date());
    let response: Response;
    try {
      response = await fetch(url, { method: "PUT", body: new Uint8Array(bytes), headers: { "content-type": mimeType }, signal: AbortSignal.timeout(15000), redirect: "error" });
    } catch {
      throw new ServiceUnavailableException("Photo storage could not be reached.");
    }
    if (!response.ok) throw new ServiceUnavailableException("Photo storage rejected the upload.");
  }

  async remove(key: string) {
    const response = await fetch(presign(config(), "DELETE", key, new Date()), { method: "DELETE", signal: AbortSignal.timeout(15000), redirect: "error" });
    if (!response.ok) throw new Error("Photo storage cleanup failed.");
  }

  downloadUrl(key: string, filename: string, inline = false) {
    return presign(config(), "GET", key, new Date(), 300, {
      "response-content-disposition": (inline ? "inline" : "attachment") + "; filename=\"" + filename.replace(/[^a-zA-Z0-9._-]/g, "_") + "\""
    });
  }
}
