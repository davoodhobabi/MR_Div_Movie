import { Text, View } from 'react-native';
import { strings } from '../constants/strings';
import { usePairApprove } from './PairApprove.logical';
import { styles } from './PairApprove.style';
import { TvPressable } from './TvPressable';

export function PairApprove() {
  const approve = usePairApprove();
  if (!approve.visible) return null;
  return (
    <View style={styles.backdrop}>
      <View style={styles.card}>
        <Text style={styles.title}>{strings.loginPairTitle}</Text>
        <Text style={styles.body}>{strings.loginPairBody}</Text>
        {approve.error ? <Text style={styles.error}>{approve.error}</Text> : null}
        <TvPressable
          onPress={approve.confirm}
          disabled={approve.busy}
          style={[styles.button, approve.busy && styles.disabled]}
        >
          <Text style={styles.buttonText}>{strings.loginPairYes}</Text>
        </TvPressable>
        <TvPressable onPress={approve.cancel} style={styles.ghost}>
          <Text style={styles.ghostText}>{strings.loginPairNo}</Text>
        </TvPressable>
      </View>
    </View>
  );
}
