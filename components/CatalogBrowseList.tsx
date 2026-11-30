import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  PixelRatio,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ViewToken,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { strings } from '../constants/strings';
import { colors, fonts, spacing } from '../constants/theme';
import { useCatalog } from '../context/CatalogContext';
import type { IndexedCatalogItem } from '../lib/catalog/types';
import {
  ratingFilterOptions,
  useBrowseFilter,
  useBrowseSheetMotion,
  yearFilterOptions,
} from './CatalogBrowseList.logical';
import { browseFilterStyles } from './CatalogBrowseList.style';
import { useLayout } from '../lib/layout';
import { useFloatingTabBarPadding } from '../lib/tabBarInset';
import { Glass } from './Glass';
import { HomeTitleCard } from './HomeTitleCard';
import { SearchBar } from './SearchBar';

type BrowseState = ReturnType<typeof useBrowseFilter>;

function FilterMenu({
  label,
  open,
  inline,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  inline: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <View
      style={[
        browseFilterStyles.menuWrap,
        inline && browseFilterStyles.menuWrapInline,
        open && browseFilterStyles.menuWrapOpen,
      ]}
    >
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        style={[
          browseFilterStyles.menuButton,
          browseFilterStyles.menuButtonLayer,
          inline && browseFilterStyles.menuButtonInline,
        ]}
      >
        <Text style={browseFilterStyles.menuLabel} numberOfLines={1}>
          {label}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
      </Pressable>
      {open ? (
        <View
          style={[
            browseFilterStyles.menu,
            browseFilterStyles.menuFloat,
            inline ? browseFilterStyles.menuFloatDown : browseFilterStyles.menuFloatUp,
          ]}
        >
          <ScrollView
            style={browseFilterStyles.menuScroll}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

function BrowseFilterControls({
  browse,
  inline = false,
}: {
  browse: BrowseState;
  inline?: boolean;
}) {
  const sectionStyle = inline
    ? [browseFilterStyles.section, browseFilterStyles.sectionInline]
    : browseFilterStyles.section;
  return (
    <>
      <View style={[sectionStyle, browse.menu === 'genre' && browseFilterStyles.menuWrapOpen]}>
        <FilterMenu
          label={
            browse.meta.genres.length > 0
              ? browse.meta.genres.join('، ')
              : strings.browseFilterGenre
          }
          open={browse.menu === 'genre'}
          inline={inline}
          onToggle={() => browse.toggleMenu('genre')}
        >
          {browse.options.genres.map((genre) => {
            const selected = browse.meta.genres.includes(genre);
            return (
              <Pressable
                key={genre}
                onPress={() => {
                  browse.toggleGenre(genre);
                  browse.closeMenu();
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={[browseFilterStyles.menuRow, selected && browseFilterStyles.menuRowOn]}
              >
                <Text style={browseFilterStyles.menuLabel}>{genre}</Text>
              </Pressable>
            );
          })}
        </FilterMenu>
      </View>
      <View style={[sectionStyle, browse.menu === 'year' && browseFilterStyles.menuWrapOpen]}>
        <FilterMenu
          label={
            yearFilterOptions.find((option) => option.id === browse.meta.yearId)?.label ??
            strings.browseFilterYear
          }
          open={browse.menu === 'year'}
          inline={inline}
          onToggle={() => browse.toggleMenu('year')}
        >
          {yearFilterOptions.map((option) => {
            const selected = browse.meta.yearId === option.id;
            return (
              <Pressable
                key={option.id}
                onPress={() => {
                  browse.setMeta((prev) => ({
                    ...prev,
                    yearId: prev.yearId === option.id ? null : option.id,
                  }));
                  browse.toggleMenu('year');
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={[browseFilterStyles.menuRow, selected && browseFilterStyles.menuRowOn]}
              >
                <Text style={browseFilterStyles.menuLabel}>{option.label}</Text>
              </Pressable>
            );
          })}
        </FilterMenu>
      </View>
      <View style={[sectionStyle, browse.menu === 'rating' && browseFilterStyles.menuWrapOpen]}>
        <FilterMenu
          label={
            ratingFilterOptions.find((option) => option.id === browse.meta.ratingId)?.label ??
            strings.browseFilterRating
          }
          open={browse.menu === 'rating'}
          inline={inline}
          onToggle={() => browse.toggleMenu('rating')}
        >
          {ratingFilterOptions.map((option) => {
            const selected = browse.meta.ratingId === option.id;
            return (
              <Pressable
                key={option.id}
                onPress={() => {
                  browse.setMeta((prev) => ({
                    ...prev,
                    ratingId: prev.ratingId === option.id ? null : option.id,
                  }));
                  browse.toggleMenu('rating');
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={[browseFilterStyles.menuRow, selected && browseFilterStyles.menuRowOn]}
              >
                <Text style={browseFilterStyles.menuLabel}>{option.label}</Text>
              </Pressable>
            );
          })}
        </FilterMenu>
      </View>
    </>
  );
}

type CatalogBrowseListProps = {
  items: IndexedCatalogItem[];
  title: string;
  emptyIcon: keyof typeof Ionicons.glyphMap;
  emptyTitle: string;
  emptyHint?: string;
  searchable?: boolean;
  showFilters?: boolean;
};

export function CatalogBrowseList({
  items,
  title,
  emptyIcon,
  emptyTitle,
  emptyHint,
  searchable = true,
  showFilters = false,
}: CatalogBrowseListProps) {
  const { isFavorite, toggleFavorite, status, refresh } = useCatalog();
  const [query, setQuery] = useState('');
  const browse = useBrowseFilter(items, query);
  const sheetMotion = useBrowseSheetMotion(browse.open);
  const { visible } = browse;
  const tabBarPad = useFloatingTabBarPadding();
  const { width, gutter, columns, gridGap, isTv, isDesktop } = useLayout();
  const filtersInline = isDesktop || isTv;
  const insets = useSafeAreaInsets();
  const cardWidth = Math.floor(
    PixelRatio.roundToNearestPixel(
      (width - gutter * 2 - gridGap * (columns - 1)) / columns,
    ),
  );

  const pageSize = 20;
  const [shown, setShown] = useState(pageSize);
  const paging = useRef(false);
  const [activeKeys, setActiveKeys] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setShown(pageSize);
    paging.current = false;
    setActiveKeys(new Set());
  }, [query, browse.filterKey, pageSize, items]);

  useEffect(() => {
    if (filtersInline) browse.setOpen(false);
  }, [filtersInline, browse.setOpen]);

  const data = useMemo(() => visible.slice(0, shown), [visible, shown]);
  const cardHeight = Math.floor(PixelRatio.roundToNearestPixel(cardWidth * 1.5));
  const rowStride = cardHeight + gridGap;

  const openTitle = useCallback((item: IndexedCatalogItem) => {
    router.push({
      pathname: '/title/[id]',
      params: { id: item.imdbId },
    });
  }, []);

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 15,
    minimumViewTime: 40,
  }).current;

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      setActiveKeys((prev) => {
        const next = new Set<string>();
        for (const token of viewableItems) {
          if (token.key != null) next.add(String(token.key));
        }
        if (next.size === 0) return prev;
        let changed = prev.size !== next.size;
        if (!changed) {
          for (const key of next) {
            if (!prev.has(key)) {
              changed = true;
              break;
            }
          }
        }
        return changed ? next : prev;
      });
    },
  ).current;

  const countLabel = strings.browseCount(visible.length.toLocaleString('fa-IR'));
  const pending = status === 'loading' && items.length === 0;
  const failed = status === 'error' && items.length === 0;
  const searching = query.trim().length > 0;
  const filtering = browse.active;
  const emptyLabel = pending
    ? strings.catalogLoading
    : failed
      ? strings.catalogLoadError
      : searching
        ? strings.noMatch(query.trim())
        : filtering
          ? strings.browseFilterEmpty
          : emptyTitle;

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingHorizontal: gutter }]}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.count}>{countLabel}</Text>
      </View>
      {searchable ? (
        <View
          style={[
            styles.searchWrap,
            { paddingHorizontal: gutter, zIndex: browse.menu ? 30 : 0 },
          ]}
        >
          {showFilters && filtersInline && browse.menu ? (
            <Pressable
              style={browseFilterStyles.menuDismiss}
              onPress={browse.closeMenu}
              accessible={false}
            />
          ) : null}
          <View style={browseFilterStyles.searchRow}>
            <View style={browseFilterStyles.searchFlex}>
              <SearchBar
                onChangeQuery={setQuery}
                onSubmit={setQuery}
                placeholder={strings.browseSearchPlaceholder}
              />
            </View>
            {showFilters && filtersInline ? (
              <View style={browseFilterStyles.inline}>
                <BrowseFilterControls browse={browse} inline />
                {browse.active ? (
                  <Pressable
                    onPress={browse.clear}
                    accessibilityRole="button"
                    accessibilityLabel={strings.browseFilterClear}
                    style={browseFilterStyles.iconButton}
                  >
                    <Ionicons name="trash-outline" size={20} color={colors.accent} />
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {showFilters && !filtersInline ? (
              <Pressable
                onPress={() => browse.setOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={strings.browseFilterTitle}
              >
                <Glass intensity={48} style={browseFilterStyles.open}>
                  <Ionicons
                    name="options-outline"
                    size={22}
                    color={browse.active ? colors.accent : colors.text}
                  />
                </Glass>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
      <FlatList
        key={`grid-${columns}`}
        data={data}
        keyExtractor={(item) => `${item.imdbId}-${item.index}`}
        numColumns={columns}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.list,
          { paddingHorizontal: gutter, paddingBottom: tabBarPad },
        ]}
        columnWrapperStyle={[
          styles.row,
          { gap: gridGap, marginBottom: gridGap },
        ]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={pageSize}
        maxToRenderPerBatch={isTv ? columns * 2 : columns * 3}
        windowSize={isTv ? 2 : 3}
        updateCellsBatchingPeriod={isTv ? 120 : 80}
        removeClippedSubviews={Platform.OS !== 'web'}
        getItemLayout={(_, index) => ({
          length: rowStride,
          offset: rowStride * Math.floor(index / columns),
          index,
        })}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        onEndReachedThreshold={0.8}
        onEndReached={() => {
          if (paging.current || shown >= visible.length) return;
          paging.current = true;
          setShown((count) => Math.min(visible.length, count + pageSize));
        }}
        onContentSizeChange={() => {
          paging.current = false;
        }}
        renderItem={({ item, index }) => {
          const key = `${item.imdbId}-${item.index}`;
          const active = activeKeys.has(key) || index < pageSize;
          return (
            <HomeTitleCard
              item={item}
              width={cardWidth}
              lite
              genreTags
              active={active}
              favorited={isFavorite(item.imdbId)}
              onToggleFavorite={() => toggleFavorite(item.imdbId)}
              onPress={() => openTitle(item)}
            />
          );
        }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Glass style={styles.emptyIcon}>
              <Ionicons
                name={failed ? 'cloud-offline-outline' : emptyIcon}
                size={28}
                color={colors.accent}
              />
            </Glass>
            <Text style={styles.emptyTitle}>{emptyLabel}</Text>
            {failed ? (
              <Pressable
                onPress={() => refresh()}
                accessibilityRole="button"
                accessibilityLabel={strings.catalogRetry}
              >
                <Text style={styles.emptyRetry}>{strings.catalogRetry}</Text>
              </Pressable>
            ) : !searching && !filtering && emptyHint ? (
              <Text style={styles.emptyHint}>{emptyHint}</Text>
            ) : null}
          </View>
        }
      />
      {showFilters && !filtersInline ? (
        <Modal
          visible={sheetMotion.mounted}
          transparent
          animationType="none"
          statusBarTranslucent
          onRequestClose={() => browse.setOpen(false)}
        >
          <View style={browseFilterStyles.shell}>
            <Animated.View
              pointerEvents="none"
              style={[browseFilterStyles.scrim, sheetMotion.backdropStyle]}
            />
            <KeyboardAvoidingView
              style={browseFilterStyles.backdrop}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <Pressable
                style={browseFilterStyles.backdropTap}
                onPress={() => browse.setOpen(false)}
              />
              <Animated.View
                style={[
                  browseFilterStyles.sheet,
                  { paddingBottom: insets.bottom + spacing.md },
                  sheetMotion.sheetStyle,
                ]}
              >
              <View style={browseFilterStyles.handle} />
              <View style={browseFilterStyles.sheetHeader}>
                <Pressable
                  onPress={() => browse.setOpen(false)}
                  accessibilityRole="button"
                  accessibilityLabel={strings.browseFilterClose}
                  style={browseFilterStyles.iconButton}
                >
                  <Ionicons name="close" size={22} color={colors.text} />
                </Pressable>
                <Ionicons name="options-outline" size={22} color={colors.text} />
                <Pressable
                  onPress={browse.clear}
                  accessibilityRole="button"
                  accessibilityLabel={strings.browseFilterClear}
                  style={browseFilterStyles.iconButton}
                >
                  <Ionicons name="trash-outline" size={20} color={colors.accent} />
                </Pressable>
              </View>
              <View style={browseFilterStyles.menuSheetBody}>
                {browse.menu ? (
                  <Pressable
                    style={browseFilterStyles.menuDismissSheet}
                    onPress={browse.closeMenu}
                    accessible={false}
                  />
                ) : null}
                <BrowseFilterControls browse={browse} />
              </View>
              </Animated.View>
            </KeyboardAvoidingView>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    color: colors.text,
    fontSize: 22,
    fontFamily: fonts.bold,
  },
  count: {
    color: colors.textMuted,
    fontSize: 13,
    fontFamily: fonts.regular,
  },
  searchWrap: {
    position: 'relative',
    paddingBottom: spacing.md,
  },
  list: {
    paddingBottom: spacing.xl,
    flexGrow: 1,
  },
  row: {
    flexDirection: Platform.OS === 'web' ? 'row' : 'row-reverse',
    justifyContent: 'flex-start',
  },
  empty: {
    marginTop: spacing.xxl,
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 17,
    fontFamily: fonts.bold,
    textAlign: 'center',
  },
  emptyHint: {
    color: colors.textMuted,
    fontSize: 14,
    fontFamily: fonts.regular,
    textAlign: 'center',
    lineHeight: 22,
  },
  emptyRetry: {
    color: colors.accent,
    fontSize: 15,
    fontFamily: fonts.medium,
    textAlign: 'center',
  },
});
