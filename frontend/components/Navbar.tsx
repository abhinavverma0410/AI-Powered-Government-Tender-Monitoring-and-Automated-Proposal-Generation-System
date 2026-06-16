"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton, useUser } from "@clerk/nextjs";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

export default function Navbar() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const pathname = usePathname();
  const { user, isLoaded } = useUser();

  useEffect(() => setMounted(true), []);

  if (pathname.startsWith("/sign-in") || pathname.startsWith("/sign-up")) {
    return null;
  }

  const isActive = (path: string) => {
    if (path === "/" && pathname === "/") return true;
    if (path !== "/" && pathname.startsWith(path)) return true;
    return false;
  };

  // Read role from Clerk publicMetadata
  const role = (user?.publicMetadata as { role?: string })?.role;
  const isAdmin = isLoaded && role === "admin";

  // Admin sees everything. Client sees Tenders, Proposals, Notifications.
  const navLinks = isAdmin
    ? [
        { href: "/",              label: "Tenders"       },
        { href: "/proposals",     label: "Proposals"     },
        { href: "/analytics",     label: "Analytics"     },
        { href: "/admin",         label: "Admin"         },
      ]
    : [
        { href: "/",              label: "Tenders"       },
        { href: "/proposals",     label: "Proposals"     },
        { href: "/notifications", label: "Notifications" },
      ];

  return (
    <nav className="nav-surface">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">

        {/* Logo */}
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 flex items-center justify-center font-bold text-xl text-white rounded bg-(--accent)">
            R
          </div>
          <div>
            <h1 className="font-bold text-sm leading-tight text-primary">RFP.ai</h1>
            <p className="text-xs text-muted">Government Tenders India</p>
          </div>
        </div>

        {/* Nav links — only render once Clerk has loaded to avoid flash */}
        <div className="hidden md:flex gap-4 text-sm font-medium">
          {isLoaded && navLinks.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className={`px-4 py-2 rounded-md transition-colors ${
                isActive(href)
                  ? "bg-(--nav-hover) text-primary"
                  : "text-muted hover:text-primary"
              }`}
            >
              {label}
            </Link>
          ))}
        </div>

        {/* Right side */}
        <div className="flex items-center gap-4">
          {mounted && (
            <button
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
              className="p-2 rounded-full hover:bg-(--bg-card-hover) text-muted transition-colors"
            >
              {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            </button>
          )}

          {/* Role pill */}
          {isLoaded && (
            <div className={`hidden sm:flex items-center gap-2 text-xs font-medium px-2 py-1 rounded-full border ${
              isAdmin
                ? "text-purple-400 bg-purple-500/10 border-purple-500/30"
                : "text-emerald-500 bg-emerald-500/10 border-emerald-500/30"
            }`}>
              <span className={`w-2 h-2 rounded-full animate-pulse ${
                isAdmin ? "bg-purple-400" : "bg-emerald-500"
              }`} />
              {isAdmin ? "Admin" : "Client"}
            </div>
          )}

          <UserButton />
        </div>
      </div>
    </nav>
  );
}