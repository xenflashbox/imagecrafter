import { NextRequest, NextResponse } from "next/server";
import { attributionFromRequest, logAnalyticsEvent } from "@/lib/services/analytics";
import { pushContact } from "@/lib/services/mautic";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) {
    return NextResponse.json({ success: false, error: "Origin not allowed" }, { status: 403 });
  }

  const input: unknown = await request.json().catch(() => null);
  const body = typeof input === "object" && input !== null
    ? input as Record<string, unknown>
    : {};
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ success: false, error: "A valid email address is required" }, { status: 400 });
  }

  // Newsletter consent is separate from buyer and preview follow-up consent.
  // Use the opt-in tag for the new, unpublished newsletter segment only.
  const result = await pushContact({ email, tags: ["ic-newsletter-v2"] });
  if (!result.success || !result.contactId) {
    console.error("[newsletter] Mautic did not confirm the ImageCrafter signup");
    return NextResponse.json(
      { success: false, error: "We couldn't save your signup. Please try again." },
      { status: 502 }
    );
  }

  await logAnalyticsEvent({
    eventName: "newsletter_subscribed",
    ...attributionFromRequest(request),
    metadata: { placement: body.placement === "pet-portraits" ? "pet-portraits" : "homepage" },
  });

  return NextResponse.json({ success: true, message: "You’re on the ImageCrafter email list." });
}
