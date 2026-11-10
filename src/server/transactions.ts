import "server-only";

import type { CollectionName } from "@/core/domain/types";
import type { RepositoryFactory } from "@/core/repositories/repository";

/** Use database transactions when the selected repository supports them. */
export function withRepositoryTransaction<T>(
  repositories: RepositoryFactory,
  collections: CollectionName[],
  operation: (transactionRepositories: RepositoryFactory) => Promise<T>,
) {
  return repositories.withTransaction
    ? repositories.withTransaction(collections, operation)
    : operation(repositories);
}
