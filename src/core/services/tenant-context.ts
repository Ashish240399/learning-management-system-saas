import { ForbiddenError } from "../domain/errors";
import type { ID } from "../domain/types";

/** Holds the institution the current request / session operates on. */
export class TenantContext {
  private institutionId: ID | null = null;

  set(id: ID | null | undefined) {
    this.institutionId = id ?? null;
  }
  get current() {
    return this.institutionId;
  }
  require(): ID {
    if (!this.institutionId) throw new ForbiddenError("No institution selected");
    return this.institutionId;
  }
}
