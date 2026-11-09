"use client";

import * as React from "react";
import { toast } from "sonner";

/** Wrap a mutation with pending state + success / error toasts. */
export function useAction() {
  const [pending, setPending] = React.useState(false);
  const run = React.useCallback(async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
    setPending(true);
    try {
      const result = await fn();
      if (success) toast.success(success);
      return result;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
      return undefined;
    } finally {
      setPending(false);
    }
  }, []);
  return { run, pending };
}
