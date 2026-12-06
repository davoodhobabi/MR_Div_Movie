import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CatalogBrowseList } from '../../components/CatalogBrowseList';
import { strings } from '../../constants/strings';
import { GlassScreen } from '../../context/GlassContext';

export default function MoviesScreen() {
  return (
    <GlassScreen captureTabBarBlur>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <CatalogBrowseList
          source={{ kind: 'movie' }}
          title={strings.moviesTitle}
          emptyIcon="film-outline"
          emptyTitle={strings.moviesEmpty}
          showFilters
        />
      </SafeAreaView>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
});
