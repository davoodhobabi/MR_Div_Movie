import { ActivityIndicator, Text, View } from 'react-native';
import { CameraView } from 'expo-camera';
import { strings } from '../constants/strings';
import { colors } from '../constants/theme';
import { usePairScanner } from './PairScanner.logical';
import { styles } from './PairScanner.style';
import { TvPressable } from './TvPressable';

export function PairScanner() {
  const scanner = usePairScanner();
  if (!scanner.ready) {
    return (
      <View style={styles.prompt}>
        <ActivityIndicator color={colors.text} />
      </View>
    );
  }
  if (!scanner.granted) {
    return (
      <View style={styles.prompt}>
        <Text style={styles.hint}>{strings.loginScanDenied}</Text>
        {scanner.canAsk ? (
          <TvPressable onPress={scanner.requestPermission} style={styles.button}>
            <Text style={styles.buttonText}>{strings.loginScanAllow}</Text>
          </TvPressable>
        ) : null}
      </View>
    );
  }
  return (
    <View style={styles.root}>
      <CameraView
        style={styles.camera}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={scanner.onBarcodeScanned}
      />
    </View>
  );
}
