import { useEffect } from 'react';
import { squareOffDue, usePaper } from './paperStore';

/** Closes due intraday positions whenever fresh prices arrive (call from any page that polls prices). */
export function useSquareOff(prices: Record<string, number>, dayCloses: Record<string, Record<number, number>>) {
  const { shorts } = usePaper();
  useEffect(() => {
    if (shorts.length) squareOffDue(prices, dayCloses);
  }, [prices, dayCloses, shorts]);
}
