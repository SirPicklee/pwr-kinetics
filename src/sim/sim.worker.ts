/**
 * Web worker: runs simulations off the UI thread.
 */

import type { SimRequest, SimResponse } from './protocol.ts';
import { runControlRequest, runScenarioRequest } from './runners.ts';
import { runValidation } from './validation.ts';

const ctx = self as unknown as {
  postMessage(message: SimResponse): void;
  onmessage: ((e: MessageEvent<SimRequest>) => void) | null;
};

ctx.onmessage = (e) => {
  const req = e.data;
  try {
    if (req.kind === 'scenario') ctx.postMessage(runScenarioRequest(req));
    else if (req.kind === 'control') ctx.postMessage(runControlRequest(req));
    else ctx.postMessage({ kind: 'validation', id: req.id, result: runValidation() });
  } catch (err) {
    ctx.postMessage({ kind: 'error', id: req.id, message: err instanceof Error ? err.message : String(err) });
  }
};
