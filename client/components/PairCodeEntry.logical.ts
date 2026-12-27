import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { strings } from '../constants/strings';
import { useAuth } from '../context/AuthContext';
import { approveDevice } from '../lib/auth/api';
import { getAccessToken } from '../lib/auth/memory';
import { normalizePairCode, pairCodeDigits, pairCodeFromUrl } from '../lib/auth/pair';
import { ensureFreshAccess } from '../lib/auth/session';
import type { PairCodeEntryState, PairCodeStatus } from './PairCodeEntry.type';

const sentCodes = new Map<string, Promise<boolean>>();

function queryCode(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return pairCodeFromUrl(raw ? `?code=${raw}` : '') ?? '';
}

export function usePairCodeEntry(): PairCodeEntryState {
  const params = useLocalSearchParams<{ code?: string | string[] }>();
  const incoming = queryCode(params.code);
  const router = useRouter();
  const { clearPendingPairCode } = useAuth();
  const [code, setCode] = useState(incoming);
  const [status, setStatus] = useState<PairCodeStatus>('idle');
  const [error, setError] = useState('');
  const sent = useRef('');

  const submitValue = async (value: string) => {
    const next = normalizePairCode(value) ?? '';
    if (!next) {
      setStatus('error');
      setError(strings.loginPairExpired);
      return;
    }
    setStatus('sending');
    setError('');
    let flight = sentCodes.get(next);
    if (!flight) {
      flight = (async () => {
        await ensureFreshAccess();
        const token = getAccessToken();
        return token ? approveDevice(next, token) : false;
      })();
      sentCodes.set(next, flight);
    }
    const ok = await flight;
    if (!ok) sentCodes.delete(next);
    if (!ok) {
      setStatus('error');
      setError(strings.loginPairExpired);
      return;
    }
    clearPendingPairCode();
    setStatus('done');
  };

  useEffect(() => {
    if (!incoming || sent.current === incoming) return;
    sent.current = incoming;
    setCode(incoming);
    void submitValue(incoming);
  }, [incoming]);

  return {
    code,
    status,
    error,
    setCode: (value: string) => {
      setStatus('idle');
      setError('');
      setCode(pairCodeDigits(value));
    },
    submit: () => {
      void submitValue(code);
    },
    scan: () => router.push('/pair-scan'),
  };
}
