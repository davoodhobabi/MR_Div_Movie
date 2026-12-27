import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { registerPushToken } from '../lib/push/api';
import type { PushPlatform } from '../lib/push/api.type';
import { rememberPushToken } from '../lib/push/session';
import type { PushBootstrapState } from './PushBootstrap.type';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

function pushPlatform(): PushPlatform | null {
  if (Platform.OS === 'ios' || Platform.OS === 'android') return Platform.OS;
  return null;
}

function projectId() {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? '';
}

async function readPushToken() {
  const platform = pushPlatform();
  if (!platform) return '';
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'اعلان‌ها',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#E50914',
    });
  }
  const current = await Notifications.getPermissionsAsync();
  let status = current.status;
  if (status !== 'granted') {
    const next = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });
    status = next.status;
  }
  if (status !== 'granted') return '';
  const id = projectId();
  if (!id) return '';
  const token = await Notifications.getExpoPushTokenAsync({ projectId: id });
  return token.data;
}

export function usePushBootstrap(): PushBootstrapState {
  const { status } = useAuth();
  const readyRef = useRef(false);

  useEffect(() => {
    const platform = pushPlatform();
    if (!platform || status !== 'in') return;
    let cancelled = false;
    void readPushToken()
      .then(async (token) => {
        if (cancelled || !token) return;
        rememberPushToken(token);
        readyRef.current = await registerPushToken({ token, platform });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [status]);

  return { ready: readyRef.current };
}
