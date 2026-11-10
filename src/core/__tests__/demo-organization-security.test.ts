import { describe, expect, it } from "vitest";
import { createContainer } from "../container";
import { DemoOrganizationService } from "../services/demo-organization.service";

describe("server demo credential storage", () => {
  it("stores a hash while returning the generated password once to the caller", async () => {
    const container = createContainer("memory");
    const service = new DemoOrganizationService(
      container.repos,
      container.events,
      async (password) => `hashed:${password}`,
    );

    const result = await service.provision("Temporary school");
    const users = await container.repos.get("users").findAll({ where: { institutionId: result.institution.id } });

    expect(users).toHaveLength(4);
    expect(users.every((user) => user.password === undefined)).toBe(true);
    expect(users.every((user) => user.passwordHash === `hashed:${result.accounts[0].password}`)).toBe(true);
    expect(result.accounts.every((account) => account.password === result.accounts[0].password)).toBe(true);
  });
});
