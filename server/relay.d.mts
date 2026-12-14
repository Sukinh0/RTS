import type { Server } from 'node:http';

/** Serves the two-player rooms on `<any path>/salas`; returns how to stop. */
export function attachRooms(httpServer: Server, log?: (line: string) => void): () => void;
