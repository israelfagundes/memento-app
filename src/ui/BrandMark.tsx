import { View } from 'react-native';

import { MARK_BAR_RATIO, MARK_BARS } from '@/theme/brand';

/** A marca do Memento (cinco barras que desenham um "M"), estática. */
export function BrandMark({ size, color }: { size: number; color: string }) {
  const width = size * MARK_BAR_RATIO;
  const gap = (size - MARK_BARS.length * width) / (MARK_BARS.length - 1);
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {MARK_BARS.map(([top, bottom], i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: i * (width + gap),
            top: top * size,
            width,
            height: (bottom - top) * size,
            borderRadius: width / 2,
            backgroundColor: color,
          }}
        />
      ))}
    </View>
  );
}
