import { useState } from 'react';
import { strings } from '../constants/strings';
import { useAuth } from '../context/AuthContext';
import type { PairApproveState } from './PairApprove.type';

export function usePairApprove(): PairApproveState {
  const { pendingPairCode, clearPendingPairCode, approvePendingPair } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const confirm = () => {
    if (busy) return;
    setBusy(true);
    setError('');
    void approvePendingPair().then((ok) => {
      setBusy(false);
      if (!ok) setError(strings.loginPairExpired);
    });
  };

  const cancel = () => {
    setError('');
    clearPendingPairCode();
  };

  return {
    visible: Boolean(pendingPairCode),
    busy,
    error,
    confirm,
    cancel,
  };
}
