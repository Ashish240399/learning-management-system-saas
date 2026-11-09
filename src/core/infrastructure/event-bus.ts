import type { CollectionName } from "../domain/types";

export type DataChangeEvent = { collection: CollectionName | "session"; type: "created" | "updated" | "deleted" | "reset" | "changed"; id?: string };
type Listener = (e: DataChangeEvent) => void;

/** Tiny pub/sub used by services to notify the UI of data changes. */
export class EventBus {
  private listeners = new Set<Listener>();

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: DataChangeEvent) {
    for (const l of [...this.listeners]) l(event);
  }
}
