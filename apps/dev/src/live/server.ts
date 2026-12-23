import { startEngine } from '@tupa/demo/engine';

export const ORIGIN = 'http://localhost:8787';

/** A real Tupa server that runs in the page. Closing the page forgets everything. */
export const startServer = async () => (await startEngine({ origin: ORIGIN })).request;
