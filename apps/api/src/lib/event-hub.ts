// Generic in-memory pub/sub with per-key refcount callbacks. Used to fan
// out cluster-status events to all open SSE connections for a given
// (orgId, clusterId) pair without involving an external broker.
//
// Broker fanout: TODO when N >= 2 api replicas. Drop in Redis pub/sub
// behind the same EventHub surface (subscribe/publish/refcount) and
// nothing else changes.

type Listener<T> = (event: T) => void;

export interface EventHubOptions {
  onFirstSubscribe?: (key: string) => void;
  onLastUnsubscribe?: (key: string) => void;
}

export class EventHub<T> {
  private readonly listeners = new Map<string, Set<Listener<T>>>();
  private readonly onFirst?: EventHubOptions["onFirstSubscribe"];
  private readonly onLast?: EventHubOptions["onLastUnsubscribe"];

  constructor(opts: EventHubOptions = {}) {
    this.onFirst = opts.onFirstSubscribe;
    this.onLast = opts.onLastUnsubscribe;
  }

  subscribe(key: string, listener: Listener<T>): () => void {
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    const wasEmpty = set.size === 0;
    set.add(listener);
    if (wasEmpty) this.onFirst?.(key);

    return () => {
      const current = this.listeners.get(key);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(key);
        this.onLast?.(key);
      }
    };
  }

  publish(key: string, event: T): void {
    const set = this.listeners.get(key);
    if (!set) return;
    // Iterate a snapshot so a listener that unsubscribes mid-publish
    // (e.g. by closing its SSE connection) doesn't perturb the loop.
    for (const listener of [...set]) {
      try {
        listener(event);
      } catch {
        // One subscriber failing must not stop the others.
      }
    }
  }
}
