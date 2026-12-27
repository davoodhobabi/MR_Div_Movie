import { useMemo } from 'react';
import { Text, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { strings } from '../constants/strings';
import { qrCells } from './PairQr.logical';
import { styles } from './PairQr.style';
import type { PairQrProps } from './PairQr.type';

const QUIET = 4;

export function PairQr({ value, code, size, showTitle = true }: PairQrProps) {
  const cells = useMemo(() => qrCells(value), [value]);
  if (!cells) return null;
  const total = cells.size + QUIET * 2;
  return (
    <View style={styles.wrap}>
      {showTitle ? <Text style={styles.title}>{strings.loginQrTitle}</Text> : null}
      <View style={styles.frame}>
        <Svg width={size} height={size} viewBox={`0 0 ${total} ${total}`}>
          <Rect width={total} height={total} fill="#FFFFFF" />
          {cells.rows.map((row, y) =>
            row.map((on, x) =>
              on ? (
                <Rect
                  key={`${x}-${y}`}
                  x={x + QUIET}
                  y={y + QUIET}
                  width={1}
                  height={1}
                  fill="#111111"
                />
              ) : null,
            ),
          )}
        </Svg>
      </View>
      <Text style={styles.hint}>{strings.loginQrHint}</Text>
      <Text selectable style={styles.code}>
        {code}
      </Text>
      <Text style={styles.hint}>{strings.loginQrManual}</Text>
      <Text style={styles.hint}>{strings.loginQrWaiting}</Text>
    </View>
  );
}
