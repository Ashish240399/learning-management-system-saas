import { z } from "zod";
import type { Institution, ModuleId, PlanId, UseCaseId, User } from "../domain/types";
import { ValidationError } from "../domain/errors";
import type { IRepository } from "../repositories/repository";
import type { EventBus } from "../infrastructure/event-bus";
import { ModuleCatalog } from "../modules/catalog";
import { CrudService } from "./base.service";
import { addDays } from "../infrastructure/dates";

export interface ProvisionInstitutionInput {
  name: string;
  type: UseCaseId;
  plan: PlanId;
  modules: ModuleId[];
  contactEmail: string;
  phone?: string;
  city?: string;
  country?: string;
  curriculum?: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  trial?: boolean;
}

const COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#14b8a6", "#ef4444"];

export function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

/** Platform-level service used by the SaaS owner to onboard and package institutions. */
export class InstitutionService extends CrudService<Institution> {
  protected readonly entityName = "Institution";
  protected readonly schema = z.object({
    name: z.string().trim().min(2, "Name is too short"),
    slug: z.string().min(2),
    contactEmail: z.email("Enter a valid email"),
    seatLimit: z.number().int().positive(),
  });

  constructor(
    repo: IRepository<Institution>,
    events: EventBus,
    private readonly users: IRepository<User>,
  ) {
    super(repo, events);
  }

  async provision(input: ProvisionInstitutionInput): Promise<{ institution: Institution; admin: User }> {
    if (!input.adminName.trim()) throw new ValidationError("Admin name is required");
    if (!z.email().safeParse(input.adminEmail).success) throw new ValidationError("Enter a valid admin email");
    if (input.adminPassword.length < 12 || input.adminPassword.length > 128) throw new ValidationError("Admin password must be between 12 and 128 characters");
    if (await this.users.findOne({ email: input.adminEmail.toLowerCase() })) throw new ValidationError("A user with this admin email already exists");

    let slug = slugify(input.name);
    if (await this.repo.findOne({ slug })) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;

    const modules = this.ensurePlan(input.plan, ModuleCatalog.resolve(input.modules));
    const count = await this.repo.count();
    const year = new Date().getFullYear();
    const institution = await this.create({
      name: input.name.trim(),
      slug,
      type: input.type,
      plan: input.plan,
      status: input.trial ? "trial" : "active",
      enabledModules: modules,
      contactEmail: input.contactEmail,
      phone: input.phone,
      city: input.city,
      country: input.country ?? "India",
      curriculum: input.curriculum,
      academicYear: `${year}-${String(year + 1).slice(2)}`,
      logoColor: COLORS[count % COLORS.length],
      seatLimit: ModuleCatalog.plan(input.plan).seatLimit,
      trialEndsAt: input.trial ? addDays(14) : undefined,
    });
    const temporaryPasswordExpiresAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const admin = await this.users.create({
      institutionId: institution.id,
      name: input.adminName.trim(),
      email: input.adminEmail.toLowerCase(),
      password: input.adminPassword,
      role: "admin",
      status: "active",
      designation: "Administrator",
      mustChangePassword: true,
      temporaryPasswordExpiresAt,
      temporaryPassword: input.adminPassword,
    });
    // Keep the entered credential in this one-time result so the platform owner
    // can share it during onboarding; the API persists only its hash and encrypted copy.
    admin.password = input.adminPassword;
    this.events.emit({ collection: "users", type: "created", id: admin.id });
    return { institution, admin };
  }

  private ensurePlan(plan: PlanId, modules: ModuleId[]) {
    const blocked = modules.filter((m) => !ModuleCatalog.planIncludes(plan, m));
    if (blocked.length) {
      const names = blocked.map((b) => ModuleCatalog.get(b)?.name).join(", ");
      throw new ValidationError(`${names} ${blocked.length > 1 ? "are" : "is"} not included in the ${ModuleCatalog.plan(plan).name} plan`);
    }
    return modules;
  }

  /** Replace the module set (adds core + required modules automatically). */
  async setModules(id: string, modules: ModuleId[]) {
    const inst = await this.get(id);
    return this.update(id, { enabledModules: this.ensurePlan(inst.plan, ModuleCatalog.resolve(modules)) });
  }

  /** Toggle a single module. Enabling pulls in requirements, disabling cascades to dependents. */
  async toggleModule(id: string, moduleId: ModuleId, enabled: boolean) {
    const inst = await this.get(id);
    const def = ModuleCatalog.get(moduleId);
    if (!def) throw new ValidationError("Unknown module");
    if (def.core && !enabled) throw new ValidationError(`${def.name} is a core module and cannot be disabled`);
    const next = ModuleCatalog.toggle(inst.enabledModules, moduleId, enabled);
    return this.setModules(id, next);
  }

  /** Changing plan drops modules that the new plan does not include. */
  async changePlan(id: string, plan: PlanId) {
    const inst = await this.get(id);
    const kept = ModuleCatalog.resolve(inst.enabledModules.filter((m) => ModuleCatalog.planIncludes(plan, m)));
    return this.update(id, { plan, enabledModules: kept, seatLimit: ModuleCatalog.plan(plan).seatLimit });
  }

  setStatus(id: string, status: Institution["status"]) {
    return this.update(id, { status });
  }

  /** Removes the institution and every record that belongs to it. */
  async deleteWithData(id: string, tenantRepos: IRepository<{ id: string; createdAt: string; updatedAt: string; institutionId: string }>[]) {
    for (const r of tenantRepos) await r.deleteWhere({ institutionId: id });
    await this.users.deleteWhere({ institutionId: id });
    await this.remove(id);
    this.events.emit({ collection: "users", type: "changed" });
  }
}
