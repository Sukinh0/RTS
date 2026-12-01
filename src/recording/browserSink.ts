export const RECORDING_ENDPOINT = '/__gravacao';

export function recordingId(date: Date, random = Math.random()): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-`
    + `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}-`
    + random.toString(36).slice(2, 6).padEnd(4, '0');
}

/** Sends recorded lines to the local dev server in order, keeping them until it confirms. */
export function createBrowserSink(id: string, onStatus: (ok: boolean) => void, signal: AbortSignal) {
  const queue: string[] = [];
  let sending = false;
  const send = async (lines: string[], keepalive: boolean) => {
    const response = await fetch(RECORDING_ENDPOINT, {
      method: 'POST', keepalive, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, linhas: lines }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  };
  const flush = async () => {
    if (sending || queue.length === 0) return;
    sending = true;
    const lines = queue.slice(0, 200);
    try {
      await send(lines, false);
      queue.splice(0, lines.length);
      onStatus(true);
    } catch {
      onStatus(false);
    } finally {
      sending = false;
    }
  };
  const timer = window.setInterval(() => void flush(), 1000);
  // Closing the tab: one last try with what is left (a batch already on its way is not repeated).
  window.addEventListener('pagehide', () => {
    if (!sending && queue.length > 0) void send(queue.splice(0, 20), true).catch(() => undefined);
  }, { signal });
  signal.addEventListener('abort', () => window.clearInterval(timer));
  return (line: string) => { queue.push(line); };
}
