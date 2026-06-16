import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

// Routes that are always public — no auth needed
const isPublicRoute = createRouteMatcher([
  "/sign-in(.*)",
  "/sign-up(.*)",
]);

// Routes that are restricted to admins only
const isAdminRoute = createRouteMatcher([
  "/admin(.*)",
  "/analytics(.*)",
]);

export default clerkMiddleware(async (auth, req) => {
  // 1. Allow public routes through with no checks
  if (isPublicRoute(req)) {
    return NextResponse.next();
  }

  // 2. All other routes require authentication
  const { userId, sessionClaims } = await auth.protect();

  // 3. If trying to access an admin-only route, check role
  if (isAdminRoute(req)) {
    const role = (sessionClaims?.publicMetadata as { role?: string })?.role;

    if (role !== "admin") {
      // Non-admins get redirected to home page silently
      const homeUrl = new URL("/", req.url);
      return NextResponse.redirect(homeUrl);
    }
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    // Run middleware on all routes except Next.js internals and static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};