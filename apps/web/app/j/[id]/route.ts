import { servePersonalizedScript } from "@/lib/personalized-script";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Per-host personalized join script. Public route - the box has no creds
// yet; device-auth + role=agent intent gate the rest. Logic lives in
// @/lib/personalized-script (shared with /i/[id]).
export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  return servePersonalizedScript({ req, id, basename: "join.sh" });
}
