import '../lib/rtl';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { Stack, usePathname, useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { LoginGate } from '../components/LoginGate';
import { PwaBootstrap } from '../components/PwaBootstrap';
import { PushBootstrap } from '../components/PushBootstrap';
import { TvPressable } from '../components/TvPressable';
import { colors, fonts } from '../constants/theme';
import { strings } from '../constants/strings';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { CatalogProvider } from '../context/CatalogContext';
import { isAndroidTv } from '../lib/tv';

function StackBackButton() {
  const router = useRouter();
  return (
    <TvPressable
      onPress={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/(tabs)');
      }}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={strings.backStep}
      style={styles.backButton}
    >
      <Ionicons name="chevron-forward" size={28} color={colors.text} />
    </TvPressable>
  );
}

function ResumePair() {
  const { pendingPairCode } = useAuth();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (!pendingPairCode || path === '/pair') return;
    router.replace(`/pair?code=${encodeURIComponent(pendingPairCode)}`);
  }, [path, pendingPairCode, router]);
  return null;
}

function AppShell() {
  return (
    <>
      <StatusBar style="light" />
      <ResumePair />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerTitleStyle: {
            fontFamily: fonts.medium,
            fontWeight: '600',
          },
          headerTitleAlign: 'center',
          contentStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="player"
          options={{
            title: 'در حال پخش',
            presentation: 'card',
          }}
        />
        <Stack.Screen name="title/[id]" options={{ title: 'عنوان' }} />
        <Stack.Screen name="person/[id]" options={{ title: 'شخص' }} />
        <Stack.Screen
          name="contact"
          options={{
            title: strings.contactTitle,
            headerLeft: () => <StackBackButton />,
          }}
        />
        <Stack.Screen
          name="profile"
          options={{
            title: strings.profileTitle,
            headerLeft: () => <StackBackButton />,
          }}
        />
        <Stack.Screen
          name="notifications"
          options={{
            title: strings.notificationsTitle,
            headerLeft: () => <StackBackButton />,
          }}
        />
        <Stack.Screen
          name="pair"
          options={{
            title: strings.loginPairTitle,
            headerBackVisible: false,
            headerLeft: () => <StackBackButton />,
          }}
        />
        <Stack.Screen
          name="pair-scan"
          options={{
            title: strings.loginScan,
            headerBackVisible: false,
            headerLeft: () => <StackBackButton />,
          }}
        />
      </Stack>
    </>
  );
}

function SessionGate() {
  const { status } = useAuth();
  if (status === 'loading') {
    return (
      <View style={styles.root}>
        <ActivityIndicator color={colors.text} />
      </View>
    );
  }
  if (status !== 'in') return <LoginGate />;
  return (
    <CatalogProvider>
      <PushBootstrap />
      <AppShell />
    </CatalogProvider>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    [fonts.regular]: require('../assets/fonts/IRANSansXNoEn-Regular.ttf'),
    [fonts.medium]: require('../assets/fonts/IRANSansXNoEn-Medium.ttf'),
    [fonts.bold]: require('../assets/fonts/IRANSansXNoEn-Bold.ttf'),
  });

  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (isAndroidTv()) {
      void ScreenOrientation.unlockAsync();
      return;
    }
    void ScreenOrientation.lockAsync(
      ScreenOrientation.OrientationLock.PORTRAIT_UP,
    );
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflowX;
    const prevBodyOverflow = body.style.overflowX;
    const prevBodyBg = body.style.backgroundColor;
    html.style.overflowX = 'hidden';
    body.style.overflowX = 'hidden';
    body.style.backgroundColor = colors.background;
    return () => {
      html.style.overflowX = prevHtmlOverflow;
      body.style.overflowX = prevBodyOverflow;
      body.style.backgroundColor = prevBodyBg;
    };
  }, []);

  if (!fontsLoaded) {
    return (
      <View style={styles.root}>
        <ActivityIndicator color={colors.text} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <PwaBootstrap />
      <AuthProvider>
        <SessionGate />
      </AuthProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
    backgroundColor: colors.background,
  },
  backButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
