import { createContext, useContext, type ReactNode } from "react";
import { useClerk, useUser } from "@clerk/react";

const clerkKey: string | undefined = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

/**
 * "clerk" when a publishable key is configured. Otherwise "local": the app
 * opens straight to the dashboard as the single built-in user, matching the
 * API server, which runs the same way when its Clerk keys are missing.
 */
export const authMode: "clerk" | "local" =
  clerkKey && clerkKey.trim() && !clerkKey.includes("REPLACE_ME") ? "clerk" : "local";

export const clerkPublishableKey = authMode === "clerk" ? clerkKey : undefined;

export type AuthState = {
  mode: "clerk" | "local";
  isLoaded: boolean;
  isSignedIn: boolean;
  signOut: (() => void) | null;
};

const LOCAL_AUTH: AuthState = { mode: "local", isLoaded: true, isSignedIn: true, signOut: null };

const AuthContext = createContext<AuthState>(LOCAL_AUTH);

export function useAuthState(): AuthState {
  return useContext(AuthContext);
}

/** Must sit inside ClerkProvider. Exposes Clerk's session through useAuthState. */
export function ClerkAuthBridge({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useUser();
  const { signOut } = useClerk();
  return (
    <AuthContext.Provider
      value={{ mode: "clerk", isLoaded, isSignedIn: Boolean(isSignedIn), signOut: () => void signOut() }}
    >
      {children}
    </AuthContext.Provider>
  );
}
