import { createContainer, type ServiceContainer } from "../container";
import type { Institution, UseCaseId } from "../domain/types";

export async function createInstitution(
  c: ServiceContainer,
  slug: string,
  status: Institution["status"] = "active",
) {
  return c.repos.get("institutions").create({
    name: `School ${slug}`,
    slug,
    type: "k12" satisfies UseCaseId,
    plan: "enterprise",
    status,
    enabledModules: [],
    contactEmail: `${slug}@test.edu`,
    academicYear: "2026-27",
    logoColor: "#000000",
    seatLimit: 100,
  });
}

export async function createSchool() {
  const c = createContainer("memory");
  const institution = await createInstitution(c, "test");
  c.tenant.set(institution.id);
  return { c, institution };
}
