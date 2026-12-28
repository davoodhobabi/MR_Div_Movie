import { useState } from 'react';
import { loginAdmin } from '../lib/api';
import type { LoginGateProps, LoginGateState } from './LoginGate.type';

export function useLoginGate({ onLoggedIn }: LoginGateProps): LoginGateState {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = () => {
    if (username.trim().length < 3) {
      setError('نام کاربری را وارد کن');
      return;
    }
    if (password.trim().length < 8) {
      setError('رمز را وارد کن');
      return;
    }
    setBusy(true);
    setError('');
    void loginAdmin(username.trim(), password.trim()).then((token) => {
      setBusy(false);
      if (!token) {
        setError('نام کاربری یا رمز نادرست است');
        return;
      }
      onLoggedIn();
    });
  };

  return {
    username,
    password,
    passwordVisible,
    error,
    busy,
    setUsername,
    setPassword,
    togglePasswordVisible: () => setPasswordVisible((value) => !value),
    submit,
  };
}
