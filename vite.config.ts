import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

type AppTarget = 'all' | 'customer' | 'courier' | 'portal';

const VALID_TARGETS = new Set<AppTarget>(['all', 'customer', 'courier', 'portal']);

function resolveAppTarget(raw: string | undefined, mode: string): AppTarget {
  const fromEnv = raw?.trim().toLowerCase() as AppTarget | undefined;
  if (fromEnv && VALID_TARGETS.has(fromEnv)) return fromEnv;
  const fromMode = mode.trim().toLowerCase() as AppTarget;
  if (VALID_TARGETS.has(fromMode)) return fromMode;
  return 'all';
}

const TARGET_HTML_META: Record<
  AppTarget,
  { title: string; appleTitle: string; description: string; themeColor: string }
> = {
  all: {
    title: 'الدولي - El Dawly | توصيل طنطا',
    appleTitle: 'الدولي',
    description:
      'تطبيق الدولي للتوصيل السريع في طنطا — مطاعم، سوبر ماركت، صيدليات، إرسال طرود وتتبع مباشر على الخريطة.',
    themeColor: '#DC1E26',
  },
  customer: {
    title: 'الدولي - El Dawly | توصيل طنطا',
    appleTitle: 'الدولي',
    description:
      'تطبيق الدولي للتوصيل السريع في طنطا — مطاعم، سوبر ماركت، صيدليات، إرسال طرود وتتبع مباشر على الخريطة.',
    themeColor: '#DC1E26',
  },
  courier: {
    title: 'مندوب الدولي - El Dawly Courier',
    appleTitle: 'مندوب الدولي',
    description:
      'تطبيق مناديب الدولي لاستقبال الطلبات وتتبع المسارات وتحديث حالات التوصيل في طنطا.',
    themeColor: '#111111',
  },
  portal: {
    title: 'الدولي - بوابة المطاعم والإدارة',
    appleTitle: 'إدارة الدولي',
    description:
      'بوابة الويب الخاصة بإدارة الدولي وأصحاب المطاعم لمتابعة الطلبات والحسابات والدعم الفني.',
    themeColor: '#0F172A',
  },
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const appTarget = resolveAppTarget(process.env.VITE_APP_TARGET || env.VITE_APP_TARGET, mode);
  const meta = TARGET_HTML_META[appTarget];

  return {
    define: {
      __APP_TARGET__: JSON.stringify(appTarget),
    },
    plugins: [
      react(),
      {
        name: 'eldawly-target-html',
        transformIndexHtml(html) {
          return html
            .replace(/<title>.*?<\/title>/, `<title>${meta.title}</title>`)
            .replace(
              /(<meta\s+name="apple-mobile-web-app-title"\s+content=")[^"]*(")/,
              `$1${meta.appleTitle}$2`
            )
            .replace(
              /(<meta\s+name="theme-color"\s+content=")[^"]*(")/,
              `$1${meta.themeColor}$2`
            )
            .replace(
              /(<meta\s+name="description"\s+content=")[^"]*(")/,
              `$1${meta.description}$2`
            )
            .replace(
              /(<meta\s+property="og:title"\s+content=")[^"]*(")/,
              `$1${meta.title}$2`
            )
            .replace(
              /(<meta\s+property="og:description"\s+content=")[^"]*(")/,
              `$1${meta.description}$2`
            );
        },
      },
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
            maps: ['@vis.gl/react-google-maps'],
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '@app-entry': fileURLToPath(new URL(`./src/targets/${appTarget}.tsx`, import.meta.url)),
      },
    },
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
  };
});

