// Liveness/readiness probe target. The deploy's HTTP probe uses this rather
// than a TCP probe so we don't mark the pod ready while Next.js is still
// booting (TCP becomes openable before the standalone server is serving).

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
}
