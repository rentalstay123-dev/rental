import React, { useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  LayoutChangeEvent,
  Platform,
  StyleProp,
  useWindowDimensions,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export interface KeyboardModalMetrics {
  onOverlayLayout: (event: LayoutChangeEvent) => void;
  overlayStyle: ViewStyle | undefined;
  cardMaxHeightStyle: ViewStyle | undefined;
}

/**
 * Computes Android-safe modal overlay padding and explicit numeric maxHeight
 * so modals stay strictly above the soft keyboard and remain scrollable even
 * when Android edge-to-edge or Dialog windows do not auto-resize.
 */
export function useKeyboardModalMetrics(
  variant: 'center' | 'bottomSheet' = 'center'
): KeyboardModalMetrics {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [androidKeyboard, setAndroidKeyboard] = useState<{
    height: number;
    screenY: number;
  } | null>(null);
  const [overlayHeight, setOverlayHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const showSub = Keyboard.addListener('keyboardDidShow', (event) => {
      setAndroidKeyboard({
        height: event.endCoordinates?.height ?? 0,
        screenY: event.endCoordinates?.screenY ?? 0,
      });
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setAndroidKeyboard(null);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const onOverlayLayout = (event: LayoutChangeEvent) => {
    setOverlayHeight(event.nativeEvent.layout.height);
  };

  if (Platform.OS !== 'android') {
    return {
      onOverlayLayout,
      overlayStyle: undefined,
      cardMaxHeightStyle: undefined,
    };
  }

  const topPad = Math.max(insets.top, 16);
  const bottomPad = variant === 'bottomSheet' ? 0 : Math.max(insets.bottom, 16);
  const effectiveHeight = overlayHeight > 0 ? overlayHeight : windowHeight;
  const overlap = androidKeyboard
    ? androidKeyboard.screenY > 0
      ? Math.max(0, effectiveHeight - androidKeyboard.screenY)
      : androidKeyboard.height
    : 0;
  const androidBottomPad = androidKeyboard
    ? Math.max(bottomPad, overlap + (variant === 'bottomSheet' ? 0 : 12))
    : bottomPad;
  const maxHeight = Math.max(
    220,
    androidKeyboard
      ? effectiveHeight - androidBottomPad - topPad - 8
      : Math.round(effectiveHeight * (variant === 'bottomSheet' ? 0.9 : 0.88))
  );

  return {
    onOverlayLayout,
    overlayStyle: {
      paddingTop: topPad,
      paddingBottom: androidBottomPad,
    },
    cardMaxHeightStyle: {
      maxHeight,
      flexShrink: 1,
    },
  };
}

/**
 * Cross-platform modal KeyboardAvoidingView wrapper.
 * Uses `padding` on iOS and delegates Android sizing to `useKeyboardModalMetrics`
 * so modal ScrollViews never overflow behind the Android soft keyboard.
 */
export function KeyboardModalOverlay({
  style,
  variant = 'center',
  children,
}: {
  style?: StyleProp<ViewStyle>;
  variant?: 'center' | 'bottomSheet';
  children: (cardMaxHeightStyle: ViewStyle | undefined) => React.ReactNode;
}) {
  const { onOverlayLayout, overlayStyle, cardMaxHeightStyle } =
    useKeyboardModalMetrics(variant);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[style, overlayStyle]}
      onLayout={onOverlayLayout}
    >
      {children(cardMaxHeightStyle)}
    </KeyboardAvoidingView>
  );
}
