import { apiEnabled, errorResponse, getServerRepositories, isCollection } from "@/server/data-source";

type Ctx = RouteContext<"/api/v1/[collection]/[id]">;

export async function GET(request: Request, ctx: Ctx) {
  const { collection, id } = await ctx.params;
  if (!apiEnabled() || !isCollection(collection)) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const repo = (await getServerRepositories()).get(collection);
    if (id === "count") {
      const q = new URL(request.url).searchParams.get("q");
      return Response.json({ count: await repo.count(q ? JSON.parse(q).where : undefined) });
    }
    const found = await repo.findById(id);
    return found ? Response.json(found) : Response.json({ error: "Not found", code: "NOT_FOUND" }, { status: 404 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(request: Request, ctx: Ctx) {
  const { collection, id } = await ctx.params;
  if (!apiEnabled() || !isCollection(collection)) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    return Response.json(await (await getServerRepositories()).get(collection).update(id, await request.json()));
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const { collection, id } = await ctx.params;
  if (!apiEnabled() || !isCollection(collection)) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    await (await getServerRepositories()).get(collection).delete(id);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
