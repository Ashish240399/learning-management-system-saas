import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { bootstrapRateLimitKey, loginRateLimitKeys, rateLimitAddress } from "@/server/rate-limit";

describe("authentication rate-limit keys", () => {
  it("scopes account throttling to both the normalized account and client address", () => {
    const first = loginRateLimitKeys("user@example.test", "203.0.113.10");
    const second = loginRateLimitKeys("user@example.test", "203.0.113.11");

    expect(first.email).not.toBe(second.email);
    expect(first.address).not.toBe(second.address);
  });

  it("scopes bootstrap throttling to the trusted client address", () => {
    expect(bootstrapRateLimitKey("203.0.113.10")).not.toBe(bootstrapRateLimitKey("203.0.113.11"));
  });

  it("uses the configured proxy address headers consistently", () => {
    const request = new Request("https://app.example.test/api/auth/login", {
      headers: { "x-forwarded-for": "198.51.100.8, 203.0.113.10" },
    });
    expect(rateLimitAddress(request)).toBe("203.0.113.10");
  });

  it("reports a missing proxy client address instead of using a shared global key", () => {
    const request = new Request("https://app.example.test/api/auth/login");
    expect(rateLimitAddress(request)).toBeNull();
  });
});
