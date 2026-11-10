import { EventBus } from "@/core/infrastructure/event-bus";
import { DemoOrganizationService } from "@/core/services/demo-organization.service";
import { demoApiEnabled, errorResponse, getServerRepositories } from "@/server/data-source";
import { hashPassword, sameOriginRequest } from "@/server/auth-security";
import { readJsonBody } from "@/server/api-security";

export async function POST(request: Request) {
  if (!demoApiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });

  try {
    const body = await readJsonBody(request, 4096).catch(() => null) as { name?: unknown } | null;
    if (!body || typeof body.name !== "string") {
      return Response.json({ error: "A school name is required", code: "VALIDATION" }, { status: 422 });
    }

    const service = new DemoOrganizationService(await getServerRepositories(), new EventBus(), hashPassword);
    return Response.json(await service.provision(body.name), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
