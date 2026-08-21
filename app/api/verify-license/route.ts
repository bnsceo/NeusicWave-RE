import { NextResponse } from "next/server";

type GumroadVerifyResponse = {
  success: boolean;
  purchase?: {
    refunded?: boolean;
    chargebacked?: boolean;
  };
};

/**
 * Proxies license verification to Gumroad. This has to live server-side: Gumroad's
 * verify endpoint doesn't send CORS headers, so the browser can't call it directly.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ unlocked: false, error: "Invalid request." }, { status: 400 });
  }

  const licenseKey = (body as { licenseKey?: unknown })?.licenseKey;
  if (typeof licenseKey !== "string" || licenseKey.trim().length === 0) {
    return NextResponse.json({ unlocked: false, error: "Missing license key." }, { status: 400 });
  }

  const productId = process.env.GUMROAD_PRODUCT_ID;
  if (!productId) {
    return NextResponse.json(
      { unlocked: false, error: "License verification isn't set up yet on this deployment." },
      { status: 503 }
    );
  }

  let gumroadRes: Response;
  try {
    gumroadRes = await fetch("https://api.gumroad.com/v2/licenses/verify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        product_id: productId,
        license_key: licenseKey.trim(),
        increment_uses_count: "true",
      }),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json(
      { unlocked: false, error: "Couldn't reach Gumroad. Try again in a moment." },
      { status: 502 }
    );
  }

  let data: GumroadVerifyResponse;
  try {
    data = await gumroadRes.json();
  } catch {
    return NextResponse.json({ unlocked: false, error: "Unexpected response from Gumroad." }, { status: 502 });
  }

  if (!gumroadRes.ok || !data.success) {
    return NextResponse.json({ unlocked: false, error: "That license key wasn't recognized." });
  }

  if (data.purchase?.refunded || data.purchase?.chargebacked) {
    return NextResponse.json({ unlocked: false, error: "This purchase is no longer valid." });
  }

  return NextResponse.json({ unlocked: true });
}
