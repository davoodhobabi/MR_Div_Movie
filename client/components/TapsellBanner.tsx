import type { ReactNode } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import {
  clickTapsellWebAd,
  TapsellBannerInsetContext,
  TapsellPlayAdContext,
  useTapsellBannerInset,
  useTapsellPlaybackController,
} from './TapsellBanner.logical';
import { styles } from './TapsellBanner.style';
import type { TapsellWebAd } from './TapsellBanner.type';

export function TapsellBannerProvider({ children }: { children: ReactNode }) {
  const { api, height, webAd, reportWebHeight } = useTapsellPlaybackController();
  return (
    <TapsellPlayAdContext.Provider value={api}>
      <TapsellBannerInsetContext.Provider value={height}>
        {children}
        {webAd ? (
          <TapsellWebBanner ad={webAd} onHeight={reportWebHeight} />
        ) : null}
      </TapsellBannerInsetContext.Provider>
    </TapsellPlayAdContext.Provider>
  );
}

function TapsellWebBanner({
  ad,
  onHeight,
}: {
  ad: TapsellWebAd;
  onHeight: (height: number) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => clickTapsellWebAd(ad.adId)}
      onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
      style={[styles.webBar, { position: 'fixed' as 'absolute' }]}
    >
      {ad.imageUrl ? (
        <Image source={{ uri: ad.imageUrl }} style={styles.webImage} />
      ) : ad.logo ? (
        <Image source={{ uri: ad.logo }} style={styles.webLogo} />
      ) : null}
      <View style={styles.webCopy}>
        <Text style={styles.webTitle} numberOfLines={1}>
          {ad.title}
        </Text>
        {ad.description ? (
          <Text style={styles.webDescription} numberOfLines={2}>
            {ad.description}
          </Text>
        ) : null}
      </View>
      <View style={styles.webCta}>
        <Text style={styles.webCtaText}>{ad.cta || 'بیشتر بدانید'}</Text>
      </View>
    </Pressable>
  );
}

export function TapsellTopSpace() {
  const height = useTapsellBannerInset();
  if (height <= 0) return null;
  return <View style={[styles.slot, { height }]} />;
}

export { useTapsellPlaybackAd } from './TapsellBanner.logical';
