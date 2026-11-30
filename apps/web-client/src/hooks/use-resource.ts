import { useCallback, useEffect, useState } from 'react';

type Resource<T> = { loading: boolean; data?: T; error?: string };

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>, refreshIntervalMs?: number) {
  const [state, setState] = useState<Resource<T>>({ loading: true });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true });
    let pending = false;
    async function request(silent = false) {
      if (pending) return;
      pending = true;
      try {
        const data = await load(controller.signal);
        if (!controller.signal.aborted) setState({ loading: false, data });
      } catch (error) {
        if (!silent && !controller.signal.aborted) {
          setState({ loading: false, error: error instanceof Error ? error.message : 'No pudimos consultar la carta.' });
        }
      } finally {
        pending = false;
      }
    }
    void request();
    const interval = refreshIntervalMs ? window.setInterval(() => {
      if (!document.hidden) void request(true);
    }, refreshIntervalMs) : undefined;
    return () => {
      window.clearInterval(interval);
      controller.abort();
    };
  }, [load, attempt, refreshIntervalMs]);
  return { ...state, retry };
}
