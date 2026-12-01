import { useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { pairCodeFromUrl } from '../lib/auth/pair';
import type { PairScannerState } from './PairScanner.type';

export function usePairScanner(): PairScannerState {
  const [permission, requestPermission] = useCameraPermissions();
  const { setPendingPairCode } = useAuth();
  const router = useRouter();
  const locked = useRef(false);

  const onBarcodeScanned = ({ data }: { data: string }) => {
    if (locked.current) return;
    const code = pairCodeFromUrl(data);
    if (!code) return;
    locked.current = true;
    setPendingPairCode(code);
    router.replace(`/pair?code=${encodeURIComponent(code)}`);
  };

  return {
    ready: permission != null,
    granted: permission?.granted === true,
    canAsk: permission == null || permission.canAskAgain !== false,
    requestPermission: () => {
      void requestPermission();
    },
    onBarcodeScanned,
  };
}
