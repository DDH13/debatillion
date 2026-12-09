import { createContext, useCallback, useContext } from "react";
import { isApiError } from "../../api/client";

/** Called when the backend rejects the admin key: the console locks and asks for it again. */
export const LockContext = createContext<() => void>(() => {});

/** Turns a failed admin call into a message, locking the console on a 403. */
export function useFail(): (e: unknown) => string {
  const lock = useContext(LockContext);
  return useCallback(
    (e: unknown) => {
      if (isApiError(e) && e.status === 403) {
        lock();
        return "The admin key was rejected.";
      }
      return e instanceof Error ? e.message : String(e);
    },
    [lock],
  );
}
