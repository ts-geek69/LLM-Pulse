"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  Coins,
  FolderKanban,
  KeyRound,
  LogOut,
  Menu,
  ScrollText,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: BarChart3 },
  { href: "/logs", label: "Request Logs", icon: ScrollText },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/keys", label: "API Keys", icon: KeyRound },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/playground", label: "AI Playground", icon: Sparkles },
  { href: "/pricing", label: "Model Pricing", icon: Coins },
];

export function AppShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (!mobileNavOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileNavOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Redirect even if network fails
    } finally {
      setLoggingOut(false);
      router.push("/login");
    }
  }

  function isActive(href: string) {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-background text-foreground md:h-screen md:flex-row md:overflow-hidden">
      {/* Fixed Desktop Sidebar */}
      <aside className="hidden border-r border-border bg-card md:flex md:h-full md:w-60 md:shrink-0 md:flex-col">
        <Link
          href="/"
          className="flex items-center gap-3 border-b border-border px-5 py-4 transition hover:bg-muted/50"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
            <Bot className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold tracking-tight">LLM Pulse</h1>
            <p className="truncate text-[11px] text-muted-foreground">AI Usage Gateway</p>
          </div>
        </Link>

        <nav aria-label="Main navigation" className="flex-1 space-y-1 overflow-y-auto p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition",
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-border p-3">
          <Button asChild variant="ghost" className="w-full justify-start">
            <Link href="/status">
              <Activity className="h-3.5 w-3.5" />
              Gateway Status
            </Link>
          </Button>
          <Button
            variant="outline"
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full"
          >
            <LogOut className="h-3.5 w-3.5" />
            {loggingOut ? "Logging out..." : "Logout"}
          </Button>
        </div>
      </aside>

      {/* Independently Scrollable Main Column */}
      <div className="flex min-w-0 flex-1 flex-col md:h-full md:overflow-y-auto">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-card/95 px-4 py-3 backdrop-blur-xs md:hidden">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Bot className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold">LLM Pulse</span>
          </Link>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileNavOpen}
          >
            <Menu className="h-4 w-4" />
          </Button>
        </header>

        {mobileNavOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="fixed inset-0 z-50 flex md:hidden"
          >
            <div
              className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs"
              onClick={() => setMobileNavOpen(false)}
            />
            <div className="relative z-10 flex h-full w-64 max-w-[80vw] flex-col bg-card shadow-xl">
              <div className="flex items-center justify-between border-b border-border px-4 py-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <Bot className="h-4 w-4" />
                  </div>
                  <span className="text-sm font-semibold">LLM Pulse</span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close navigation menu"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <nav aria-label="Mobile navigation" className="flex-1 space-y-1 overflow-y-auto p-3">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setMobileNavOpen(false)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
              <div className="space-y-2 border-t border-border p-3">
                <Button asChild variant="ghost" className="w-full justify-start">
                  <Link href="/status" onClick={() => setMobileNavOpen(false)}>
                    <Activity className="h-3.5 w-3.5" />
                    Gateway Status
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  onClick={handleLogout}
                  disabled={loggingOut}
                  className="w-full"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {loggingOut ? "Logging out..." : "Logout"}
                </Button>
              </div>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 lg:px-8">
          <div className="mb-5 sm:mb-6">
            <h2 className="text-base font-semibold tracking-tight sm:text-lg">{title}</h2>
            <p className="text-xs text-muted-foreground">{subtitle}</p>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
