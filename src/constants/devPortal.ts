import { Platform } from 'react-native';

export const DEV_PORTAL_UNLOCK_HOLD_MS = Platform.OS === 'web' ? 1500 : 10000;
