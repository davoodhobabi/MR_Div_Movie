import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, Text, View } from 'react-native';
import { colors } from '../constants/theme';
import { TvPressable } from './TvPressable';
import { usePwaInstallModalBack } from './PwaInstallModal.logical';
import { styles } from './PwaInstallModal.style';
import type { PwaInstallModalProps } from './PwaInstallModal.type';

export function PwaInstallModal({
  visible,
  title,
  body,
  closeLabel,
  onClose,
}: PwaInstallModalProps) {
  usePwaInstallModalBack(visible, onClose);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(event) => event.stopPropagation()}>
          <View style={styles.iconWrap}>
            <Ionicons name="download-outline" size={22} color={colors.text} />
          </View>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.body}>{body}</Text>
          <TvPressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <Text style={styles.closeText}>{closeLabel}</Text>
          </TvPressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
