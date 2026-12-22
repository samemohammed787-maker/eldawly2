import type { CapacitorConfig } from '@capacitor/cli';

const rawTarget = (process.env.VITE_APP_TARGET || process.env.APP_TARGET || 'customer')
  .trim()
  .toLowerCase();
const isCourierBuild = rawTarget === 'courier';

const config: CapacitorConfig = {
  appId: isCourierBuild ? 'com.eldawly.courier' : 'com.eldawly.delivery',
  appName: isCourierBuild ? 'مندوب الدولي' : 'الدولي - El Dawly',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    iosScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: 'automatic',
    allowsLinkPreview: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: isCourierBuild ? '#111111' : '#DC1E26',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: isCourierBuild ? '#111111' : '#DC1E26',
      overlaysWebView: false,
    },
    FirebaseAuthentication: {
      skipNativeAuth: true,
      providers: isCourierBuild ? ['google.com'] : ['google.com', 'apple.com'],
    },
  },
};

export default config;

