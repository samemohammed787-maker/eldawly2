import { ShieldCheck, FileText, MapPin, Phone, Trash2, Lock } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { PageHeader } from '@/components/ui';
import { SUPPORT_PHONE } from '@/lib/utils';

export function PrivacyPolicyScreen() {
  const { user, navigate } = useApp();

  return (
    <div className="min-h-screen pb-28">
      <PageHeader title="سياسة الخصوصية" />
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-4">
        <div className="card space-y-4 p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-dawly-50 text-dawly-600 dark:bg-dawly-950/50 dark:text-dawly-300">
              <ShieldCheck size={22} />
            </div>
            <div>
              <h1 className="text-base font-black text-slate-900 dark:text-white">
                سياسة الخصوصية لتطبيق الدولي
              </h1>
              <p className="text-xs text-slate-400">آخر تحديث: ديسمبر 2026</p>
            </div>
          </div>

          <section className="space-y-1.5 text-xs leading-6 text-slate-600 dark:text-slate-300">
            <h2 className="flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
              <Lock size={15} className="text-dawly-600" />
              1. البيانات التي نجمعها
            </h2>
            <p>
              عند إنشاء حساب أو إتمام طلب في تطبيق الدولي، نجمع فقط البيانات اللازمة لتوصيل طلبك: الاسم، رقم الموبايل، البريد الإلكتروني (في حال الدخول بحساب Apple أو Google)، وعناوين التوصيل التي تحفظها.
            </p>
          </section>

          <section className="space-y-1.5 text-xs leading-6 text-slate-600 dark:text-slate-300">
            <h2 className="flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
              <MapPin size={15} className="text-dawly-600" />
              2. استخدام الموقع الجغرافي (GPS)
            </h2>
            <p>
              نطلب إذن الوصول إلى موقعك الجغرافي أثناء استخدامك للتطبيق فقط لتحديد عنوان التوصيل بدقة على الخريطة، والتأكد من وقوعه ضمن نطاق الخدمة في طنطا، وحساب تكلفة التوصيل تلقائياً. لا نقوم بتتبع موقعك في الخلفية لعملاء التوصيل أو بيع بيانات الموقع لأي طرف ثالث.
            </p>
          </section>

          <section className="space-y-1.5 text-xs leading-6 text-slate-600 dark:text-slate-300">
            <h2 className="text-sm font-black text-slate-900 dark:text-white">
              3. مشاركة البيانات وحمايتها
            </h2>
            <p>
              تُشارك بيانات الطلب الأساسية (الاسم، رقم الهاتف، العنوان) فقط مع المندوب المكلّف بالتوصيل والمطعم أو المتجر المنفّذ للطلب لإتمام الخدمة. جميع البيانات محفوظة ومشفّرة ولا تُستخدم في الإعلانات الخارجية أو تُباع لأي جهة.
            </p>
          </section>

          <section className="space-y-1.5 text-xs leading-6 text-slate-600 dark:text-slate-300">
            <h2 className="flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
              <Trash2 size={15} className="text-red-500" />
              4. حذف الحساب والبيانات
            </h2>
            <p>
              يحق لك حذف حسابك وجميع بياناتك الشخصية المحفوظة (الملف الشخصي، العناوين، المفضلة، والإشعارات) في أي وقت مباشرة من داخل صفحة «حسابي» عبر خيار «حذف الحساب نهائياً».
            </p>
            {user && (
              <button
                type="button"
                onClick={() => navigate({ name: 'account' })}
                className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-xs font-extrabold text-red-600 dark:bg-red-900/30 dark:text-red-300"
              >
                <Trash2 size={13} />
                الانتقال إلى حسابي لحذف الحساب
              </button>
            )}
          </section>

          <section className="space-y-1.5 text-xs leading-6 text-slate-600 dark:text-slate-300">
            <h2 className="flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
              <Phone size={15} className="text-dawly-600" />
              5. التواصل معنا
            </h2>
            <p>
              لأي استفسارات متعلقة بالخصوصية أو البيانات، تواصل معنا على الرقم {SUPPORT_PHONE} أو عبر البريد الإلكتروني: samemohammed787@gmail.com.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

export function TermsScreen() {
  return (
    <div className="min-h-screen pb-28">
      <PageHeader title="الشروط والأحكام" />
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-4">
        <div className="card space-y-4 p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-dawly-50 text-dawly-600 dark:bg-dawly-950/50 dark:text-dawly-300">
              <FileText size={22} />
            </div>
            <div>
              <h1 className="text-base font-black text-slate-900 dark:text-white">
                شروط استخدام تطبيق الدولي
              </h1>
              <p className="text-xs text-slate-400">خدمة توصيل طنطا والمناطق المحيطة</p>
            </div>
          </div>

          <div className="space-y-3 text-xs leading-6 text-slate-600 dark:text-slate-300">
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">1. نطاق الخدمة والأسعار</h2>
              <p className="mt-1">
                يوفر تطبيق الدولي خدمة طلب وتوصيل المأكولات ومنتجات السوبر ماركت والصيدليات والطرود الخاصة داخل نطاقات التوصيل المفعّلة. تُعرض أسعار المنتجات بنفس سعر المكان المعلن مع إضافة رسوم التوصيل المحسوبة حسب المسافة قبل تأكيد الطلب.
              </p>
            </div>
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">2. تأكيد الطلب والإلغاء</h2>
              <p className="mt-1">
                يمكن للعميل إلغاء الطلب مجاناً طالما كان في حالة «قيد المراجعة» قبل بدء التحضير أو تحرك المندوب. بمجرد استلام الطلب أو بدء التحضير، يتم التواصل مع الدعم الفني في الحالات الطارئة.
              </p>
            </div>
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">3. مسؤولية الحساب</h2>
              <p className="mt-1">
                يلتزم المستخدم بإدخال رقم هاتف وعنوان صحيحين لتسهيل وصول المندوب. يحق لإدارة التطبيق إيقاف الحسابات التي تسيء استخدام الخدمة أو تكرر الطلبات الوهمية.
              </p>
            </div>
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">4. الدعم والشكاوى</h2>
              <p className="mt-1">
                في حال وجود أي مشكلة في الطلب أو المنتج، يرجى التواصل فوراً عبر قسم «الدعم والشكاوى» أو الاتصال على {SUPPORT_PHONE} لمعالجة الطلب أو تعويضه بأسرع وقت.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
