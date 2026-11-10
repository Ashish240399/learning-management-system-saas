import { apiEnabled, errorResponse, getServerRepositories, isCollection } from "@/server/data-source";
import { getAuthContext, sameOriginRequest } from "@/server/auth-security";
import { countAuthorized, deleteAuthorized, getAuthorized, readJsonBody, updateAuthorized } from "@/server/api-security";

type Ctx = RouteContext<"/api/v1/[collection]/[id]">;
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(request: Request, ctx: Ctx) {
  const { collection, id } = await ctx.params;
  if (!apiEnabled() || !isCollection(collection)) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const auth = await getAuthContext(request);
    if (!auth) return Response.json({ error: "Authentication required" }, { status: 401, headers: privateHeaders });
    const repos = await getServerRepositories();
    if (id === "count") return Response.json({ count: await countAuthorized(auth, collection, request.url, repos) }, { headers: privateHeaders });
    const record = await getAuthorized(auth, collection, id, repos);
    return record ? Response.json(record, { headers: privateHeaders }) : Response.json({ error: "Not found", code: "NOT_FOUND" }, { status: 404, headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request, ctx: Ctx) {
  const { collection, id } = await ctx.params;
  if (!apiEnabled() || !isCollection(collection)) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  try {
    const auth = await getAuthContext(request);
    if (!auth) return Response.json({ error: "Authentication required" }, { status: 401 });
    const updated = await updateAuthorized(auth, collection, id, await readJsonBody(request), await getServerRepositories());
    return Response.json(updated, { headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, ctx: Ctx) {
  const { collection, id } = await ctx.params;
  if (!apiEnabled() || !isCollection(collection)) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  try {
    const auth = await getAuthContext(request);
    if (!auth) return Response.json({ error: "Authentication required" }, { status: 401 });
    await deleteAuthorized(auth, collection, id, await getServerRepositories());
    return new Response(null, { status: 204, headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}
