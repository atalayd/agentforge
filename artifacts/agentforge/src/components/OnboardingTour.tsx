import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Sparkles, X, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const STEPS: Array<{ title: string; body: string; href?: string; cta?: string }> = [
  {
    title: "Welcome to AgentForge",
    body: "Build workflows where AI agents pass work to each other. Drop them on a canvas, connect them and press Run.",
  },
  {
    title: "Run the sample first",
    body: "Research brief is already in your workflows. Open it, press Run and watch each agent light up as it works.",
    href: "/workflows",
    cta: "Open workflows",
  },
  {
    title: "Or start from a template",
    body: "Templates cover thread summaries, inbox triage and web research. Each one copies its agents into your account so you can change them.",
    href: "/templates",
    cta: "Browse templates",
  },
];

const STORAGE_KEY = "agentforge.onboarding.dismissed.v1";

export function OnboardingTour() {
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(false);
  const [location] = useLocation();
  // The editor and the run page fill the screen, and the card would sit on
  // the inspector or the step log. It comes back on the next list page.
  const coversWork = /^\/workflows\/[^/]+/.test(location);

  useEffect(() => {
    // Shared run pages are for people who were sent a link, not app users.
    if (window.location.pathname.includes("/r/")) return;
    try {
      if (!localStorage.getItem(STORAGE_KEY)) setOpen(true);
    } catch {
      // no-op
    }
  }, []);

  const dismiss = () => {
    try {
      localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // no-op
    }
    setOpen(false);
  };

  if (!open || coversWork) return null;
  const s = STEPS[step];
  return (
    <div
      className="fixed bottom-6 right-6 z-50 max-w-sm"
      data-testid="onboarding-tour"
    >
      <Card className="p-5 shadow-2xl border-primary/40">
        <div className="flex items-start gap-3">
          <div className="h-9 w-9 rounded-lg bg-primary/15 flex items-center justify-center flex-shrink-0">
            <Sparkles className="h-4 w-4 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2 mb-1">
              <h3 className="font-semibold text-sm">{s.title}</h3>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 -mr-2 -mt-1"
                onClick={dismiss}
                data-testid="onboarding-dismiss"
                aria-label="Dismiss"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">{s.body}</p>
            <div className="mt-4 flex items-center justify-between">
              <div className="flex gap-1">
                {STEPS.map((_, i) => (
                  <span
                    key={i}
                    className={`h-1.5 w-1.5 rounded-full ${
                      i === step ? "bg-primary" : "bg-muted-foreground/30"
                    }`}
                  />
                ))}
              </div>
              <div className="flex gap-2">
                {s.href && s.cta && (
                  <Link href={s.href} onClick={dismiss}>
                    <Button size="sm" variant="outline" className="h-7 text-xs">
                      {s.cta}
                    </Button>
                  </Link>
                )}
                {step < STEPS.length - 1 ? (
                  <Button
                    size="sm"
                    className="h-7 text-xs gap-1"
                    onClick={() => setStep((s) => s + 1)}
                    data-testid="onboarding-next"
                  >
                    Next <ChevronRight className="h-3 w-3" />
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    className="h-7 text-xs"
                    onClick={dismiss}
                    data-testid="onboarding-done"
                  >
                    Done
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
