import { describe, expect, it } from "vitest";
import { ForbiddenError } from "../domain/errors";
import { InMemoryStore } from "../infrastructure/key-value-store";
import { AuthService } from "../services/auth.service";
import { createInstitution, createSchool } from "./test-support";

describe("tenant-scoped services", () => {
  it("forces the active tenant on create and cannot be widened by a caller filter", async () => {
    const { c, institution } = await createSchool();
    const other = await createInstitution(c, "other");
    expect(other.id).not.toBe(institution.id);
    const created = await c.classes.create({
      name: "Grade 5", section: "A", grade: 5, capacity: 25, institutionId: other.id,
    } as never);

    expect(created.institutionId).toBe(institution.id);
    expect(await c.repos.get("classes").findAll({ where: { institutionId: other.id } })).toEqual([]);
    expect(await c.classes.list({ where: { institutionId: other.id } })).toEqual([created]);
    expect(await c.classes.count()).toBe(1);
  });

  it("hides other tenants' records on reads and blocks updates and deletes", async () => {
    const { c } = await createSchool();
    const other = await createInstitution(c, "other");
    const foreign = await c.repos.get("classes").create({
      institutionId: other.id, name: "Grade 9", section: "A", grade: 9, capacity: 20,
    });

    expect(await c.classes.find(foreign.id)).toBeNull();
    await expect(c.classes.get(foreign.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(c.classes.update(foreign.id, { name: "Changed" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(c.classes.remove(foreign.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await c.repos.get("classes").findById(foreign.id))?.name).toBe("Grade 9");
  });

  it("requires a tenant before tenant-owned reads and writes", async () => {
    const { c } = await createSchool();
    c.tenant.set(null);
    await expect(Promise.resolve().then(() => c.classes.list())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(c.classes.create({ name: "Grade 1", section: "A", grade: 1, capacity: 10 })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("does not reveal a different school's child through a forged parent link", async () => {
    const { c } = await createSchool();
    const parent = await c.people.addPerson({ name: "Parent One", email: "parent@test.edu", role: "parent", childIds: [] });
    const other = await createInstitution(c, "other");
    c.tenant.set(other.id);
    const foreignChild = await c.people.addPerson({ name: "Student Two", email: "student@other.edu", role: "student" });
    await c.repos.get("users").update(parent.id, { childIds: [foreignChild.id] });
    c.tenant.set((await c.repos.get("institutions").findOne({ slug: "test" }))!.id);

    expect(await c.people.childrenOf(parent.id)).toEqual([]);
    expect(await c.people.childrenOf(foreignChild.id)).toEqual([]);
  });
});

describe("authentication and session boundaries", () => {
  it("normalizes login email and never includes passwords in public results", async () => {
    const { c, institution } = await createSchool();
    const user = await c.people.addPerson({ name: "Sam Student", email: " Sam@TEST.edu ", role: "student", password: "secret1" });
    expect("password" in user).toBe(false);
    const session = await c.auth.login(" SAM@test.edu ", "secret1");
    expect(session.user.id).toBe(user.id);
    expect(session.institution?.id).toBe(institution.id);
    expect("password" in session.user).toBe(false);
  });

  it("uses the same generic failure for an unknown account and a wrong password", async () => {
    const { c } = await createSchool();
    const user = await c.people.addPerson({ name: "Sam Student", email: "sam@test.edu", role: "student", password: "secret1" });
    await expect(c.auth.login("missing@test.edu", "secret1")).rejects.toMatchObject({ code: "AUTH" });
    await expect(c.auth.login(user.email, "wrong")).rejects.toMatchObject({ code: "AUTH" });
  });

  it("rejects inactive users and users whose institution is suspended", async () => {
    const { c, institution } = await createSchool();
    await c.people.addPerson({ name: "Inactive User", email: "inactive@test.edu", role: "student", password: "secret1", status: "inactive" });
    await expect(c.auth.login("inactive@test.edu", "secret1")).rejects.toMatchObject({ code: "AUTH" });

    await c.people.addPerson({ name: "Active User", email: "active@test.edu", role: "student", password: "secret1" });
    await c.institutions.setStatus(institution.id, "suspended");
    await expect(c.auth.login("active@test.edu", "secret1")).rejects.toMatchObject({ code: "AUTH" });
  });

  it("clears invalid stored sessions and tenant context on logout", async () => {
    const { c, institution } = await createSchool();
    const user = await c.people.addPerson({ name: "Sam Student", email: "sam@test.edu", role: "student", password: "secret1" });
    const store = new InMemoryStore();
    const auth = new AuthService(c.repos.get("users"), c.repos.get("institutions"), store, c.tenant, c.events);
    await auth.login(user.email, "secret1");
    expect(c.tenant.current).toBe(institution.id);
    auth.logout();
    expect(await auth.current()).toBeNull();
    expect(c.tenant.current).toBeNull();
  });

  it("expires an existing session when its account is disabled or its school is suspended", async () => {
    const { c, institution } = await createSchool();
    const user = await c.people.addPerson({ name: "Sam Student", email: "sam@test.edu", role: "student", password: "secret1" });
    const activeUser = await c.people.addPerson({ name: "Taylor Student", email: "taylor@test.edu", role: "student", password: "secret1" });
    await c.auth.login(user.email, "secret1");
    await c.repos.get("users").update(user.id, { status: "inactive" });
    expect(await c.auth.current()).toBeNull();
    expect(c.tenant.current).toBeNull();

    await c.auth.login(activeUser.email, "secret1");
    await c.institutions.setStatus(institution.id, "suspended");
    expect(await c.auth.current()).toBeNull();
    expect(c.tenant.current).toBeNull();
  });

  it("restricts impersonation to platform owners and restores the owner afterward", async () => {
    const { c, institution } = await createSchool();
    await c.people.addPerson({ name: "Inactive Admin", email: "inactive-admin@test.edu", role: "admin", status: "inactive" });
    const teacher = await c.people.addPerson({ name: "Teacher One", email: "teacher@test.edu", role: "teacher", password: "secret1" });
    await c.auth.login(teacher.email, "secret1");
    await expect(c.auth.impersonate(institution.id)).rejects.toBeInstanceOf(ForbiddenError);
    const owner = await c.repos.get("users").create({
      name: "Platform Owner", email: "owner@example.test", password: "secret1", role: "super_admin", status: "active",
    });
    await expect(c.auth.impersonate(institution.id)).rejects.toBeInstanceOf(ForbiddenError);
    await c.auth.login(owner.email, "secret1");
    await expect(c.auth.impersonate(institution.id)).rejects.toBeInstanceOf(ForbiddenError);
    const admin = await c.repos.get("users").create({
      institutionId: institution.id, name: "School Admin", email: "admin@test.edu", password: "secret1", role: "admin", status: "active",
    });
    await c.auth.impersonate(institution.id);
    expect((await c.auth.current())?.user.id).toBe(admin.id);
    expect((await c.auth.current())?.impersonator?.id).toBe(owner.id);
    await c.auth.stopImpersonating();
    expect((await c.auth.current())?.user.id).toBe(owner.id);
    expect(c.tenant.current).toBeNull();
  });
});
