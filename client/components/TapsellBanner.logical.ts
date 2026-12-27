import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PlayAdResult, TapsellPlayAdApi, TapsellWebAd } from './TapsellBanner.type';
import appConfig from '../app.json';
import { tapsellConfig } from '../constants/tapsell';
import { markPlayAdShown, playAdIsDue } from '../lib/ads/playAdWindow';
import { isAndroidTv } from '../lib/tv';
import { tapsellBannerHeight } from './TapsellBanner.style';

export const TapsellBannerInsetContext = createContext(0);
export const TapsellPlayAdContext = createContext<TapsellPlayAdApi>({
  hold: async () => {},
  dismiss: () => {},
});

export function useTapsellBannerInset() {
  return useContext(TapsellBannerInsetContext);
}

export function useTapsellPlaybackAd() {
  return useContext(TapsellPlayAdContext);
}

function configuredValue(value?: string) {
  return value?.trim() ?? '';
}

const APP_PACKAGE = appConfig.expo.android.package;
const APP_VERSION_NAME = appConfig.expo.version;
const APP_VERSION_CODE = appConfig.expo.android.versionCode;

function adsEnabled() {
  const configured =
    configuredValue(tapsellConfig.appKey).length > 0 &&
    configuredValue(tapsellConfig.bannerZoneId).length > 0;
  if (!configured) return false;
  if (Platform.OS === 'web') return true;
  return Platform.OS === 'android' && !isAndroidTv();
}

function webDevice(): { deviceOs: 'android'; deviceOsVersion: string } {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const android = ua.match(/Android\s+(\d+(?:\.\d+)*)/i);
  return { deviceOs: 'android', deviceOsVersion: android?.[1] || '14' };
}

let sdkReady: Promise<void> | null = null;
let playQueue: Promise<void> = Promise.resolve();

function enqueuePlay(task: () => Promise<void>) {
  const run = playQueue.then(task, task);
  playQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function ensureSdk(
  tapsell: typeof import('@react-native-tapsell-mediation/tapsell'),
) {
  if (!sdkReady) {
    sdkReady = tapsell.initialize().catch((error: unknown) => {
      sdkReady = null;
      throw error;
    });
  }
  await sdkReady;
}

function waitForInterstitial(
  tapsell: typeof import('@react-native-tapsell-mediation/tapsell'),
  id: string,
  contentKey: string,
) {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let saw = false;
    const finish = (shown: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(shown);
    };
    const timer = setTimeout(() => finish(saw), 120000);
    try {
      tapsell.showInterstitialAd(id, {
        onAdImpression() {
          saw = true;
          void markPlayAdShown(contentKey);
        },
        onAdClicked() {},
        onAdFailed() {
          finish(saw);
        },
        onAdClosed() {
          if (!saw) void markPlayAdShown(contentKey);
          finish(true);
        },
      });
    } catch {
      finish(false);
    }
  });
}

async function presentInterstitial(
  contentKey: string,
  isCurrent: () => boolean,
): Promise<PlayAdResult> {
  if (!adsEnabled() || !isCurrent()) return 'skipped';
  if (!(await playAdIsDue(contentKey))) return 'skipped';
  if (!isCurrent()) return 'skipped';
  if (Platform.OS === 'web') return 'failed';
  try {
    const tapsell = await import('@react-native-tapsell-mediation/tapsell');
    await ensureSdk(tapsell);
    if (!isCurrent()) return 'skipped';
    const zoneId = configuredValue(tapsellConfig.bannerZoneId);
    const id = await Promise.race([
      tapsell.requestInterstitialAd(zoneId),
      new Promise<string>((resolve) => {
        setTimeout(() => resolve(''), 12000);
      }),
    ]);
    if (!id || !isCurrent()) return id ? 'skipped' : 'failed';
    const shown = await waitForInterstitial(tapsell, id, contentKey);
    return shown ? 'shown' : 'failed';
  } catch {
    return 'failed';
  }
}

let webSdk: typeof import('tapsell-sdk-js').TapsellSdk | null = null;
let webReady: Promise<void> | null = null;

async function ensureWebSdk() {
  const sdk = (await import('tapsell-sdk-js')).TapsellSdk;
  webSdk = sdk;
  if (!webReady) {
    const device = webDevice();
    webReady = sdk
      .init({
        appKey: configuredValue(tapsellConfig.appKey),
        appPackageName: APP_PACKAGE,
        appVersionCode: APP_VERSION_CODE,
        appVersionName: APP_VERSION_NAME,
        deviceOs: device.deviceOs,
        deviceOsVersion: device.deviceOsVersion,
        platform: 'WEB',
      })
      .catch((error: unknown) => {
        webReady = null;
        throw error;
      });
  }
  await webReady;
  return sdk;
}

export function clickTapsellWebAd(adId: string) {
  webSdk?.clickNativeAd(adId);
}

export function useTapsellPlaybackController() {
  const [bannerKey, setBannerKey] = useState<string | null>(null);
  const { height, webAd, reportWebHeight } = useTapsellBanner(bannerKey);
  const api = useMemo<TapsellPlayAdApi>(
    () => ({
      hold(contentKey, isCurrent) {
        setBannerKey(null);
        return enqueuePlay(async () => {
          const result = await presentInterstitial(contentKey, isCurrent);
          if (result === 'failed' && isCurrent()) setBannerKey(contentKey);
        });
      },
      dismiss() {
        setBannerKey(null);
      },
    }),
    [],
  );
  return { api, height, webAd, reportWebHeight };
}

function useTapsellBanner(bannerKey: string | null) {
  const insets = useSafeAreaInsets();
  const bottomRef = useRef(insets.bottom);
  bottomRef.current = insets.bottom;
  const [height, setHeight] = useState(0);
  const [webAd, setWebAd] = useState<TapsellWebAd | null>(null);
  const zoneId = configuredValue(tapsellConfig.bannerZoneId);
  const enabled = Boolean(bannerKey) && adsEnabled();
  const reportWebHeight = (value: number) => {
    if (value > 0) setHeight(Math.round(value));
  };

  useEffect(() => {
    if (!enabled || !bannerKey) {
      setHeight(0);
      setWebAd(null);
      return;
    }

    const handle: { id: string | null; cancelled: boolean } = {
      id: null,
      cancelled: false,
    };

    const runWeb = async () => {
      if (!(await playAdIsDue(bannerKey))) return;
      const sdk = await ensureWebSdk();
      if (handle.cancelled) return;
      const id = await sdk.requestNativeAd(zoneId);
      if (handle.cancelled) {
        sdk.destroyNativeAd(id);
        return;
      }
      handle.id = id;
      const creative: TapsellWebAd = {
        adId: id,
        title: '',
        description: '',
        logo: '',
        imageUrl: '',
        cta: '',
      };
      sdk.showNativeAd(
        id,
        {
          setTitle(title) {
            creative.title = title;
          },
          setDescription(description) {
            creative.description = description;
          },
          setLogo(logo) {
            creative.logo = logo;
          },
          setBannerImageUrl(imageUrl) {
            creative.imageUrl = imageUrl;
          },
          setCallToActionText(cta) {
            creative.cta = cta;
          },
        },
        {
          onAdImpression() {
            void markPlayAdShown(bannerKey);
          },
          onAdClicked() {},
          onAdFailed() {
            if (!handle.cancelled) {
              setWebAd(null);
              setHeight(0);
            }
            sdk.destroyNativeAd(id);
          },
        },
      );
      if (!handle.cancelled) setWebAd({ ...creative });
    };

    const run = async () => {
      if (Platform.OS === 'web') {
        await runWeb();
        return;
      }
      if (!(await playAdIsDue(bannerKey))) return;
      const tapsell = await import('@react-native-tapsell-mediation/tapsell');
      await ensureSdk(tapsell);
      if (handle.cancelled) return;
      const id = await tapsell.requestBannerAd(zoneId, tapsell.BannerSize.BANNER_320_50);
      if (handle.cancelled) {
        tapsell.destroyBannerAd(id);
        return;
      }
      handle.id = id;
      tapsell.showBannerAd(
        id,
        tapsell.BannerPosition.Bottom,
        {
          onAdImpression() {
            void markPlayAdShown(bannerKey);
          },
          onAdClicked() {},
          onAdFailed() {
            if (!handle.cancelled) setHeight(0);
            tapsell.destroyBannerAd(id);
          },
        },
        { bottom: Math.round(PixelRatio.get() * bottomRef.current) },
      );
      if (!handle.cancelled) setHeight(tapsellBannerHeight);
    };

    void run().catch(() => {
      if (!handle.cancelled) setHeight(0);
    });

    return () => {
      handle.cancelled = true;
      setHeight(0);
      setWebAd(null);
      const id = handle.id;
      if (!id) return;
      if (Platform.OS === 'web') {
        webSdk?.destroyNativeAd(id);
        return;
      }
      void import('@react-native-tapsell-mediation/tapsell').then((tapsell) => {
        tapsell.destroyBannerAd(id);
      });
    };
  }, [bannerKey, enabled, zoneId]);

  return { height, webAd, reportWebHeight };
}
