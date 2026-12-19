import { Check } from "lucide-react";

// One wording and one colour per state on every page that shows a run or a
// step, so "Finished" on the run page does not turn into an orange
// "succeeded" on the compare page.
const STYLE: Record<string, string> = {
  running: "bg-orange-100 text-orange-700 border-orange-200",
  replaying: "bg-purple-100 text-purple-700 border-purple-200",
  succeeded: "bg-emerald-100 text-emerald-700 border-emerald-200",
  finished: "bg-emerald-100 text-emerald-700 border-emerald-200",
  failed: "bg-red-100 text-red-700 border-red-200",
  error: "bg-red-100 text-red-700 border-red-200",
  cancelled: "bg-zinc-100 text-zinc-600 border-zinc-200",
  stopped: "bg-zinc-100 text-zinc-600 border-zinc-200",
  idle: "bg-zinc-100 text-zinc-600 border-zinc-200",
};

const TEXT: Record<string, string> = {
  running: "Running",
  replaying: "Replaying",
  succeeded: "Finished",
  finished: "Done",
  failed: "Failed",
  error: "Failed",
  cancelled: "Stopped",
  stopped: "Stopped",
  idle: "Did not run",
};

export function statusText(status: string): string {
  return TEXT[status] ?? status;
}

export function StatusPill({ status, testId }: { status: string; testId?: string }) {
  const pulsing = status === "running" || status === "replaying";
  return (
    <span
      data-testid={testId}
      data-status={status}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${STYLE[status] ?? STYLE.cancelled}`}
    >
      {pulsing && (
        <span className={`h-1.5 w-1.5 rounded-full af-dot-pulse ${status === "replaying" ? "bg-purple-500" : "bg-orange-500"}`} />
      )}
      {(status === "succeeded" || status === "finished") && <Check className="h-3 w-3" />}
      {statusText(status)}
    </span>
  );
}

/** "manual" -> "Started by hand", for the line under a run's title. */
export function triggerText(triggeredBy: string | null | undefined, forked = false): string {
  if (forked) return "Run again from an earlier run";
  switch (triggeredBy) {
    case "webhook":
      return "Started by a webhook";
    case "cron":
      return "Started on a schedule";
    default:
      return "Started by hand";
  }
}

/** 11523 -> "11.5 s", 640 -> "0.6 s". */
export function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)} s`;
}
