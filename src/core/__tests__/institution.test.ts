import { describe, expect, it } from "vitest";
import { createInstitution, createSchool } from "./test-support";

describe("institution lifecycle", () => {
  it("provisions an institution and its administrator with normalized input", async () => {
    const { c } = await createSchool();
    const provisioned = await c.institutions.provision({
      name: "  North Star School  ",
      type: "k12",
      plan: "growth",
      modules: [],
      contactEmail: "office@northstar.test",
      adminName: "  Alex Admin  ",
      adminEmail: "ADMIN@NORTHSTAR.TEST",
      adminPassword: "Strong-Passphrase-2026!",
      trial: true,
    });
    expect(provisioned.institution.name).toBe("North Star School");
    expect(provisioned.institution.slug).toMatch(/^north-star-school/);
    expect(provisioned.institution.status).toBe("trial");
    expect(provisioned.institution.trialEndsAt).toBeTruthy();
    expect(provisioned.admin).toMatchObject({ name: "Alex Admin", email: "admin@northstar.test", role: "admin" });
  });

  it("rejects invalid administrator email, short passwords, and reused emails", async () => {
    const { c } = await createSchool();
    const input = {
      name: "New Academy", type: "k12" as const, plan: "starter" as const, modules: [],
      contactEmail: "office@academy.test", adminName: "Admin", adminEmail: "admin@academy.test", adminPassword: "Strong-Passphrase-2026!",
    };
    await expect(c.institutions.provision({ ...input, adminEmail: "not-an-email" })).rejects.toThrow(/valid admin email/);
    await expect(c.institutions.provision({ ...input, adminPassword: "short" })).rejects.toThrow(/12 and 128/);
    await c.institutions.provision(input);
    await expect(c.institutions.provision({ ...input, name: "Second Academy" })).rejects.toThrow(/already exists/);
  });

  it("uses unique slugs for similarly named institutions", async () => {
    const { c } = await createSchool();
    const input = {
      name: "North Star", type: "k12" as const, plan: "starter" as const, modules: [],
      contactEmail: "office@northstar.test", adminName: "Admin", adminEmail: "admin@northstar.test", adminPassword: "Strong-Passphrase-2026!",
    };
    const first = await c.institutions.provision(input);
    const second = await c.institutions.provision({ ...input, adminEmail: "admin2@northstar.test" });
    expect(second.institution.slug).not.toBe(first.institution.slug);
    expect(second.institution.slug).toMatch(/^north-star-/);
  });

  it("deletes only the selected school's records and users", async () => {
    const { c, institution } = await createSchool();
    const localUser = await c.people.addPerson({ name: "Local Student", email: "local@test.edu", role: "student" });
    const localClass = await c.classes.create({ name: "Grade 2", section: "A", grade: 2, capacity: 20 });
    const other = await createInstitution(c, "other");
    const foreignUser = await c.repos.get("users").create({ institutionId: other.id, name: "Foreign Student", email: "foreign@test.edu", password: "secret1", role: "student", status: "active" });
    const foreignClass = await c.repos.get("classes").create({ institutionId: other.id, name: "Grade 9", section: "A", grade: 9, capacity: 25 });

    await c.deleteInstitution(institution.id);
    expect(await c.repos.get("institutions").findById(institution.id)).toBeNull();
    expect(await c.repos.get("users").findById(localUser.id)).toBeNull();
    expect(await c.repos.get("classes").findById(localClass.id)).toBeNull();
    expect(await c.repos.get("users").findById(foreignUser.id)).not.toBeNull();
    expect(await c.repos.get("classes").findById(foreignClass.id)).not.toBeNull();
  });
});
