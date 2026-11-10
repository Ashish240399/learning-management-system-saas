import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { NotFoundError, ValidationError } from "../domain/errors";
import { apiEnabled, errorResponse, isCollection } from "../../server/data-source";

describe("server data-source guards", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("enables the API only for the API driver and requires production database settings", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_DATA_DRIVER", "");
    vi.stubEnv("ENABLE_DEMO_API", "");
    expect(apiEnabled()).toBe(false);
    vi.stubEnv("ENABLE_DEMO_API", "true");
    expect(apiEnabled()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_DATA_DRIVER", "api");
    expect(apiEnabled()).toBe(true);

    vi.stubEnv("NODE_ENV", "production");
    expect(apiEnabled()).toBe(false);
    vi.stubEnv("MONGODB_URI", "mongodb://localhost:27017");
    vi.stubEnv("MONGODB_DATABASE", "campusly_test");
    vi.stubEnv("APP_ORIGIN", "https://lms.example.test");
    expect(apiEnabled()).toBe(true);
    vi.stubEnv("APP_ORIGIN", "http://lms.example.test");
    expect(apiEnabled()).toBe(false);
  });

  it("accepts only known collection names", () => {
    expect(isCollection("users")).toBe(true);
    expect(isCollection("classes")).toBe(true);
    expect(isCollection("__proto__")).toBe(false);
    expect(isCollection("Users")).toBe(false);
    expect(isCollection("")).toBe(false);
  });

  it("maps known domain errors to client statuses and uses a server status for unclassified errors", async () => {
    const missing = errorResponse(new NotFoundError("Record", "missing"));
    const invalid = errorResponse(new ValidationError("Bad input"));
    const unknown = errorResponse(new Error("Failure"));
    expect([missing.status, invalid.status, unknown.status]).toEqual([404, 422, 500]);
    await expect(missing.json()).resolves.toEqual({ error: 'Record "missing" was not found', code: "NOT_FOUND" });
  });
});
