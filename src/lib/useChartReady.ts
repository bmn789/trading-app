import { useEffect, useState } from 'react';
import { initChartState } from './chartStore';

/** True once the saved chart state has been loaded from the server. */
export function useChartReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    initChartState().then(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, []);
  return ready;
}
