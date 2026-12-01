import { useEffect, useRef, useState } from 'react';
import type { Tick } from './liveCandle';

/**
 * Subscribes to /api/stocks/live (server bridge to the provider WebSocket) for one scrip.
 * `live` turns true on the first tick and false when the stream drops.
 */
export function useLiveTicks(scrip: string | null, onTick: (t: Tick) => void): { live: boolean } {
  const [live, setLive] = useState(false);
  const cb = useRef(onTick);
  cb.current = onTick;

  useEffect(() => {
    setLive(false);
    if (!scrip) return;
    let es: EventSource | null = null;

    const open = () => {
      if (es || document.hidden) return;
      es = new EventSource(`/api/stocks/live?scrip-codes=${encodeURIComponent(scrip)}`);
      es.onmessage = (e) => {
        try {
          cb.current(JSON.parse(e.data));
          setLive(true);
        } catch { /* ignore malformed frame */ }
      };
      es.addEventListener('down', () => setLive(false));
      es.onerror = () => setLive(false); // EventSource retries by itself
    };
    const close = () => {
      es?.close();
      es = null;
      setLive(false);
    };
    const onVis = () => (document.hidden ? close() : open());

    open();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      close();
    };
  }, [scrip]);

  return { live };
}
