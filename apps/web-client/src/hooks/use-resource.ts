import { useCallback, useEffect, useState } from 'react';

type Resource<T> = { loading: boolean; data?: T; error?: string };

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<Resource<T>>({ loading: true });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true });
    void load(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ loading: false, data });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState({ loading: false, error: error instanceof Error ? error.message : 'No pudimos consultar la carta.' });
    });
    return () => controller.abort();
  }, [load, attempt]);
  return { ...state, retry };
}
