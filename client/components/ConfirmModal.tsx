import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, Text, View } from 'react-native';
import { colors } from '../constants/theme';
import { TvPressable } from './TvPressable';
import { useConfirmModalBack } from './ConfirmModal.logical';
import { confirmModalStyles as styles } from './ConfirmModal.style';
import type { ConfirmModalProps } from './ConfirmModal.type';

export function ConfirmModal({
  visible,
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  useConfirmModalBack(visible, onCancel);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <Pressable style={styles.backdrop} onPress={onCancel}>
        <Pressable
          style={styles.sheet}
          onPress={(event) => event.stopPropagation()}
        >
          <View style={styles.iconWrap}>
            <Ionicons name="trash-outline" size={22} color={colors.accent} />
          </View>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.body}>{body}</Text>
          <View style={styles.actions}>
            <TvPressable
              onPress={onConfirm}
              hasTVPreferredFocus={visible}
              style={styles.confirm}
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
            >
              <Text style={styles.confirmText}>{confirmLabel}</Text>
            </TvPressable>
            <TvPressable
              onPress={onCancel}
              style={styles.cancel}
              accessibilityRole="button"
              accessibilityLabel={cancelLabel}
            >
              <Text style={styles.cancelText}>{cancelLabel}</Text>
            </TvPressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
