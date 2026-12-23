import { ReactNode, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useGetMe } from "@workspace/api-client-react";
import { LayoutDashboard, Users, GitMerge, Activity, LogOut, Sparkles, Settings, ScrollText, Shield, Menu } from "lucide-react";
import { useAuthState } from "@/lib/auth";
import { useServerStatus } from "@/lib/server-status";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

interface LayoutProps {
  children: ReactNode;
}

function useNavItems() {
  const { data: me } = useGetMe();
  return [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/workflows", label: "Workflows", icon: GitMerge },
    { href: "/agents", label: "Agents", icon: Users },
    { href: "/runs", label: "Runs", icon: Activity },
    { href: "/templates", label: "Templates", icon: Sparkles },
    { href: "/audit", label: "Activity", icon: ScrollText },
    { href: "/settings", label: "Settings", icon: Settings },
    ...(me?.isAdmin ? [{ href: "/admin", label: "Admin", icon: Shield }] : []),
  ];
}

function NavLinks() {
  const [location] = useLocation();
  const navItems = useNavItems();
  return (
    <nav className="flex-1 px-4 py-6 space-y-1 overflow-y-auto">
      {navItems.map((item) => {
        const isActive = location === item.href || location.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`relative flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
              isActive
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground"
            }`}
          >
            <item.icon className={`h-4 w-4 ${isActive ? "text-primary" : "text-muted-foreground"}`} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function AccountFooter() {
  const { data: me } = useGetMe();
  const { signOut, mode } = useAuthState();
  const { data: status } = useServerStatus();
  const subtitle =
    mode === "local"
      ? status?.demo
        ? "Demo mode"
        : "Running locally"
      : me?.email;
  return (
    <div className="p-4 border-t border-border">
      <div className="flex items-center gap-3 px-3 py-2 mb-2">
        <div className="h-8 w-8 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold shrink-0">
          {me?.name?.[0]?.toUpperCase() || me?.email?.[0]?.toUpperCase() || "U"}
        </div>
        <div className="flex flex-col flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium truncate">{me?.name || "User"}</span>
            {me?.tier === "pro" && (
              <span
                className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/15 text-primary uppercase tracking-wide"
                data-testid="user-tier-badge"
              >
                Pro
              </span>
            )}
          </div>
          {subtitle && (
            <span
              className="text-xs text-muted-foreground truncate"
              data-testid="account-subtitle"
              title={status?.demo ? "No OpenAI key is set, so agents reply with sample text." : undefined}
            >
              {subtitle}
            </span>
          )}
        </div>
      </div>
      {signOut && (
        <button
          onClick={signOut}
          className="flex w-full items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      )}
    </div>
  );
}

function Logo() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2 hover:opacity-80 transition-opacity">
      <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="h-6 w-6" />
      <span className="font-bold text-lg tracking-tight">AgentForge</span>
    </Link>
  );
}

export default function Layout({ children }: LayoutProps) {
  const [location] = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  // Close the phone menu after navigating.
  useEffect(() => setMenuOpen(false), [location]);

  return (
    <div className="flex flex-col md:flex-row h-[100dvh] w-full bg-background overflow-hidden">
      <aside className="hidden md:flex w-64 flex-shrink-0 border-r border-border bg-card flex-col">
        <div className="h-16 flex items-center px-6 border-b border-border">
          <Logo />
        </div>
        <NavLinks />
        <AccountFooter />
      </aside>

      <header className="md:hidden h-14 shrink-0 flex items-center justify-between px-4 border-b border-border bg-card">
        <Logo />
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          className="h-10 w-10 -mr-2 flex items-center justify-center rounded-md text-muted-foreground hover:bg-secondary"
          aria-label="Open menu"
          data-testid="mobile-menu-button"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="p-0 w-72 flex flex-col">
          <SheetTitle className="h-14 flex items-center px-6 border-b border-border text-base">
            <Logo />
          </SheetTitle>
          <NavLinks />
          <AccountFooter />
        </SheetContent>
      </Sheet>

      <main className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden">{children}</main>
    </div>
  );
}
