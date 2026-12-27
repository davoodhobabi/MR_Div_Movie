import { useState } from 'react';
import { loginAdmin } from '../lib/api';
import type { LoginGateProps, LoginGateState } from './LoginGate.type';

export function useLoginGate({ onLoggedIn }: LoginGateProps): LoginGateState {
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = () => {
    if (password.trim().length < 8) {
      setError('رمز را وارد کن');
      return;
    }
    setBusy(true);
    setError('');
    void loginAdmin(password.trim()).then((token) => {
      setBusy(false);
      if (!token) {
        setError('رمز نادرست است');
        return;
      }
      onLoggedIn();
    });
  };

  return {
    password,
    passwordVisible,
    error,
    busy,
    setPassword,
    togglePasswordVisible: () => setPasswordVisible((value) => !value),
    submit,
  };
}
