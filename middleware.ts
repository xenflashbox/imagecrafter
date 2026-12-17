import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { LEGAL_LINKS } from "@/lib/legal";

const isPublicRoute = createRouteMatcher([
  // Marketing & auth
  "/",
  "/gallery",
  "/memorial",
  "/pet-portraits",
  "/pet-portraits/styles/(.*)",
  "/portrait-gifts",
  "/sign-in(.*)",
  "/sign-up(.*)",

  // Legal pages. Public by definition — a customer, a card network and Stripe
  // all read them signed out, and auth.protect() would 404 them.
  ...LEGAL_LINKS.map((l) => l.href),

  // Meta's deletion callback arrives with no session and is verified by its own
  // HMAC signature; the status lookup is reached from a Facebook confirmation
  // code, so neither can require a signed-in user.
  "/api/facebook/(.*)",
  "/data-deletion-status",

  // SEO metadata routes (must bypass auth)
  "/robots.txt",
  "/sitemap.xml",
  "/site.webmanifest",

  // Health checks (public — used by guardrails verify.sh). Sub-routes carry
  // their own Bearer CRON_SECRET check; auth.protect() would 404 them.
  "/api/health(.*)",

  // Webhooks (must remain public)
  "/api/webhooks/(.*)",

  // Cron jobs — no Clerk session exists, so auth.protect() would 404 the
  // scheduler. Each route enforces its own Bearer CRON_SECRET check.
  "/api/cron/(.*)",

  // Public share pages. Reached from a stranger's feed, and from the platform
  // scrapers that fetch the OG card — neither has a session.
  "/p/(.*)",

  // Portrait Studio — guest purchase flow (no auth required)
  "/portraits(.*)",
  "/api/portraits/(.*)",
  "/api/orders/(.*)",
  "/api/print/(.*)",

  // Download landing page — reached from the order email, where no Clerk
  // session exists. The HMAC token is the credential.
  "/download",

  // Stripe-sourced amounts for client components. Public: guests see prices
  // before they ever sign in.
  "/api/pricing",

  // First-party analytics and public gallery interactions are intentionally
  // anonymous. Their handlers validate event names, portrait eligibility and
  // one-vote-per-browser identity themselves.
  "/api/analytics/(.*)",
  "/api/gallery(.*)",

  // Credit packs — routes enforce their own auth policy (guest balance=0,
  // guest checkout → sign-in redirect). auth.protect() would 404 guests.
  "/api/credits",
  "/api/packs/(.*)",

  // Blog (public content — fetched from Payload CMS)
  "/blog(.*)",

  // Payload CMS publish hook. No Clerk session exists, so auth.protect() would
  // 404 the CMS; the route enforces its own REVALIDATE_SECRET check.
  "/api/revalidate",

  // Newsletter subscription (public)
  "/api/newsletter(.*)",
]);

export default clerkMiddleware(async (auth, request) => {
  if (request.nextUrl.pathname === "/download") {
    const response = NextResponse.next();
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set(
      "Content-Security-Policy",
      "script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: https://images.imagecrafter.app https://*.r2.dev; form-action 'self' https://*.r2.cloudflarestorage.com; frame-ancestors 'none'; base-uri 'self'",
    );
    return response;
  }

  if (isPublicRoute(request)) return;

  // auth.protect() rewrites to 404 by default, which is right for an API route
  // but wrong for a page: order emails link to /dashboard, and a customer who
  // clicks one from a browser without a session should be asked to sign in,
  // not told the page doesn't exist.
  if (request.nextUrl.pathname.startsWith("/api/")) {
    await auth.protect();
    return;
  }

  const signIn = new URL("/sign-in", request.url);
  signIn.searchParams.set("redirect_url", request.url);
  await auth.protect({ unauthenticatedUrl: signIn.toString() });
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|mp4|webm|mov|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
