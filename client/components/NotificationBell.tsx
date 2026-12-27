import { Ionicons } from '@expo/vector-icons';
import { Text, View } from 'react-native';
import { strings } from '../constants/strings';
import { colors } from '../constants/theme';
import { Glass } from './Glass';
import { TvPressable } from './TvPressable';
import { useNotificationBell } from './NotificationBell.logical';
import { styles } from './NotificationBell.style';

export function NotificationBell() {
  const bell = useNotificationBell();
  const badge = bell.unread > 9 ? '۹+' : bell.unread.toLocaleString('fa-IR');

  return (
    <TvPressable
      onPress={bell.open}
      accessibilityRole="button"
      accessibilityLabel={strings.notificationsA11y}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Glass intensity={42} style={styles.glass}>
        <Ionicons
          name={bell.unread > 0 ? 'notifications' : 'notifications-outline'}
          size={20}
          color={colors.text}
        />
      </Glass>
      {bell.unread > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
    </TvPressable>
  );
}
