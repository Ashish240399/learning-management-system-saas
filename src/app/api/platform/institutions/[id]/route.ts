import { apiEnabled, errorResponse, getServerRepositories } from "@/server/data-source";
import { COLLECTIONS } from "@/core/domain/types";
import { deleteSessionsForUser, getAuthContext, sameOriginRequest } from "@/server/auth-security";

export async function DELETE(request: Request, context: RouteContext<"/api/platform/institutions/[id]">) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const auth = await getAuthContext(request);
  if (!auth) return Response.json({ error: "Authentication required" }, { status: 401 });
  if (auth.user.mustChangePassword) return Response.json({ error: "Change your temporary password before using the app" }, { status: 403 });
  if (auth.user.role !== "super_admin" || auth.impersonator) return Response.json({ error: "Forbidden" }, { status: 403 });

  try {
    const { id } = await context.params;
    const repos = await getServerRepositories();
    const users = await repos.get("users").findAll({ where: { institutionId: id } });
    for (const user of users) await deleteSessionsForUser(user.id);
    await Promise.all(COLLECTIONS.filter((name) => name !== "institutions" && name !== "users").map((name) =>
      repos.get(name).deleteWhere({ institutionId: id } as never),
    ));
    await repos.get("users").deleteWhere({ institutionId: id });
    await repos.get("institutions").delete(id);
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
