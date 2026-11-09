import type { CatalogSubject } from "../domain/types";
import type { RepositoryFactory } from "../repositories/repository";
import { normalizeSubjectName } from "../services/subject-management.service";

/**
 * Idempotent data migrations, run on every boot. They work through the
 * repository abstraction, so they apply to any storage driver.
 */
export async function runMigrations(repos: RepositoryFactory) {
  await linkSubjectsToCatalog(repos);
}

/** v2: every section subject must point at a school-wide catalog entry. */
async function linkSubjectsToCatalog(repos: RepositoryFactory) {
  const subjectsRepo = repos.get("subjects");
  const catalogRepo = repos.get("subjectCatalog");
  const orphans = (await subjectsRepo.findAll()).filter((s) => !s.catalogId);
  if (!orphans.length) return;

  const catalog = await catalogRepo.findAll();
  const find = (inst: string, name: string) => catalog.find((c) => c.institutionId === inst && normalizeSubjectName(c.name) === normalizeSubjectName(name));
  const codeFor = (inst: string, name: string) => {
    const base = name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "SUB";
    let code = base;
    for (let i = 2; catalog.some((c) => c.institutionId === inst && c.code === code); i++) code = `${base}${i}`;
    return code;
  };

  for (const s of orphans) {
    let entry: CatalogSubject | undefined = find(s.institutionId, s.name);
    if (!entry) {
      entry = await catalogRepo.create({ institutionId: s.institutionId, name: s.name.trim(), code: codeFor(s.institutionId, s.name), color: s.color });
      catalog.push(entry);
    }
    await subjectsRepo.update(s.id, { catalogId: entry.id, name: entry.name });
  }
}
