import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { strings } from '../constants/strings';
import { colors } from '../constants/theme';
import { GlassScreen } from '../context/GlassContext';
import { useLayout } from '../lib/layout';
import { Glass } from './Glass';
import { useNotificationsScreen } from './NotificationsScreen.logical';
import { styles } from './NotificationsScreen.style';

export function NotificationsScreen() {
  const screen = useNotificationsScreen();
  const { gutter } = useLayout();

  return (
    <GlassScreen>
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.content, { paddingHorizontal: gutter }]}
          showsVerticalScrollIndicator={false}
        >
          {screen.loading ? <ActivityIndicator color={colors.accent} /> : null}
          {screen.error ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>{strings.notificationsLoadError}</Text>
            </View>
          ) : null}
          {!screen.loading && !screen.error && screen.items.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>{strings.notificationsEmpty}</Text>
              <Text style={styles.emptyHint}>{strings.notificationsEmptyHint}</Text>
            </View>
          ) : null}
          {screen.items.map((item) => (
            <Glass key={item.id} style={[styles.card, !item.read && styles.cardUnread]}>
              <Text style={styles.title}>{item.title}</Text>
              <Text style={styles.body}>{item.body}</Text>
              <Text style={styles.time}>{screen.formatTime(item.createdAt)}</Text>
            </Glass>
          ))}
        </ScrollView>
      </SafeAreaView>
    </GlassScreen>
  );
}
