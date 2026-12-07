import { describe, expect, it } from "vitest";
import { validatePhoto, photoLimit } from "./site-photos.service.js";
import { presign } from "./site-photo-storage.js";

describe("FR-E4 photo validation and signing", () => {
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR0sAAAAASUVORK5CYII=", "base64");
  it("validates image signature and records a SHA-256 checksum", () => {
    const photo = validatePhoto({ originalname: "../panel.png", mimetype: "image/png", buffer: bytes, size: bytes.length });
    expect(photo.originalName).toBe(".._panel.png");
    expect(photo.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(photo.mimeType).toBe("image/png");
  });
  it("rejects empty, oversized and mismatched files", () => {
    expect(() => validatePhoto(undefined)).toThrow();
    expect(() => validatePhoto({ originalname: "photo.png", mimetype: "image/jpeg", buffer: bytes, size: bytes.length })).toThrow();
    const large = Buffer.alloc(photoLimit + 1);
    expect(() => validatePhoto({ originalname: "photo.png", mimetype: "image/png", buffer: large, size: large.length })).toThrow();
  });
  it("signs the actual host, encoded object key and time-limited query", () => {
    const config = { endpoint: "http://localhost:9000", publicEndpoint: "https://storage.example.test", bucket: "photos", region: "us-east-1", accessKey: "test-key", secretKey: "test-secret" };
    const time = new Date("2026-12-07T06:00:00Z");
    const url = new URL(presign(config, "GET", "site visits/panel #1.png", time));
    expect(url.host).toBe("storage.example.test");
    expect(url.pathname).toBe("/photos/site%20visits/panel%20%231.png");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[a-f0-9]{64}$/);
    expect(presign(config, "GET", "other", time)).not.toBe(url.toString());
  });
});
