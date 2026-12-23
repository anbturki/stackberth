import { servePersonalizedScript } from "@/lib/personalized-script";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Per-host personalized install script. Public route - the box has no
// creds yet; device-auth gates the rest. Logic lives in
// @/lib/personalized-script (shared with /j/[id]).
export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  return servePersonalizedScript({ req, id, basename: "install.sh" });
}
