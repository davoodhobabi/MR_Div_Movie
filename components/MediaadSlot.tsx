import { WebView } from 'react-native-webview';
import { mediaadConfig } from '../constants/mediaad';
import { useMediaadFrame } from './MediaadSlot.logical';
import { styles } from './MediaadSlot.style';

export function MediaadSlot() {
  const frame = useMediaadFrame();
  return (
    <WebView
      originWhitelist={['*']}
      source={{ html: frame.html, baseUrl: `https://${mediaadConfig.publisherDomain}` }}
      style={[styles.slot, styles.frame, { height: Math.max(frame.height, 1) }]}
      scrollEnabled={false}
      onMessage={(event) => frame.onMessage(Number(event.nativeEvent.data))}
    />
  );
}
