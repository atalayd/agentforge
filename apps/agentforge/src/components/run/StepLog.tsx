import { useEffect, useRef, useState } from "react";
import { CheckCircle2, CornerDownRight, Loader2, Search, TerminalSquare, Settings2, XCircle, Wrench } from "lucide-react";
import type { LogItem, StepItem } from "@/lib/run-view";

const ICONS: Record<string, typeof TerminalSquare> = {
  agent: TerminalSquare,
  orchestrator: Settings2,
  tool: Wrench,
};

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

function StepCard({ step, now }: { step: StepItem; now: number }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = step.nodeType === "tool" && /search/i.test(step.label) ? Search : (ICONS[step.nodeType] ?? TerminalSquare);
  const running = step.status === "running";
  const stopped = step.status === "stopped";
  const isLead = step.nodeType === "orchestrator";
  const body = isLead
    ? running
      ? "Deciding who goes next."
      : stopped
        ? "Stopped before it answered."
        : "Collected the team's work and answered."
    : step.text || step.output || "";
  const long = body.length > 420;
  const shown = long && !expanded ? `${body.slice(0, 420).trimEnd()}...` : body;
  const elapsed =
    step.startedAt != null && !stopped
      ? (step.finishedAt ?? (running ? now : step.startedAt)) - step.startedAt
      : null;

  return (
    <div
      className={`af-step-in rounded-lg border bg-card transition-colors ${
        running ? "border-orange-300 shadow-[0_0_0_3px_rgba(249,115,22,0.08)]" : step.status === "error" ? "border-red-300" : ""
      }`}
      data-testid="step-card"
      data-status={step.status}
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b">
        <Icon className={`h-4 w-4 shrink-0 ${running ? "text-orange-500" : "text-muted-foreground"}`} />
        <span className="font-medium text-sm truncate">{step.label}</span>
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{step.nodeType}</span>
        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground font-mono tabular-nums">
          {elapsed != null && seconds(elapsed)}
          {running && <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" />}
          {stopped && <span className="font-sans">Stopped</span>}
          {step.status === "finished" && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />}
          {step.status === "error" && <XCircle className="h-3.5 w-3.5 text-destructive" />}
        </span>
      </div>
      {(shown || running) && (
        <div className={`px-3 py-2.5 text-sm whitespace-pre-wrap break-words leading-relaxed ${isLead ? "text-muted-foreground italic" : ""}`}>
          {shown}
          {running && !isLead && <span className="af-cursor" />}
          {long && (
            <button
              type="button"
              className="block mt-1 text-xs font-medium text-primary hover:underline not-italic"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? "Show less" : "Show all"}
            </button>
          )}
        </div>
      )}
      {step.error && <div className="px-3 py-2 text-sm text-destructive whitespace-pre-wrap">{step.error}</div>}
    </div>
  );
}

type Props = {
  items: LogItem[];
  live: boolean;
  /** Clock used for the running step's timer: wall time live, recorded time in a replay. */
  now: number;
  /** Keep the newest step in view. Off on phones, where it would scroll the canvas away. */
  follow: boolean;
};

/** The run as it happens, one card per step, newest at the bottom. */
export function StepLog({ items, live, now, follow }: Props) {
  const endRef = useRef<HTMLDivElement>(null);

  // Follow the newest step while the run is live, without fighting a reader
  // who has scrolled back up.
  const count = items.length;
  useEffect(() => {
    if (!live || !follow || !endRef.current) return;
    const scroller = endRef.current.closest("[data-scroll-root]");
    if (!scroller) return;
    const nearBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 240;
    if (nearBottom) endRef.current.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count, live, follow]);

  if (items.length === 0) {
    return (
      <div className="text-sm text-muted-foreground border border-dashed rounded-lg p-6 text-center">
        {live ? "Waiting for the first step..." : "This run has no recorded steps."}
      </div>
    );
  }

  return (
    <div className="space-y-2.5" data-testid="step-log">
      {items.map((item) =>
        item.kind === "route" ? (
          <div key={item.key} className="af-step-in flex items-center gap-1.5 pl-2 text-xs text-purple-600" data-testid="route-note">
            <CornerDownRight className="h-3.5 w-3.5" />
            <span>
              {item.from} hands off to <span className="font-semibold">{item.to}</span>
            </span>
          </div>
        ) : (
          <StepCard key={item.key} step={item} now={now} />
        ),
      )}
      <div ref={endRef} />
    </div>
  );
}
