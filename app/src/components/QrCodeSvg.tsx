import QRCode from 'qrcode';
import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { COLORS, RADIUS } from '../theme/tokens';

interface Props {
  value: string;
  size?: number;
  backgroundColor?: string;
  color?: string;
}

export const QrCodeSvg = React.memo(function QrCodeSvg({
  value,
  size = 180,
  backgroundColor = '#FAF4EC',
  color = '#140F0C',
}: Props) {
  const matrix = useMemo(() => {
    const qr = QRCode.create(value || 'beerdex', { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const data = qr.modules.data;
    const rows: boolean[][] = [];
    for (let r = 0; r < count; r += 1) {
      const row: boolean[] = [];
      for (let c = 0; c < count; c += 1) {
        row.push(Boolean(data[r * count + c]));
      }
      rows.push(row);
    }
    return { count, rows };
  }, [value]);

  const moduleSize = size / (matrix.count + 2);

  return (
    <View style={[styles.wrap, { backgroundColor, padding: 10 }]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Rect x={0} y={0} width={size} height={size} fill={backgroundColor} />
        {matrix.rows.map((row, rIdx) =>
          row.map((dark, cIdx) =>
            dark ? (
              <Rect
                key={`${rIdx}-${cIdx}`}
                x={(cIdx + 1) * moduleSize}
                y={(rIdx + 1) * moduleSize}
                width={moduleSize + 0.15}
                height={moduleSize + 0.15}
                fill={color}
              />
            ) : null
          )
        )}
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    borderRadius: RADIUS.md,
    borderWidth: 2,
    borderColor: COLORS.borderGold,
    alignSelf: 'center',
  },
});
