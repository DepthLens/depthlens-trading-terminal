import { useEffect, useSyncExternalStore } from 'react';
import { ensureRecordedPairs, isRecordedSymbol, retainRecordedSymbol, subscribeRecorder } from '@/lib/recorder-api';
export function useRecordedSymbol(symbol: string) {
  const recorded = useSyncExternalStore(subscribeRecorder, () => isRecordedSymbol(symbol), () => false);
  useEffect(() => { const release = retainRecordedSymbol(symbol); void ensureRecordedPairs(); return release; }, [symbol]);
  return recorded;
}
