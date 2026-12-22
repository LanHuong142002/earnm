import type { ReactNode } from "react";
import type { PressableProps, StyleProp, ViewStyle } from "react-native";
import { Pressable } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { motion } from "../theme/tokens";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, "style" | "children"> & {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

// Scales to 0.97 while pressed. Reduce Motion: no scale.
export function usePressScale() {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const pressIn = () => {
    if (!reduced) scale.set(withTiming(motion.press.scale, { duration: motion.press.duration }));
  };
  const pressOut = () => scale.set(withTiming(1, { duration: motion.press.duration }));
  return { animated, pressIn, pressOut };
}

export function PressableScale({ style, children, onPressIn, onPressOut, ...rest }: Props) {
  const { animated, pressIn, pressOut } = usePressScale();

  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(e) => {
        pressIn();
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        pressOut();
        onPressOut?.(e);
      }}
      style={[animated, style]}
    >
      {children}
    </AnimatedPressable>
  );
}
