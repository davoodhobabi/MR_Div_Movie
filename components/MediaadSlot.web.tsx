import { useEffect } from 'react';
import { View } from 'react-native';
import { mediaadConfig } from '../constants/mediaad';
import { ensureMediaadLoader } from './MediaadSlot.logical';
import { styles } from './MediaadSlot.style';

export function MediaadSlot() {
  useEffect(() => {
    ensureMediaadLoader();
  }, []);

  return <View nativeID={mediaadConfig.slotId} style={styles.slot} />;
}
