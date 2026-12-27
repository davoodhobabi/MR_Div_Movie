import type { StyleProp, ViewStyle } from 'react-native';

export type LoginMode = 'login' | 'register';

export type LoginGateState = {
  mode: LoginMode;
  email: string;
  password: string;
  confirm: string;
  passwordVisible: boolean;
  confirmVisible: boolean;
  error: string;
  sending: boolean;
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
  setEmail: (value: string) => void;
  setPassword: (value: string) => void;
  setConfirm: (value: string) => void;
  togglePasswordVisible: () => void;
  toggleConfirmVisible: () => void;
  submit: () => void;
  showRegister: () => void;
  showLogin: () => void;
};
