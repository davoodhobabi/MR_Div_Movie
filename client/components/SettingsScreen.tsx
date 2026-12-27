import { Ionicons } from '@expo/vector-icons';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { strings } from '../constants/strings';
import { colors } from '../constants/theme';
import { GlassScreen } from '../context/GlassContext';
import { useLayout } from '../lib/layout';
import { ltrProps, ltrStyle } from '../lib/rtl';
import { useFloatingTabBarPadding } from '../lib/tabBarInset';
import { Glass } from './Glass';
import { NotificationBell } from './NotificationBell';
import { PwaInstallModal } from './PwaInstallModal';
import { useSettingsScreen } from './SettingsScreen.logical';
import { styles } from './SettingsScreen.style';
import type { SettingsRowProps } from './SettingsScreen.type';
import { SupportGoalBar } from './SupportGoalBar';
import { TvPressable } from './TvPressable';

function SettingsRow({
  icon,
  title,
  hint,
  a11y,
  last = false,
  external = false,
  danger = false,
  onPress,
}: SettingsRowProps) {
  return (
    <TvPressable
      onPress={onPress}
      accessibilityRole={external ? 'link' : 'button'}
      accessibilityLabel={a11y}
      style={({ pressed }) => [pressed && styles.pressed]}
    >
      <View {...ltrProps} style={[styles.row, !last && styles.rowBorder, ltrStyle]}>
        <View style={[styles.iconWrap, danger && styles.iconDanger]}>
          <Ionicons name={icon} size={18} color={danger ? colors.accent : colors.text} />
        </View>
        <View style={styles.copy}>
          <Text style={[styles.rowTitle, danger && styles.rowTitleDanger]}>{title}</Text>
          {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
        </View>
        <Ionicons
          name={external ? 'open-outline' : 'chevron-back'}
          size={16}
          color={colors.textDim}
        />
      </View>
    </TvPressable>
  );
}

export function SettingsScreen() {
  const screen = useSettingsScreen();
  const tabBarPad = useFloatingTabBarPadding();
  const { isTablet, gutter } = useLayout();

  return (
    <GlassScreen captureTabBarBlur>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View
          style={[
            styles.headerWrap,
            { paddingHorizontal: gutter },
            isTablet && styles.contentWide,
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text style={styles.pageTitle}>{strings.settingsPageTitle}</Text>
              <Text style={styles.count}>
                {strings.catalogReady(screen.count.toLocaleString('fa-IR'))}
              </Text>
            </View>
            <NotificationBell />
          </View>
        </View>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: tabBarPad, paddingHorizontal: gutter },
            isTablet && styles.contentWide,
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{strings.settingsAccountSection}</Text>
            <Glass style={styles.group}>
              <SettingsRow
                icon="person-outline"
                title={strings.profileTitle}
                hint={screen.profileName || strings.settingsProfileHint}
                a11y={strings.profileA11y}
                onPress={screen.openProfile}
              />
              {screen.isTv ? null : (
                <SettingsRow
                  icon="qr-code-outline"
                  title={strings.loginScan}
                  hint={strings.settingsPairHint}
                  a11y={strings.loginScan}
                  onPress={screen.openPair}
                />
              )}
              <SettingsRow
                icon="log-out-outline"
                title={strings.loginLogout}
                a11y={strings.loginLogout}
                last
                danger
                onPress={screen.logout}
              />
            </Glass>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{strings.settingsConnectSection}</Text>
            <Glass style={styles.group}>
              {screen.goal ? (
                <View style={styles.goalWrap}>
                  <SupportGoalBar goal={screen.goal} />
                </View>
              ) : null}
              <SettingsRow
                icon="heart-outline"
                title={strings.supportMrDiv}
                hint={strings.settingsSupportHint}
                a11y={strings.supportMrDiv}
                external
                onPress={screen.openSupport}
              />
              <SettingsRow
                icon="chatbubble-ellipses-outline"
                title={strings.contactTitle}
                hint={strings.settingsContactHint}
                a11y={strings.contactA11y}
                last
                onPress={screen.openContact}
              />
            </Glass>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{strings.settingsAppSection}</Text>
            <Glass style={styles.group}>
              {screen.showInstall ? (
                <SettingsRow
                  icon="download-outline"
                  title={strings.installPwaTitle}
                  hint={screen.installHint}
                  a11y={strings.installPwaA11y}
                  onPress={screen.openInstall}
                />
              ) : null}
              <SettingsRow
                icon="paper-plane-outline"
                title={strings.telegramChannelTitle}
                hint={`${strings.telegramChannel} · ${strings.telegramChannelHint}`}
                a11y={strings.telegramChannelA11y}
                last={!screen.showDownloads}
                external
                onPress={screen.openTelegram}
              />
              {screen.showDownloads ? (
                <>
                  <SettingsRow
                    icon="phone-portrait-outline"
                    title={strings.downloadAndroidTitle}
                    hint={strings.downloadAndroidHint}
                    a11y={strings.downloadAndroidA11y}
                    external
                    onPress={screen.openAndroid}
                  />
                  <SettingsRow
                    icon="tv-outline"
                    title={strings.downloadAndroidTvTitle}
                    hint={strings.downloadAndroidTvHint}
                    a11y={strings.downloadAndroidTvA11y}
                    last
                    external
                    onPress={screen.openAndroidTv}
                  />
                </>
              ) : null}
            </Glass>
          </View>
        </ScrollView>
      </SafeAreaView>
      <PwaInstallModal
        visible={screen.installGuideOpen}
        title={screen.installGuideTitle}
        body={screen.installGuideBody}
        closeLabel={strings.installPwaClose}
        onClose={screen.closeInstallGuide}
      />
    </GlassScreen>
  );
}
