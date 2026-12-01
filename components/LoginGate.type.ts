import type { StyleProp, ViewStyle } from 'react-native';

export type LoginPhase = 'phone' | 'code';

export type LoginGateState = {
  phone: string;
  code: string;
  phase: LoginPhase;
  error: string;
  sending: boolean;
  resendIn: number;
  pairUrl: string;
  pairCode: string;
  split: boolean;
  qrSize: number;
  easyOpen: boolean;
  openEasy: () => void;
  closeEasy: () => void;
  sheetMounted: boolean;
  sheetBackdropStyle: StyleProp<ViewStyle>;
  sheetStyle: StyleProp<ViewStyle>;
  setPhone: (value: string) => void;
  setCode: (value: string) => void;
  sendCode: () => void;
  verifyCode: () => void;
  changePhone: () => void;
};
