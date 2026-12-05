/**
 * React hook around the simulation worker: sends a request whenever the
 * request object changes (debounced) and keeps only the newest answer.
 */

import { useEffect, useRef, useState } from 'react';
import type { SimRequest, SimResponse } from '../sim/protocol.ts';

let worker: Worker | null = null;
let nextId = 1;
const listeners = new Map<number, (r: SimResponse) => void>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('../sim/sim.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<SimResponse>) => {
      const cb = listeners.get(e.data.id);
      listeners.delete(e.data.id);
      cb?.(e.data);
    };
  }
  return worker;
}

type Request<R extends SimRequest> = Omit<R, 'id'>;

export function useSimulation<Q extends SimRequest, A extends SimResponse>(
  request: Request<Q>,
  debounceMs = 150,
): { result: A | null; busy: boolean; error: string | null } {
  const [result, setResult] = useState<A | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const key = JSON.stringify(request);

  useEffect(() => {
    setBusy(true);
    const timer = setTimeout(() => {
      const id = nextId++;
      latest.current = id;
      listeners.set(id, (r) => {
        if (r.id !== latest.current) return;
        setBusy(false);
        if (r.kind === 'error') setError(r.message);
        else {
          setError(null);
          setResult(r as unknown as A);
        }
      });
      getWorker().postMessage({ ...request, id });
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [key, debounceMs]);

  return { result, busy, error };
}
