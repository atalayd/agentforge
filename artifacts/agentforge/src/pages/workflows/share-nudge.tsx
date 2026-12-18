import { useEffect, useRef } from "react";
import { Twitter, Link2, MessageSquare } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const SS_KEY = (runId: string) => `agentforge:nudged:${runId}`;

async function mintShareToken(runId: string): Promise<string> {
  // Idempotent on the server — calling twice returns the same token.
  const res = await fetch(
    `${import.meta.env.BASE_URL}api/runs/${runId}/share`,
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
    },
  );
  if (!res.ok) throw new Error(`Share failed: ${res.status}`);
  const body = (await res.json()) as { shareToken: string };
  return `${window.location.origin}${import.meta.env.BASE_URL}r/${body.shareToken}`;
}

function tweetIntent(url: string, workflowName: string): string {
  const text = `Just shipped this workflow on @AgentForge — built it visually, ran it once, here's the result 👇\n\n${workflowName}`;
  const params = new URLSearchParams({ text, url });
  return `https://twitter.com/intent/tweet?${params.toString()}`;
}

function redditIntent(url: string, workflowName: string): string {
  const params = new URLSearchParams({
    url,
    title: `I built "${workflowName}" with AgentForge — here's the run`,
  });
  return `https://www.reddit.com/submit?${params.toString()}`;
}

/**
 * Fires a celebratory toast exactly once when a run transitions from
 * running → succeeded. Each action auto-mints the share token and opens
 * a prefilled social intent URL — the user is one click from posting.
 */
export function useShareNudge(
  runId: string | undefined,
  status: string | undefined,
  workflowName: string | undefined,
) {
  const { toast } = useToast();
  const prevStatusRef = useRef<string | undefined>(status);
  // We may observe running→succeeded BEFORE workflowName arrives (separate
  // react-query). Latch the pending nudge here so the toast still fires
  // exactly once when the name finally lands.
  const pendingForRunIdRef = useRef<string | null>(null);

  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = status;

    if (!runId) return;
    if (typeof window === "undefined") return;

    // Detect the transition itself — independent of whether workflowName
    // has loaded yet.
    if (status === "succeeded" && prev === "running") {
      pendingForRunIdRef.current = runId;
    }
    if (pendingForRunIdRef.current !== runId) return;
    if (!workflowName) return; // wait for name to land, transition is latched
    if (sessionStorage.getItem(SS_KEY(runId))) {
      pendingForRunIdRef.current = null;
      return;
    }
    sessionStorage.setItem(SS_KEY(runId), "1");
    pendingForRunIdRef.current = null;

    const name = workflowName;
    const open = async (intent: (url: string, name: string) => string) => {
      // Open the popup SYNCHRONOUSLY in the click handler; if we wait for
      // the await below, browsers (Safari especially) treat the eventual
      // window.open as programmatic and block it. Pointing it at about:blank
      // first lets us retarget once the share token mints.
      const popup = window.open("about:blank", "_blank", "noopener,noreferrer");
      try {
        const url = await mintShareToken(runId);
        const dest = intent(url, name);
        if (popup) {
          popup.location.href = dest;
        } else {
          // Popup blocker still won — fall back to same-tab nav so the user
          // doesn't lose the action entirely.
          window.location.href = dest;
        }
      } catch (err) {
        if (popup) popup.close();
        toast({
          title: "Could not generate share link",
          description: err instanceof Error ? err.message : String(err),
          variant: "destructive",
        });
      }
    };
    const copy = async () => {
      try {
        const url = await mintShareToken(runId);
        await navigator.clipboard.writeText(url);
        toast({ title: "Public link copied to clipboard" });
      } catch (err) {
        toast({
          title: "Could not generate share link",
          description: err instanceof Error ? err.message : String(err),
          variant: "destructive",
        });
      }
    };

    toast({
      title: "Run succeeded — share it?",
      description: (
        <div
          className="flex flex-col gap-2 mt-1.5"
          data-testid="share-nudge-toast"
        >
          <p className="text-xs text-muted-foreground">
            Public link mints on click. Token IS the credential — you can
            revoke any time from the Share button.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => open(tweetIntent)}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent px-3 py-1.5 text-xs font-medium"
              data-testid="share-nudge-x"
            >
              <Twitter className="h-3.5 w-3.5" />
              Post on X
            </button>
            <button
              type="button"
              onClick={() => open(redditIntent)}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent px-3 py-1.5 text-xs font-medium"
              data-testid="share-nudge-reddit"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Post on Reddit
            </button>
            <button
              type="button"
              onClick={copy}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent px-3 py-1.5 text-xs font-medium"
              data-testid="share-nudge-copy"
            >
              <Link2 className="h-3.5 w-3.5" />
              Copy link
            </button>
          </div>
        </div>
      ),
      duration: 15000,
    });
  }, [runId, status, workflowName, toast]);
}
