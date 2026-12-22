import fs from 'node:fs';
import path from 'node:path';

const target = (process.env.VITE_APP_TARGET || process.argv[2] || 'customer').trim().toLowerCase();

const PROFILES = {
  customer: {
    appId: 'com.eldawly.delivery',
    appName: 'الدولي - El Dawly',
    locationDesc:
      'يحتاج تطبيق الدولي إلى موقعك لتحديد عنوان التوصيل بدقة وحساب رسوم التوصيل حسب المسافة.',
    cameraDesc:
      'يحتاج تطبيق الدولي إلى الكاميرا لالتقاط صورة عند الحاجة في طلباتك أو الدعم الفني.',
    photoDesc:
      'يحتاج تطبيق الدولي إلى مكتبة الصور لاختيار وإرفاق الصور عند الحاجة في طلباتك أو الدعم الفني.',
  },
  courier: {
    appId: 'com.eldawly.courier',
    appName: 'مندوب الدولي',
    locationDesc:
      'يحتاج تطبيق مندوب الدولي إلى موقعك لاستقبال الطلبات القريبة منك وتحديث مسار التوصيل للعميل.',
    cameraDesc:
      'يحتاج تطبيق مندوب الدولي إلى الكاميرا لالتقاط صور استلام الطلبات أو تحديث صورة البروفايل.',
    photoDesc:
      'يحتاج تطبيق مندوب الدولي إلى مكتبة الصور لاختيار صورة البروفايل أو إرفاق صورة استلام الطلب.',
  },
};

const cfg = PROFILES[target === 'courier' ? 'courier' : 'customer'];
const root = process.cwd();

function replacePlistValue(xml, key, value) {
  const re = new RegExp(`(<key>${key}</key>\\s*<string>)([\\s\\S]*?)(</string>)`);
  return re.test(xml) ? xml.replace(re, `$1${value}$3`) : xml;
}

const plistPath = path.join(root, 'ios/App/App/Info.plist');
if (fs.existsSync(plistPath)) {
  let plist = fs.readFileSync(plistPath, 'utf8');
  plist = replacePlistValue(plist, 'CFBundleDisplayName', cfg.appName);
  plist = replacePlistValue(plist, 'NSLocationWhenInUseUsageDescription', cfg.locationDesc);
  plist = replacePlistValue(plist, 'NSCameraUsageDescription', cfg.cameraDesc);
  plist = replacePlistValue(plist, 'NSPhotoLibraryUsageDescription', cfg.photoDesc);
  fs.writeFileSync(plistPath, plist, 'utf8');
  console.log(`[native-config] Updated Info.plist for target=${target}`);
}

const stringsPath = path.join(root, 'android/app/src/main/res/values/strings.xml');
if (fs.existsSync(stringsPath)) {
  let stringsXml = fs.readFileSync(stringsPath, 'utf8');
  stringsXml = stringsXml
    .replace(/(<string name="app_name">)[^<]*(<\/string>)/, `$1${cfg.appName}$2`)
    .replace(/(<string name="title_activity_main">)[^<]*(<\/string>)/, `$1${cfg.appName}$2`)
    .replace(/(<string name="package_name">)[^<]*(<\/string>)/, `$1${cfg.appId}$2`)
    .replace(/(<string name="custom_url_scheme">)[^<]*(<\/string>)/, `$1${cfg.appId}$2`);
  fs.writeFileSync(stringsPath, stringsXml, 'utf8');
  console.log(`[native-config] Updated strings.xml for target=${target}`);
}
