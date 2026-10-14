"use client";

import { useCallback, useEffect, useRef, useState, type DependencyList } from "react";

export type Async<T> = {
  data: T | undefined;
  error: Error | null;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (updater: T | undefined | ((prev: T | undefined) => T | undefined)) => void;
};

/**
 * Carga asíncrona con estado. Descarta respuestas viejas: si los filtros
 * cambian mientras una búsqueda está en vuelo, gana la última.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: DependencyList, opts: { enabled?: boolean } = {}): Async<T> {
  const enabled = opts.enabled ?? true;
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(enabled);
  const ticket = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const run = useCallback(async () => {
    const my = ++ticket.current;
    setLoading(true);
    setError(null);
    try {
      const v = await fnRef.current();
      if (my === ticket.current) setDataState(v);
    } catch (e) {
      if (my === ticket.current) setError(e instanceof Error ? e : new Error(String(e)));
    } finally {
      if (my === ticket.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (enabled) void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);

  const setData = useCallback((u: T | undefined | ((prev: T | undefined) => T | undefined)) => {
    setDataState((prev) => (typeof u === "function" ? (u as (p: T | undefined) => T | undefined)(prev) : u));
  }, []);

  return { data, error, loading, reload: run, setData };
}

/**
 * Relee algo cada `interval` ms mientras `enabled`, y al volver a la pestaña.
 * Para trabajos largos: el backend real se va a leer igual (polling), así que
 * las vistas no cambian al recablear.
 */
export function usePoll(fn: () => void | Promise<void>, interval: number, enabled = true) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const tick = () => {
      if (document.visibilityState === "visible") void fnRef.current();
    };
    const id = setInterval(tick, interval);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [interval, enabled]);
}

/** Acción con estado de envío y error legible ("qué pasó y qué hacer"). */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const run = useCallback(async (...args: A): Promise<R | undefined> => {
    setPending(true);
    setError(null);
    try {
      return await fnRef.current(...args);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Algo falló. Vuelve a intentarlo.");
      return undefined;
    } finally {
      setPending(false);
    }
  }, []);
  return { run, pending, error, clearError: () => setError(null) };
}
