import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, useWindowDimensions } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { strings } from '../constants/strings';
import { pollDevice, requestOtp, startDevice, verifyOtp } from '../lib/auth/api';
import { pairPageUrl } from '../lib/auth/pair';
import { useLayout } from '../lib/layout';
import type { LoginGateState } from './LoginGate.type';

const SHEET_OFFSET = 520;

function digits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/\D/g, '');
}

function phoneReady(value: string): boolean {
  const phone = digits(value);
  return /^09\d{9}$/.test(phone) || /^9\d{9}$/.test(phone) || /^989\d{9}$/.test(phone) || /^00989\d{9}$/.test(phone);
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
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<LoginGateState['phase']>('phone');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [pairCode, setPairCode] = useState('');
  const [pairUrl, setPairUrl] = useState('');
  const [easyOpen, setEasyOpen] = useState(false);
  const sheet = useSheetMotion(easyOpen && !split);

  useEffect(() => {
    if (split) setEasyOpen(false);
  }, [split]);

  useEffect(() => {
    if (phase !== 'code') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase]);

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

  const sendCode = () => {
    if (sending) return;
    if (!phoneReady(phone)) {
      setError(strings.loginInvalidPhone);
      return;
    }
    setSending(true);
    setError('');
    void requestOtp(phone).then((ok) => {
      setSending(false);
      if (!ok) {
        setError(strings.loginFailed);
        return;
      }
      setPhase('code');
      setResendAt(Date.now() + 60_000);
      setNow(Date.now());
    });
  };

  const verifyCode = () => {
    if (sending) return;
    const next = digits(code);
    if (!/^\d{5}$/.test(next)) {
      setError(strings.loginInvalidCode);
      return;
    }
    setSending(true);
    setError('');
    void verifyOtp(phone, next).then(async (result) => {
      setSending(false);
      if (result.status === 'ok') {
        await signIn(result.tokens);
        return;
      }
      setError(result.status === 'locked' ? strings.loginLocked : strings.loginInvalidCode);
    });
  };

  const changePhone = () => {
    setPhase('phone');
    setCode('');
    setError('');
  };

  const qrSize = split ? Math.min(isTv ? 360 : 300, Math.max(220, Math.floor(width / 2) - 160)) : 240;

  return {
    phone,
    code,
    phase,
    error,
    sending,
    resendIn: Math.max(0, Math.ceil((resendAt - now) / 1000)),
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
    setPhone,
    setCode,
    sendCode,
    verifyCode,
    changePhone,
  };
}
