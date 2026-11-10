import { apiEnabled } from "@/server/data-source";
import { getAuthContext, publicUser } from "@/server/auth-security";

export async function GET(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  void cookieHeader;
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  const auth = await getAuthContext(request);
  if (!auth) return Response.json({ session: null }, { headers: { "Cache-Control": "no-store" } });
  return Response.json({
    session: {
      user: publicUser(auth.user),
      institution: auth.institution,
      impersonator: auth.impersonator ? publicUser(auth.impersonator) : null,
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
