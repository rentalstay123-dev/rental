import { useWindowDimensions } from 'react-native';

export const DEV_PORTAL_LAPTOP_BREAKPOINT = 900;

export function useResponsiveLayout() {
  const { width, height } = useWindowDimensions();
  const isLaptop = width >= DEV_PORTAL_LAPTOP_BREAKPOINT;
  return { width, height, isLaptop, isPhone: !isLaptop };
}

export default useResponsiveLayout;
