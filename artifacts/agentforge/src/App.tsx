import { useEffect, useRef, type ReactNode } from "react";
import { ClerkProvider, SignIn, SignUp, useClerk, useUser } from "@clerk/react";
import { shadcn } from "@clerk/themes";
import { Switch, Route, useLocation, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";

import NotFound from "@/pages/not-found";
import Landing from "@/pages/landing";
import Dashboard from "@/pages/dashboard";
import AgentsList from "@/pages/agents/index";
import AgentNew from "@/pages/agents/new";
import AgentStudio from "@/pages/agents/edit";
import WorkflowsList from "@/pages/workflows/index";
import WorkflowStudio from "@/pages/workflows/studio";
import WorkflowRun from "@/pages/workflows/run";
import WorkflowDiff from "@/pages/workflows/diff";
import RunsList from "@/pages/runs";
import PublicRun from "@/pages/public-run";
import SettingsPage from "@/pages/settings";
import TemplatesPage from "@/pages/templates";
import AuditPage from "@/pages/audit";
import AdminPage from "@/pages/admin";
import Layout from "@/components/layout";
import { OnboardingTour } from "@/components/OnboardingTour";
import { authMode, clerkPublishableKey, ClerkAuthBridge, useAuthState } from "@/lib/auth";

// A 404 or 403 will not change on a retry, and retrying keeps a page on its
// loading skeleton for seconds before it can say the thing is missing.
function shouldRetry(failureCount: number, error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === "number" && status >= 400 && status < 500) return false;
  return failureCount < 3;
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: shouldRetry } } });

const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "hsl(28 90% 50%)",
    colorForeground: "hsl(220 20% 10%)",
    colorMutedForeground: "hsl(220 15% 45%)",
    colorDanger: "hsl(0 84% 60%)",
    colorBackground: "hsl(0 0% 100%)",
    colorInput: "hsl(220 15% 98%)",
    colorInputForeground: "hsl(220 20% 10%)",
    colorNeutral: "hsl(220 15% 90%)",
    fontFamily: '"Space Grotesk", "Inter", sans-serif',
    borderRadius: "0.5rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-2xl w-[440px] max-w-full overflow-hidden",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "text-zinc-900 dark:text-zinc-50",
    headerSubtitle: "text-zinc-500 dark:text-zinc-400",
    socialButtonsBlockButtonText: "text-zinc-700 dark:text-zinc-300 font-medium",
    formFieldLabel: "text-zinc-900 dark:text-zinc-100",
    footerActionLink: "text-orange-500 hover:text-orange-600 font-medium",
    footerActionText: "text-zinc-500 dark:text-zinc-400",
    dividerText: "text-zinc-500 dark:text-zinc-400",
    identityPreviewEditButton: "text-orange-500 hover:text-orange-600",
    formFieldSuccessText: "text-emerald-500",
    alertText: "text-red-600 dark:text-red-400",
    logoBox: "flex justify-center mb-4",
    logoImage: "w-10 h-10",
    socialButtonsBlockButton: "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100",
    formButtonPrimary: "bg-orange-500 hover:bg-orange-600 text-white border-0 shadow-sm",
    formFieldInput: "bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:border-orange-500 focus:ring-1 focus:ring-orange-500",
    footerAction: "border-t border-zinc-100 dark:border-zinc-900 pt-4",
    dividerLine: "bg-zinc-200 dark:bg-zinc-800",
    alert: "border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-900/10 text-red-800 dark:text-red-200",
    otpCodeFieldInput: "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 focus:border-orange-500 focus:ring-1 focus:ring-orange-500",
    formFieldRow: "mb-4",
    main: "w-full",
  },
};

function SignInPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
    </div>
  );
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const queryClient = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (
        prevUserIdRef.current !== undefined &&
        prevUserIdRef.current !== userId
      ) {
        queryClient.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, queryClient]);

  return null;
}

// Invite-code capture & redemption.
//
// Flow:
//   1. Anyone landing on "/?invite=CODE" gets the code stashed in
//      localStorage so it survives the Clerk sign-in/up roundtrip.
//   2. Once we observe a signed-in user, POST /api/invites/CODE/redeem
//      to flip their tier to "pro", then clear the code and refresh /me.
// Idempotent: even if redeem fails (already used, expired) we drop the
// code so we don't loop. Self-redeem is harmless server-side.
const INVITE_KEY = "agentforge.pendingInvite";
function InviteRedeemer() {
  const { isSignedIn, isLoaded } = useUser();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const ranRef = useRef(false);

  // Capture ?invite=... on every load (even when signed-out) before Clerk
  // navigates the URL away to /sign-in.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("invite");
    if (code) {
      try {
        localStorage.setItem(INVITE_KEY, code.toUpperCase());
      } catch {
        // localStorage unavailable (private mode); accept the loss.
      }
      params.delete("invite");
      const qs = params.toString();
      const newUrl =
        window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
      window.history.replaceState({}, "", newUrl);
    }
  }, []);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || ranRef.current) return;
    let code: string | null = null;
    try {
      code = localStorage.getItem(INVITE_KEY);
    } catch {
      return;
    }
    if (!code) return;
    ranRef.current = true;
    void (async () => {
      // Only clear the stashed code when the server gives a *definitive*
      // answer (2xx success or 4xx client error). Network failures and 5xx
      // leave the code in localStorage so the next page load retries —
      // otherwise a flaky connection silently burns the invite.
      let definitive = false;
      try {
        const res = await fetch(
          `${import.meta.env.BASE_URL}api/invites/${encodeURIComponent(code!)}/redeem`,
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
          },
        );
        if (res.ok) {
          definitive = true;
          toast({
            title: "Welcome to AgentForge Pro",
            description: "Your invite code has been applied to your account.",
          });
          await queryClient.invalidateQueries({ queryKey: ["/me"] });
        } else if (res.status >= 400 && res.status < 500) {
          definitive = true;
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          toast({
            title: "Invite code not applied",
            description: body.error ?? `HTTP ${res.status}`,
            variant: "destructive",
          });
        } else {
          // 5xx — server error, allow retry on next load.
          ranRef.current = false;
        }
      } catch (err) {
        // Network failure — allow retry.
        ranRef.current = false;
        // Don't toast network errors loudly; they're noisy and self-resolve.
        void err;
      } finally {
        if (definitive) {
          try {
            localStorage.removeItem(INVITE_KEY);
          } catch {
            /* ignore */
          }
        }
      }
    })();
  }, [isLoaded, isSignedIn, queryClient, toast]);

  return null;
}

function HomeRedirect() {
  const { isLoaded, isSignedIn } = useAuthState();
  if (!isLoaded) return null;
  return isSignedIn ? <Redirect to="/dashboard" /> : <Landing />;
}

type RouteParams = Record<string, string>;

interface ProtectedRouteProps {
  path: string;
  component: React.ComponentType<{ params: RouteParams }>;
}

function ProtectedRoute({ component: Component, path }: ProtectedRouteProps) {
  const { isLoaded, isSignedIn } = useAuthState();
  return (
    <Route path={path}>
      {(params) =>
        !isLoaded ? null : isSignedIn ? (
          <Layout>
            <Component params={params as RouteParams} />
          </Layout>
        ) : (
          <Redirect to="/" />
        )
      }
    </Route>
  );
}

function AppRoutes() {
  return (
    <Switch>
      <Route path="/" component={HomeRedirect} />
      {authMode === "clerk" && <Route path="/sign-in/*?" component={SignInPage} />}
      {authMode === "clerk" && <Route path="/sign-up/*?" component={SignUpPage} />}
      <Route path="/r/:token" component={PublicRun} />

      <ProtectedRoute path="/dashboard" component={Dashboard} />
      <ProtectedRoute path="/agents" component={AgentsList} />
      <ProtectedRoute path="/agents/new" component={AgentNew} />
      <ProtectedRoute path="/agents/:id" component={AgentStudio} />
      <ProtectedRoute path="/workflows" component={WorkflowsList} />
      <ProtectedRoute path="/workflows/:id" component={WorkflowStudio} />
      <ProtectedRoute path="/workflows/:id/runs/:a/diff/:b" component={WorkflowDiff} />
      <ProtectedRoute path="/workflows/:id/runs/:runId" component={WorkflowRun} />
      <ProtectedRoute path="/runs" component={RunsList} />
      <ProtectedRoute path="/templates" component={TemplatesPage} />
      <ProtectedRoute path="/audit" component={AuditPage} />
      <ProtectedRoute path="/settings" component={SettingsPage} />
      <ProtectedRoute path="/admin" component={AdminPage} />

      <Route component={NotFound} />
    </Switch>
  );
}

function LocalProviders({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function ClerkProviders({ children }: { children: ReactNode }) {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPublishableKey ?? ""}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: {
          start: {
            title: "Sign in to AgentForge",
            subtitle: "Access your multi-agent studio",
          },
        },
        signUp: {
          start: {
            title: "Create an AgentForge account",
            subtitle: "Start building multi-agent systems today",
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <ClerkAuthBridge>
        <QueryClientProvider client={queryClient}>
          <ClerkQueryClientCacheInvalidator />
          <InviteRedeemer />
          {children}
        </QueryClientProvider>
      </ClerkAuthBridge>
    </ClerkProvider>
  );
}

function App() {
  const Providers = authMode === "clerk" ? ClerkProviders : LocalProviders;
  return (
    <TooltipProvider>
      <WouterRouter base={basePath}>
        <Providers>
          <AppRoutes />
          <OnboardingTour />
        </Providers>
      </WouterRouter>
      <Toaster />
    </TooltipProvider>
  );
}

export default App;
