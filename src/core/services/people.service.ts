import { z } from "zod";
import type { CreateInput, ID, Role, User, UpdateInput } from "../domain/types";
import { ValidationError } from "../domain/errors";
import { CrudService } from "./base.service";
import type { IRepository } from "../repositories/repository";
import type { EventBus } from "../infrastructure/event-bus";
import type { TenantContext } from "./tenant-context";
import { toPublicUser, type PublicUser } from "./auth.service";

export type PersonInput = Omit<CreateInput<User>, "institutionId" | "password" | "status"> & { password?: string; status?: User["status"] };

/**
 * People directory (students, teachers, admins, parents) for the active tenant.
 * Users live in a global collection (emails are unique platform-wide), so this
 * service scopes manually instead of extending TenantCrudService.
 */
export class PeopleService extends CrudService<User> {
  protected readonly entityName = "Person";
  protected readonly schema = z.object({
    name: z.string().trim().min(2, "Name is too short"),
    email: z.email("Enter a valid email"),
    role: z.enum(["admin", "teacher", "student", "parent"]),
  });

  constructor(
    repo: IRepository<User>,
    events: EventBus,
    private readonly tenant: TenantContext,
  ) {
    super(repo, events);
  }

  async listPeople(role?: Role | Role[], extra: Partial<Pick<User, "classId" | "status">> = {}): Promise<PublicUser[]> {
    const users = await this.repo.findAll({ where: { institutionId: this.tenant.require(), role, ...extra }, orderBy: { field: "name" } });
    return users.map(toPublicUser);
  }

  students(classId?: ID) {
    return this.listPeople("student", classId ? { classId } : {});
  }
  teachers() {
    return this.listPeople(["teacher", "admin"]);
  }
  parents() {
    return this.listPeople("parent");
  }

  async person(id: ID): Promise<PublicUser | null> {
    const u = await this.repo.findById(id);
    return u && u.institutionId === this.tenant.require() ? toPublicUser(u) : null;
  }

  async childrenOf(parentId: ID): Promise<PublicUser[]> {
    const institutionId = this.tenant.require();
    const parent = await this.repo.findById(parentId);
    if (parent?.institutionId !== institutionId || !parent.childIds?.length) return [];
    const kids = await this.repo.findAll({ where: { id: parent.childIds, institutionId } });
    return kids.map(toPublicUser);
  }

  async parentsOf(studentId: ID): Promise<PublicUser[]> {
    const parents = await this.listPeople("parent");
    return parents.filter((p) => p.childIds?.includes(studentId));
  }

  async addPerson(input: PersonInput): Promise<PublicUser> {
    const email = input.email.trim().toLowerCase();
    if (await this.repo.findOne({ email })) throw new ValidationError("Another account already uses this email");
    const created = await super.create({
      ...input,
      email,
      institutionId: this.tenant.require(),
      password: input.password || "demo123",
      status: input.status ?? "active",
    });
    return toPublicUser(created);
  }

  async updatePerson(id: ID, patch: UpdateInput<User>): Promise<PublicUser> {
    const current = await this.person(id);
    if (!current) throw new ValidationError("Person not found");
    if (patch.email) {
      patch.email = patch.email.trim().toLowerCase();
      const clash = await this.repo.findOne({ email: patch.email });
      if (clash && clash.id !== id) throw new ValidationError("Another account already uses this email");
    }
    const { institutionId: _i, ...rest } = patch;
    void _i;
    return toPublicUser(await super.update(id, rest));
  }

  async removePerson(id: ID) {
    const current = await this.person(id);
    if (!current) return;
    await super.remove(id);
  }
}
