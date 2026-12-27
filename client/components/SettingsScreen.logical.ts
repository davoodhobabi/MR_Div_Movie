import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { strings } from '../constants/strings';
import { useAuth } from '../context/AuthContext';
import { useCatalog } from '../context/CatalogContext';
import { fetchUserProfile } from '../lib/auth/profile';
import { fetchDonitoGoal, type DonitoGoal } from '../lib/donito';
import {
  pwaInstallMode,
  promptPwaInstall,
  subscribePwaInstall,
} from '../lib/pwa/install';
import { useIsTv } from '../lib/tv';
import type { SettingsScreenState } from './SettingsScreen.type';

export function useSettingsScreen(): SettingsScreenState {
  const { count } = useCatalog();
  const { logout } = useAuth();
  const router = useRouter();
  const isTv = useIsTv();
  const [goal, setGoal] = useState<DonitoGoal | null>(null);
  const [profileName, setProfileName] = useState('');
  const [installMode, setInstallMode] = useState(pwaInstallMode);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchDonitoGoal().then((next) => {
      if (!cancelled) setGoal(next);
    });
    void fetchUserProfile().then((profile) => {
      if (!cancelled && profile?.name) setProfileName(profile.name);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    setInstallMode(pwaInstallMode());
    return subscribePwaInstall(() => setInstallMode(pwaInstallMode()));
  }, []);

  const showInstall =
    Platform.OS === 'web' && !isTv && installMode !== 'hidden' && installMode !== 'installed';

  return {
    count,
    profileName,
    goal,
    isTv,
    showDownloads: Platform.OS === 'web',
    showInstall,
    installHint: strings.installPwaHint,
    installGuideOpen,
    installGuideTitle:
      installMode === 'ios' ? strings.installPwaIosTitle : strings.installPwaManualTitle,
    installGuideBody:
      installMode === 'ios' ? strings.installPwaIosBody : strings.installPwaManualBody,
    openInstall: () => {
      if (installMode === 'prompt') {
        void promptPwaInstall();
        return;
      }
      setInstallGuideOpen(true);
    },
    closeInstallGuide: () => setInstallGuideOpen(false),
    openProfile: () => router.push('/profile'),
    openContact: () => router.push('/contact'),
    openPair: () => router.push('/pair'),
    openTelegram: () => {
      void Linking.openURL(strings.telegramChannelUrl);
    },
    openSupport: () => {
      void Linking.openURL(strings.supportMrDivUrl);
    },
    openAndroid: () => {
      void Linking.openURL(strings.downloadAndroidUrl);
    },
    openAndroidTv: () => {
      void Linking.openURL(strings.downloadAndroidTvUrl);
    },
    logout: () => {
      router.replace('/');
      void logout();
    },
  };
}
