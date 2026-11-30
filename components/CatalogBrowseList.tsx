import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  PixelRatio,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewToken,
} from 'react-native';
import { strings } from '../constants/strings';
import { colors, fonts, spacing } from '../constants/theme';
import { useCatalog } from '../context/CatalogContext';
import { filterCatalog } from '../lib/catalog/search';
import type { IndexedCatalogItem } from '../lib/catalog/types';
import { useLayout } from '../lib/layout';
import { useFloatingTabBarPadding } from '../lib/tabBarInset';
import { Glass } from './Glass';
import { HomeTitleCard } from './HomeTitleCard';
import { SearchBar } from './SearchBar';

type CatalogBrowseListProps = {
  items: IndexedCatalogItem[];
  title: string;
  emptyIcon: keyof typeof Ionicons.glyphMap;
  emptyTitle: string;
  emptyHint?: string;
  searchable?: boolean;
};

export function CatalogBrowseList({
  items,
  title,
  emptyIcon,
  emptyTitle,
  emptyHint,
  searchable = true,
}: CatalogBrowseListProps) {
  const { isFavorite, toggleFavorite, status, refresh } = useCatalog();
  const [query, setQuery] = useState('');
  const tabBarPad = useFloatingTabBarPadding();
  const { width, gutter, columns, gridGap, isTv } = useLayout();
  const cardWidth = Math.floor(
    PixelRatio.roundToNearestPixel(
      (width - gutter * 2 - gridGap * (columns - 1)) / columns,
    ),
  );

  const visible = useMemo(
    () => (query.trim() ? filterCatalog(items, query) : items),
    [items, query],
  );
  const pageSize = isTv ? columns * 3 : columns * 6;
  const [shown, setShown] = useState(pageSize);
  const paging = useRef(false);
  const [activeKeys, setActiveKeys] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setShown(pageSize);
    paging.current = false;
    setActiveKeys(new Set());
  }, [query, pageSize, items]);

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

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingHorizontal: gutter }]}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.count}>{countLabel}</Text>
      </View>
      {searchable ? (
        <View style={[styles.searchWrap, { paddingHorizontal: gutter }]}>
          <SearchBar
            onChangeQuery={setQuery}
            onSubmit={setQuery}
            placeholder={strings.browseSearchPlaceholder}
          />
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
            <Text style={styles.emptyTitle}>
              {pending
                ? strings.catalogLoading
                : failed
                  ? strings.catalogLoadError
                  : emptyTitle}
            </Text>
            {failed ? (
              <Pressable
                onPress={() => refresh()}
                accessibilityRole="button"
                accessibilityLabel={strings.catalogRetry}
              >
                <Text style={styles.emptyRetry}>{strings.catalogRetry}</Text>
              </Pressable>
            ) : emptyHint ? (
              <Text style={styles.emptyHint}>{emptyHint}</Text>
            ) : null}
          </View>
        }
      />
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
