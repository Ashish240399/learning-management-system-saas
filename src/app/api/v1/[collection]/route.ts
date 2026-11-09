import { apiEnabled, errorResponse, getServerRepositories, isCollection } from "@/server/data-source";

function parseQuery(url: string) {
  const q = new URL(url).searchParams.get("q");
  return q ? JSON.parse(q) : undefined;
}

export async function GET(request: Request, ctx: RouteContext<"/api/v1/[collection]">) {
  const { collection } = await ctx.params;
  if (!apiEnabled() || !isCollection(collection)) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const repos = await getServerRepositories();
    return Response.json(await repos.get(collection).findAll(parseQuery(request.url)));
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(request: Request, ctx: RouteContext<"/api/v1/[collection]">) {
  const { collection } = await ctx.params;
  if (!apiEnabled() || !isCollection(collection)) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const repo = (await getServerRepositories()).get(collection);
    const body = await request.json();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = Array.isArray(body) ? await repo.createMany(body as any) : await repo.create(body);
    return Response.json(result, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/[collection]">) {
  const { collection } = await ctx.params;
  if (!apiEnabled() || !isCollection(collection)) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const query = parseQuery(request.url);
    const deleted = await (await getServerRepositories()).get(collection).deleteWhere(query?.where ?? {});
    return Response.json({ deleted });
  } catch (e) {
    return errorResponse(e);
  }
}
