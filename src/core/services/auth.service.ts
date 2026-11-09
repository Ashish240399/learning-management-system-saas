import type { Institution, Role, User } from "../domain/types";
import { AuthError, ForbiddenError } from "../domain/errors";
import type { IRepository } from "../repositories/repository";
import type { KeyValueStore } from "../infrastructure/key-value-store";
import type { EventBus } from "../infrastructure/event-bus";
import type { TenantContext } from "./tenant-context";

export interface Session {
  userId: string;
  institutionId?: string;
  /** Set when a platform owner opens an institution workspace. */
  impersonatorId?: string;
  issuedAt: string;
}

export type PublicUser = Omit<User, "password">;

export interface SessionState {
  user: PublicUser;
  institution: Institution | null;
  impersonator: PublicUser | null;
}

const SESSION_KEY = "lms:session";

export function toPublicUser(user: User): PublicUser {
  const { password: _pw, ...rest } = user;
  void _pw;
  return rest;
}

/**
 * Authentication for the demo. The session lives in a `KeyValueStore`; with a
 * real backend this class is replaced by one using HTTP-only cookies / JWTs and
 * nothing else in the app changes.
 */
export class AuthService {
  constructor(
    private readonly users: IRepository<User>,
    private readonly institutions: IRepository<Institution>,
    private readonly store: KeyValueStore,
    private readonly tenant: TenantContext,
    private readonly events: EventBus,
  ) {}

  private readSession(): Session | null {
    const raw = this.store.get(SESSION_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Session;
    } catch {
      return null;
    }
  }

  private writeSession(session: Session | null) {
    if (session) this.store.set(SESSION_KEY, JSON.stringify(session));
    else this.store.remove(SESSION_KEY);
    this.tenant.set(session?.institutionId);
    this.events.emit({ collection: "session", type: "changed" });
  }

  async login(email: string, password: string): Promise<SessionState> {
    const user = await this.users.findOne({ email: email.trim().toLowerCase() });
    if (!user || user.password !== password) throw new AuthError("Incorrect email or password");
    if (user.status !== "active") throw new AuthError("This account is inactive. Contact your administrator.");
    if (user.institutionId) {
      const inst = await this.institutions.findById(user.institutionId);
      if (!inst) throw new AuthError("Institution not found");
      if (inst.status === "suspended") throw new AuthError(`${inst.name} is currently suspended. Contact support.`);
    }
    this.writeSession({ userId: user.id, institutionId: user.institutionId, issuedAt: new Date().toISOString() });
    return (await this.current())!;
  }

  logout() {
    this.writeSession(null);
  }

  /** Resolve the persisted session (also primes the tenant context). */
  async current(): Promise<SessionState | null> {
    const session = this.readSession();
    if (!session) {
      this.tenant.set(null);
      return null;
    }
    const user = await this.users.findById(session.userId);
    if (!user) {
      this.writeSession(null);
      return null;
    }
    this.tenant.set(session.institutionId);
    const institution = session.institutionId ? await this.institutions.findById(session.institutionId) : null;
    const impersonator = session.impersonatorId ? await this.users.findById(session.impersonatorId) : null;
    return { user: toPublicUser(user), institution, impersonator: impersonator ? toPublicUser(impersonator) : null };
  }

  /** Platform owner → open an institution workspace as its administrator. */
  async impersonate(institutionId: string) {
    const session = this.readSession();
    const actor = session && (await this.users.findById(session.userId));
    if (!actor || actor.role !== "super_admin") throw new ForbiddenError("Only platform owners can open institution workspaces");
    const admin = await this.users.findOne({ institutionId, role: "admin" });
    if (!admin) throw new ForbiddenError("This institution has no administrator yet");
    this.writeSession({ userId: admin.id, institutionId, impersonatorId: actor.id, issuedAt: new Date().toISOString() });
  }

  async stopImpersonating() {
    const session = this.readSession();
    if (!session?.impersonatorId) return;
    this.writeSession({ userId: session.impersonatorId, issuedAt: new Date().toISOString() });
  }

  static homeFor(role: Role) {
    return role === "super_admin" ? "/platform" : "/app";
  }
}
