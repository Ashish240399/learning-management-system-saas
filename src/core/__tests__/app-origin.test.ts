import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { sameOriginRequest } from "../../server/auth-security";
import { apiEnabled } from "../../server/data-source";

const post = (origin: string) => new Request("https://internal.invalid/api/auth/login", { method: "POST", headers: { origin } });

describe("production origin checks", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("accepts APP_ORIGIN and this project's Vercel deployment URLs only", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_ORIGIN", "https://campusly.example.test");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_URL", "campusly-abc123-team.vercel.app");
    vi.stubEnv("VERCEL_BRANCH_URL", "campusly-git-main-team.vercel.app");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "campusly.vercel.app");

    expect(sameOriginRequest(post("https://campusly.example.test"))).toBe(true);
    expect(sameOriginRequest(post("https://campusly-abc123-team.vercel.app"))).toBe(true);
    expect(sameOriginRequest(post("https://campusly-git-main-team.vercel.app"))).toBe(true);
    expect(sameOriginRequest(post("https://campusly.vercel.app"))).toBe(true);
    expect(sameOriginRequest(post("https://other-project.vercel.app"))).toBe(false);
    expect(sameOriginRequest(post("http://campusly.vercel.app"))).toBe(false);
  });

  it("ignores VERCEL_* hosts when not running on Vercel", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_ORIGIN", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("VERCEL_URL", "campusly-abc123-team.vercel.app");
    expect(sameOriginRequest(post("https://campusly-abc123-team.vercel.app"))).toBe(false);
  });

  it("enables the API on Vercel without APP_ORIGIN, but never with an invalid one", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MONGODB_URI", "mongodb://localhost:27017");
    vi.stubEnv("MONGODB_DATABASE", "campusly_test");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_URL", "campusly-abc123-team.vercel.app");
    vi.stubEnv("APP_ORIGIN", "");
    expect(apiEnabled()).toBe(true);
    vi.stubEnv("APP_ORIGIN", "http://campusly.example.test");
    expect(apiEnabled()).toBe(false);
  });
});
