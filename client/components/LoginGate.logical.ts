import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, useWindowDimensions } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { strings } from '../constants/strings';
import { loginAccount, pollDevice, registerAccount, startDevice } from '../lib/auth/api';
import { pairPageUrl } from '../lib/auth/pair';
import { useLayout } from '../lib/layout';
import type { LoginGateState, LoginMode } from './LoginGate.type';

const SHEET_OFFSET = 520;

function emailReady(value: string): boolean {
  const email = value.trim().toLowerCase();
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email);
}

function useSheetMotion(open: boolean) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(SHEET_OFFSET)).current;
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      if (!mounted) {
        opacity.setValue(0);
        translateY.setValue(SHEET_OFFSET);
        setMounted(true);
      }
      return;
    }
    if (!mounted) return;
    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: SHEET_OFFSET,
        duration: 220,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    animation.start(({ finished }) => {
      if (finished) setMounted(false);
    });
    return () => animation.stop();
  }, [mounted, open, opacity, translateY]);

  useEffect(() => {
    if (!open || !mounted) return;
    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [mounted, open, opacity, translateY]);

  return {
    mounted,
    backdropStyle: { opacity },
    sheetStyle: { transform: [{ translateY }] },
  };
}

export function useLoginGate(): LoginGateState {
  const { signIn } = useAuth();
  const { width } = useWindowDimensions();
  const { isDesktop, isTv } = useLayout();
  const split = isDesktop || isTv;
  const [mode, setMode] = useState<LoginMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [pairCode, setPairCode] = useState('');
  const [pairUrl, setPairUrl] = useState('');
  const [easyOpen, setEasyOpen] = useState(false);
  const sheet = useSheetMotion(easyOpen && !split);

  useEffect(() => {
    if (split) setEasyOpen(false);
  }, [split]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const loop = async () => {
      const started = await startDevice();
      if (stopped) return;
      if (!started) {
        timer = setTimeout(() => void loop(), 10_000);
        return;
      }
      setPairCode(started.code);
      setPairUrl(pairPageUrl(started.code));
      const tick = async () => {
        if (stopped) return;
        if (Date.now() >= started.expiresAt - 500) {
          void loop();
          return;
        }
        const result = await pollDevice(started.code);
        if (stopped) return;
        if (result.status === 'tokens') {
          await signIn(result.tokens);
          return;
        }
        if (result.status === 'expired') {
          void loop();
          return;
        }
        timer = setTimeout(() => void tick(), 2000);
      };
      timer = setTimeout(() => void tick(), 2000);
    };
    void loop();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [signIn]);

  const submit = () => {
    if (sending) return;
    if (!emailReady(email)) {
      setError(strings.loginInvalidEmail);
      return;
    }
    if (password.length < 8) {
      setError(strings.loginShortPassword);
      return;
    }
    if (mode === 'register' && password !== confirm) {
      setError(strings.loginMismatch);
      return;
    }
    setSending(true);
    setError('');
    const request =
      mode === 'register'
        ? registerAccount(email.trim(), password)
        : loginAccount(email.trim(), password);
    void request.then(async (result) => {
      setSending(false);
      if (result.status === 'ok') {
        await signIn(result.tokens);
        return;
      }
      if (result.status === 'exists') {
        setError(strings.loginExists);
        return;
      }
      if (result.status === 'locked') {
        setError(strings.loginLocked);
        return;
      }
      if (result.status === 'failed') {
        setError(strings.loginFailed);
        return;
      }
      setError(mode === 'register' ? strings.loginFailed : strings.loginInvalidAuth);
    });
  };

  const qrSize = split ? Math.min(isTv ? 360 : 300, Math.max(220, Math.floor(width / 2) - 160)) : 240;

  return {
    mode,
    email,
    password,
    confirm,
    passwordVisible,
    confirmVisible,
    error,
    sending,
    pairUrl,
    pairCode,
    split,
    qrSize,
    easyOpen,
    openEasy: () => setEasyOpen(true),
    closeEasy: () => setEasyOpen(false),
    sheetMounted: sheet.mounted,
    sheetBackdropStyle: sheet.backdropStyle,
    sheetStyle: sheet.sheetStyle,
    setEmail: (value: string) => {
      setError('');
      setEmail(value);
    },
    setPassword: (value: string) => {
      setError('');
      setPassword(value);
    },
    setConfirm: (value: string) => {
      setError('');
      setConfirm(value);
    },
    togglePasswordVisible: () => setPasswordVisible((value) => !value),
    toggleConfirmVisible: () => setConfirmVisible((value) => !value),
    submit,
    showRegister: () => {
      setMode('register');
      setConfirm('');
      setError('');
    },
    showLogin: () => {
      setMode('login');
      setConfirm('');
      setError('');
    },
  };
}
