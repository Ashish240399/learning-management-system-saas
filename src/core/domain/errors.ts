export class DomainError extends Error {
  constructor(message: string, public readonly code: string = "DOMAIN_ERROR") {
    super(message);
    this.name = "DomainError";
  }
}
export class NotFoundError extends DomainError {
  constructor(entity: string, id: string) {
    super(`${entity} "${id}" was not found`, "NOT_FOUND");
  }
}
export class ValidationError extends DomainError {
  constructor(message: string, public readonly issues: Record<string, string> = {}) {
    super(message, "VALIDATION");
  }
}
export class AuthError extends DomainError {
  constructor(message = "Invalid credentials") {
    super(message, "AUTH");
  }
}
export class ForbiddenError extends DomainError {
  constructor(message = "You do not have access to this resource") {
    super(message, "FORBIDDEN");
  }
}
