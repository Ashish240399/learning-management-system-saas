import { apiEnabled, errorResponse, getServerRepositories, isCollection } from "@/server/data-source";
import { getAuthContext, sameOriginRequest } from "@/server/auth-security";
import { createAuthorized, listAuthorized, listAuthorizedPage, readJsonBody } from "@/server/api-security";

type Context = RouteContext<"/api/v1/[collection]">;
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

async function resolveCollection(ctx: Context) {
  const { collection } = await ctx.params;
  return isCollection(collection) ? collection : null;
}

export async function GET(request: Request, ctx: Context) {
  const collection = await resolveCollection(ctx);
  if (!apiEnabled() || !collection) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const auth = await getAuthContext(request);
    if (!auth) return Response.json({ error: "Authentication required" }, { status: 401, headers: privateHeaders });
    const params = new URL(request.url).searchParams;
    if (params.has("page") || params.has("pageSize")) {
      const result = await listAuthorizedPage(auth, collection, request.url, await getServerRepositories());
      return Response.json(result, { headers: privateHeaders });
    }
    const records = await listAuthorized(auth, collection, request.url, await getServerRepositories());
    return Response.json(records, { headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, ctx: Context) {
  const collection = await resolveCollection(ctx);
  if (!apiEnabled() || !collection) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  try {
    const auth = await getAuthContext(request);
    if (!auth) return Response.json({ error: "Authentication required" }, { status: 401 });
    const body = await readJsonBody(request);
    if (Array.isArray(body)) return Response.json({ error: "Bulk create is not available through the collection API" }, { status: 422 });
    const created = await createAuthorized(auth, collection, body, await getServerRepositories());
    return Response.json(created, { status: 201, headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, ctx: Context) {
  const collection = await resolveCollection(ctx);
  if (!apiEnabled() || !collection) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  try {
    const auth = await getAuthContext(request);
    if (!auth) return Response.json({ error: "Authentication required" }, { status: 401 });
    return Response.json({ error: "Bulk delete is not available through the collection API" }, { status: 405 });
  } catch (error) {
    return errorResponse(error);
  }
}
