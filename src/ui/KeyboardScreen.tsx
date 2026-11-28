import { useCallback, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

/**
 * Tela com barra de composição no rodapé: sobe o conteúdo junto com o teclado.
 * O KeyboardAvoidingView assume que a view começa no topo da janela; como as telas ficam abaixo
 * do cabeçalho de navegação, medimos a posição real e passamos como keyboardVerticalOffset
 * (sem isso a barra sobe "altura do cabeçalho" a menos e fica atrás do teclado).
 */
export function KeyboardScreen({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [offset, setOffset] = useState(0);
  const onLayout = useCallback(() => {
    ref.current?.measureInWindow((_x: number, y: number) => {
      if (Number.isFinite(y)) setOffset((prev) => (Math.abs(prev - y) > 0.5 ? y : prev));
    });
  }, []);
  return (
    <View ref={ref} onLayout={onLayout} style={[{ flex: 1 }, style]}>
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={offset} style={{ flex: 1 }}>
        {children}
      </KeyboardAvoidingView>
    </View>
  );
}
