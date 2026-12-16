// The Coach's capture searches (staticLoss, forcedLoss in coach.ts) in a web
// worker, so a long one does not stop the page. One request at a time, in
// the order they come; see materialSearch.ts.

import { answerMaterial, type MaterialRequest } from './materialSearch';

const scope = self as unknown as { onmessage: ((e: MessageEvent<MaterialRequest>) => void) | null; postMessage(m: unknown): void };
scope.onmessage = (e) => scope.postMessage(answerMaterial(e.data));
