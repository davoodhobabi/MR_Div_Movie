import type { Ionicons } from '@expo/vector-icons';
import type { DonitoGoal } from '../lib/donito';

export type SettingsRowProps = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  hint?: string;
  a11y: string;
  last?: boolean;
  external?: boolean;
  danger?: boolean;
  onPress: () => void;
};

export type SettingsScreenState = {
  count: number;
  profileName: string;
  goal: DonitoGoal | null;
  isTv: boolean;
  showDownloads: boolean;
  showInstall: boolean;
  installHint: string;
  installGuideOpen: boolean;
  installGuideTitle: string;
  installGuideBody: string;
  openProfile: () => void;
  openInstall: () => void;
  closeInstallGuide: () => void;
  openContact: () => void;
  openPair: () => void;
  openTelegram: () => void;
  openSupport: () => void;
  openAndroid: () => void;
  openAndroidTv: () => void;
  logout: () => void;
};
