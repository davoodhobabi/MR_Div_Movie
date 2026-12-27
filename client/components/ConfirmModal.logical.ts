import { useEffect } from 'react';
import { BackHandler } from 'react-native';

export function useConfirmModalBack(visible: boolean, onCancel: () => void) {
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCancel();
      return true;
    });
    return () => sub.remove();
  }, [visible, onCancel]);
}
