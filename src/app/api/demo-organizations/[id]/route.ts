import { EventBus } from "@/core/infrastructure/event-bus";
import { DemoOrganizationService } from "@/core/services/demo-organization.service";
import { apiEnabled, errorResponse, getServerRepositories } from "@/server/data-source";
import { getAuthContext, sameOriginRequest } from "@/server/auth-security";
import { readJsonBody } from "@/server/api-security";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const auth = await getAuthContext(request);
  if (!auth) return Response.json({ error: "Authentication required" }, { status: 401 });
  if (auth.user.mustChangePassword) return Response.json({ error: "Change your temporary password before using the app" }, { status: 403 });

  try {
    const body = await readJsonBody(request, 4096).catch(() => null) as { action?: unknown } | null;
    if (!body || (body.action !== "request-permanent" && body.action !== "approve-permanent")) {
      return Response.json({ error: "A valid demo account action is required", code: "VALIDATION" }, { status: 422 });
    }

    const { id } = await context.params;
    const isRequest = body.action === "request-permanent";
    if (isRequest && (auth.user.role !== "admin" || auth.institution?.id !== id)) return Response.json({ error: "Forbidden" }, { status: 403 });
    if (!isRequest && (auth.user.role !== "super_admin" || auth.impersonator)) return Response.json({ error: "Forbidden" }, { status: 403 });
    const service = new DemoOrganizationService(await getServerRepositories(), new EventBus());
    const institution = isRequest
      ? await service.requestPermanent(id)
      : await service.approvePermanent(id);
    return Response.json({ institution });
  } catch (error) {
    return errorResponse(error);
  }
}
