import { EventEmitter } from "node:events";

type Listener = (event: unknown) => void;

class RunStreamHub {
  private emitters = new Map<string, EventEmitter>();
  private finished = new Set<string>();

  private get(runId: string): EventEmitter {
    let e = this.emitters.get(runId);
    if (!e) {
      e = new EventEmitter();
      e.setMaxListeners(0);
      this.emitters.set(runId, e);
    }
    return e;
  }

  publish(runId: string, event: unknown): void {
    this.get(runId).emit("event", event);
  }

  finish(runId: string): void {
    this.finished.add(runId);
    this.get(runId).emit("end");
    setTimeout(() => {
      this.emitters.delete(runId);
      this.finished.delete(runId);
    }, 60_000);
  }

  isFinished(runId: string): boolean {
    return this.finished.has(runId);
  }

  subscribe(runId: string, onEvent: Listener, onEnd: () => void): () => void {
    const e = this.get(runId);
    e.on("event", onEvent);
    e.once("end", onEnd);
    return () => {
      e.off("event", onEvent);
      e.off("end", onEnd);
    };
  }
}

export const runStreamHub = new RunStreamHub();
