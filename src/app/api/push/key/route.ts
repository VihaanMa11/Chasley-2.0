import { vapidConfig } from "@/server/channels/push";

/** GET /api/push/key — the VAPID public key browsers subscribe with; 404 when web push is off. */
export async function GET() {
  const cfg = vapidConfig();
  if (!cfg)
    return Response.json(
      { error: { code: "not_configured", message: "Browser notifications are not set up on this server." } },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  return Response.json({ publicKey: cfg.publicKey }, { headers: { "Cache-Control": "no-store" } });
}
