import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Headphones,
  Lock,
  LogIn,
  MessageCircle,
  MessageSquarePlus,
  Phone,
  Send,
  ShoppingBag,
} from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { PageHeader } from '@/components/ui';
import { auth, fetchUserOrders, makeSafeId } from '@/lib/firebase';
import { supabase } from '@/lib/supabase';
import {
  connectSupportSocket,
  createSupportTicketUnified,
  fetchSupportTicketsFromServer,
  fetchTicketMessagesFromServer,
  markSupportTicketReadUnified,
  mergeMessages,
  mergeTickets,
  sendSupportMessageUnified,
  subscribeCustomerSupportTickets,
  subscribeSupportMessagesInFirestore,
} from '@/lib/support-api';
import {
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_STATUS_LABELS,
  type Order,
  type SupportCategory,
  type SupportMessage,
  type SupportTicket,
  type SupportTicketStatus,
} from '@/lib/types';
import { WHATSAPP_NUMBER, SUPPORT_PHONE, sanitizeTelHref } from '@/lib/utils';

const FAQS = [
  {
    q: 'الطلب بياخد قد إيه؟',
    a: 'جوه طنطا من 25 لـ 40 دقيقة، والقرى من 40 لـ 60 دقيقة. لو مستعجل، في خيار التوصيل المستعجل.',
  },
  { q: 'إزاي أدفع؟', a: 'الدفع كاش للمندوب عند استلام الطلب.' },
  {
    q: 'المنتج وصل ناقص أو مش مظبوط؟',
    a: 'افتح شكوى من هنا واختار رقم الطلب وهنفتح معاك شات مباشر فوراً لحل المشكلة أو تعويضك.',
  },
  {
    q: 'بسعر المكان ولا فيه زيادة؟',
    a: 'كل الأسعار بنفس سعر المكان بالظبط — بتدفع مصاريف التوصيل بس.',
  },
];

const CATEGORIES: { key: SupportCategory; label: string }[] = [
  { key: 'order', label: SUPPORT_CATEGORY_LABELS.order },
  { key: 'delivery', label: SUPPORT_CATEGORY_LABELS.delivery },
  { key: 'quality', label: SUPPORT_CATEGORY_LABELS.quality },
  { key: 'payment', label: SUPPORT_CATEGORY_LABELS.payment },
  { key: 'other', label: SUPPORT_CATEGORY_LABELS.other },
];

function formatChatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

function formatTicketDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function statusAccentClass(status: SupportTicketStatus): string {
  if (status === 'open') return 'text-red-600 dark:text-red-400';
  if (status === 'in_progress') return 'text-amber-600 dark:text-amber-400';
  if (status === 'resolved') return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-400 dark:text-slate-500';
}

export function SupportScreen() {
  const { user, navigate, showToast } = useApp();
  const uid = user?.uid || '';

  const [fbTickets, setFbTickets] = useState<SupportTicket[]>([]);
  const [serverTickets, setServerTickets] = useState<SupportTicket[]>([]);
  const [optimisticTickets, setOptimisticTickets] = useState<SupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(Boolean(uid));

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [fbMessages, setFbMessages] = useState<SupportMessage[]>([]);
  const [serverMessages, setServerMessages] = useState<SupportMessage[]>([]);
  const [optimisticMessages, setOptimisticMessages] = useState<SupportMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Create complaint composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [category, setCategory] = useState<SupportCategory>('order');
  const [subject, setSubject] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [message, setMessage] = useState('');
  const [creating, setCreating] = useState(false);
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const uidRef = useRef<string>(uid);
  selectedIdRef.current = selectedTicketId;
  uidRef.current = uid;

  useEffect(() => {
    setSelectedTicketId(null);
    setFbTickets([]);
    setServerTickets([]);
    setOptimisticTickets([]);
    setFbMessages([]);
    setServerMessages([]);
    setOptimisticMessages([]);
    setChatText('');
    setSendingMsg(false);
    setComposerOpen(false);
    setSubject('');
    setMessage('');
    setSelectedOrderId('');
    setRecentOrders([]);
  }, [uid]);

  const tickets = useMemo(
    () =>
      uid
        ? mergeTickets([optimisticTickets, serverTickets, fbTickets]).filter((t) => t.userId === uid)
        : [],
    [optimisticTickets, serverTickets, fbTickets, uid]
  );

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  const activeMessages = useMemo(
    () =>
      uid && selectedTicketId
        ? mergeMessages([optimisticMessages, serverMessages, fbMessages]).filter(
            (m) => m.ticketId === selectedTicketId && (!m.userId || m.userId === uid)
          )
        : [],
    [optimisticMessages, serverMessages, fbMessages, uid, selectedTicketId]
  );

  const loadServerTickets = useCallback(async () => {
    if (!uid) {
      setServerTickets([]);
      setLoadingTickets(false);
      return;
    }
    const list = await fetchSupportTicketsFromServer(40, 'customer');
    if (uidRef.current !== uid) return;
    setServerTickets(list.filter((t) => t.userId === uid));
    setLoadingTickets(false);
  }, [uid]);

  // Load recent orders so customer can attach an order to a complaint
  useEffect(() => {
    if (!uid) {
      setRecentOrders([]);
      return;
    }
    let alive = true;
    const loadOrders = async () => {
      if (auth.currentUser) {
        const list = await fetchUserOrders(uid).catch(() => []);
        if (alive) setRecentOrders(list.slice(0, 15));
        return;
      }
      const { data } = await supabase
        .from('orders')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(15);
      if (alive) setRecentOrders((data as Order[]) || []);
    };
    void loadOrders();
    return () => {
      alive = false;
    };
  }, [uid]);

  // Subscribe to customer tickets via Firestore + Server WebSocket
  useEffect(() => {
    if (!uid) {
      setFbTickets([]);
      setServerTickets([]);
      setOptimisticTickets([]);
      setLoadingTickets(false);
      return;
    }
    setLoadingTickets(true);
    void loadServerTickets();

    const unsubFb = subscribeCustomerSupportTickets(uid, (list) => {
      if (uidRef.current !== uid) return;
      setFbTickets(list.filter((t) => t.userId === uid));
      setLoadingTickets(false);
    });

    const unsubWs = connectSupportSocket({
      scope: 'customer',
      onEvent: (evt) => {
        if (uidRef.current !== uid) return;
        if (evt.type === 'ticket:created' || evt.type === 'ticket:updated') {
          const t = evt.ticket;
          if (t.userId !== uid) return;
          setServerTickets((prev) => mergeTickets([[t], prev]));
        } else if (evt.type === 'message:created') {
          const { ticket: t, message: m } = evt;
          if (t.userId !== uid) return;
          setServerTickets((prev) => mergeTickets([[t], prev]));
          if (selectedIdRef.current === t.id) {
            setServerMessages((prev) => mergeMessages([prev, [m]]));
            if (m.senderRole === 'admin') {
              void markSupportTicketReadUnified(t.id, 'customer');
            }
          }
        }
      },
      onReconnectSync: () => {
        void loadServerTickets();
        if (selectedIdRef.current) {
          const targetId = selectedIdRef.current;
          void fetchTicketMessagesFromServer(targetId, 'customer').then((res) => {
            if (uidRef.current !== uid || selectedIdRef.current !== targetId) return;
            if (res.ticket && res.ticket.userId !== uid) return;
            if (res.messages.length > 0) {
              setServerMessages((prev) => mergeMessages([prev, res.messages]));
            }
          });
        }
      },
    });

    return () => {
      unsubFb();
      unsubWs();
    };
  }, [uid, loadServerTickets]);

  // Subscribe only to messages of the currently opened ticket
  useEffect(() => {
    if (!selectedTicketId || !uid) {
      setFbMessages([]);
      setServerMessages([]);
      setOptimisticMessages([]);
      return;
    }

    let alive = true;
    setFbMessages([]);
    setServerMessages([]);
    setOptimisticMessages([]);

    void fetchTicketMessagesFromServer(selectedTicketId, 'customer').then((res) => {
      if (!alive || uidRef.current !== uid) return;
      if (res.ticket && res.ticket.userId !== uid) return;
      if (res.messages.length > 0) setServerMessages(res.messages);
      if (res.ticket) {
        setServerTickets((prev) => mergeTickets([[res.ticket!], prev]));
      }
    });

    void markSupportTicketReadUnified(selectedTicketId, 'customer');

    const unsubMsgs = subscribeSupportMessagesInFirestore(selectedTicketId, (msgs) => {
      if (!alive || uidRef.current !== uid) return;
      setFbMessages(msgs.filter((m) => !m.userId || m.userId === uid));
    });

    return () => {
      alive = false;
      unsubMsgs();
    };
  }, [selectedTicketId, uid]);

  // Clear unread counter locally when viewing an active ticket with unread admin replies
  useEffect(() => {
    if (!selectedTicket || selectedTicket.userId !== uid || selectedTicket.customerUnreadCount === 0) return;
    void markSupportTicketReadUnified(selectedTicket.id, 'customer');
  }, [selectedTicket, uid]);

  // Auto-scroll chat feed when new messages arrive
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeMessages.length, selectedTicketId]);

  const submitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) {
      showToast('سجّل دخول أولاً لإرسال الشكوى ومتابعة الرد', 'error');
      navigate({ name: 'login' });
      return;
    }
    if (message.trim().length < 5) {
      showToast('اكتب تفاصيل الشكوى أو الاستفسار بشكل أوضح (5 حروف على الأقل)', 'error');
      return;
    }

    setCreating(true);
    const linkedOrder = recentOrders.find((o) => o.id === selectedOrderId) || null;
    const res = await createSupportTicketUnified({
      userId: user.uid,
      userName: user.name || 'عميل الدولي',
      userPhone: user.phone || '',
      category,
      subject:
        subject.trim() ||
        (linkedOrder
          ? `${SUPPORT_CATEGORY_LABELS[category]} — طلب #${linkedOrder.order_number}`
          : SUPPORT_CATEGORY_LABELS[category]),
      message: message.trim(),
      orderId: linkedOrder?.id || null,
      orderNumber: linkedOrder?.order_number || null,
    });
    setCreating(false);

    if (!res.ok || !res.ticket) {
      showToast(res.message || 'تعذر إرسال الشكوى حالياً', 'error');
      return;
    }

    setOptimisticTickets((prev) => mergeTickets([[res.ticket!], prev]));
    setSubject('');
    setMessage('');
    setSelectedOrderId('');
    setComposerOpen(false);
    setSelectedTicketId(res.ticket.id);
    if (res.initialMessage) {
      setOptimisticMessages([res.initialMessage]);
    }
    showToast('وصلت شكوتك للإدارة — يمكنك المتابعة في الشات المباشر هنا');
  };

  const sendChatReply = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedTicket || !user?.uid) return;
    const clean = chatText.trim();
    if (!clean || sendingMsg) return;

    const msgId = makeSafeId('msg');
    const optimistic: SupportMessage = {
      id: msgId,
      ticketId: selectedTicket.id,
      userId: user.uid,
      senderRole: 'customer',
      senderId: user.uid,
      senderName: user.name || 'عميل الدولي',
      body: clean,
      createdAt: new Date().toISOString(),
    };

    setSendingMsg(true);
    setChatText('');
    setOptimisticMessages((prev) => mergeMessages([prev, [optimistic]]));

    const res = await sendSupportMessageUnified({
      ticket: selectedTicket,
      senderRole: 'customer',
      senderId: user.uid,
      senderName: user.name || 'عميل الدولي',
      body: clean,
      clientMsgId: msgId,
    });

    setSendingMsg(false);
    if (!res.ok) {
      setChatText(clean);
      setOptimisticMessages((prev) => prev.filter((m) => m.id !== msgId));
      showToast(res.error || 'تعذر إرسال الرسالة', 'error');
      return;
    }
    if (res.ticket) {
      setOptimisticTickets((prev) => mergeTickets([[res.ticket!], prev]));
    }
  };

  return (
    <div className="min-h-screen pb-28">
      <PageHeader
        title={selectedTicket ? selectedTicket.subject : 'الدعم والشكاوى'}
        right={
          selectedTicket ? (
            <button
              type="button"
              onClick={() => setSelectedTicketId(null)}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-extrabold text-dawly-600 transition hover:bg-dawly-50 dark:text-dawly-300 dark:hover:bg-dawly-950/30"
            >
              <ArrowRight size={15} />
              كل الشكاوى
            </button>
          ) : undefined
        }
      />

      <div className="mx-auto max-w-4xl space-y-4 px-4 py-4">
        {/* Direct Contact Channels (only when viewing main hub) */}
        {!selectedTicket && (
          <div className="grid grid-cols-3 gap-2.5">
            <a
              href={`https://wa.me/${WHATSAPP_NUMBER}`}
              target="_blank"
              rel="noreferrer"
              className="card flex min-h-[86px] flex-col items-center justify-center gap-2 p-3 transition active:scale-95"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
                <MessageCircle size={19} />
              </div>
              <span className="text-[11px] font-bold">واتساب مباشر</span>
            </a>
            <a
              href={sanitizeTelHref(`+2${SUPPORT_PHONE}`)}
              className="card flex min-h-[86px] flex-col items-center justify-center gap-2 p-3 transition active:scale-95"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-dawly-50 text-dawly-600 dark:bg-dawly-950/40 dark:text-dawly-400">
                <Phone size={19} />
              </div>
              <span className="text-[11px] font-bold tabular-nums" dir="ltr">
                {SUPPORT_PHONE}
              </span>
            </a>
            <button
              type="button"
              onClick={() => {
                if (!user?.uid) {
                  navigate({ name: 'login' });
                  return;
                }
                setSelectedTicketId(null);
                setComposerOpen((v) => !v);
              }}
              className="card flex min-h-[86px] flex-col items-center justify-center gap-2 border-dawly-200 p-3 transition hover:border-dawly-400 active:scale-95 dark:border-dawly-900/50"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-dawly-600 text-white">
                <MessageSquarePlus size={19} />
              </div>
              <span className="text-[11px] font-extrabold text-dawly-700 dark:text-dawly-300">
                شكوى جديدة
              </span>
            </button>
          </div>
        )}

        {/* Guest Gate */}
        {!uid && (
          <div className="card space-y-3 p-5 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-dawly-50 text-dawly-600 dark:bg-dawly-950/40 dark:text-dawly-300">
              <Headphones size={22} />
            </div>
            <div className="text-sm font-black text-slate-900 dark:text-white">
              سجّل دخولك للتواصل مع خدمة العملاء بالشات المباشر
            </div>
            <p className="text-xs leading-6 text-slate-500 dark:text-slate-400">
              كل حساب له سجل شكاوى ومحادثات خاصة تقدر تتابعها وتستلم الرد عليها لحظياً من الإدارة.
            </p>
            <button
              type="button"
              onClick={() => navigate({ name: 'login' })}
              className="btn-primary mx-auto min-h-[44px] px-6 !text-xs"
            >
              <LogIn size={15} />
              تسجيل الدخول الآن
            </button>
          </div>
        )}

        {/* Authenticated Customer Support Hub */}
        {uid && (
          <div className="grid gap-4 md:grid-cols-12">
            {/* Left / Tickets List & New Complaint Composer */}
            <div className={`${selectedTicket ? 'hidden md:block md:col-span-5' : 'md:col-span-12'} space-y-4`}>
              {/* New Complaint Form */}
              {(composerOpen || (!selectedTicket && !loadingTickets && tickets.length === 0)) && (
                <form onSubmit={submitComplaint} className="card space-y-3.5 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-black text-slate-900 dark:text-white">
                        تقديم شكوى أو استفسار للإدارة
                      </h2>
                      <p className="text-[11px] font-semibold text-slate-400">
                        تصل فوراً للوحة الإدارة ويتم فتح شات مباشر معك
                      </p>
                    </div>
                    {tickets.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setComposerOpen(false)}
                        className="min-h-[36px] px-2 text-xs font-bold text-slate-400 hover:text-slate-600"
                      >
                        إغلاق
                      </button>
                    )}
                  </div>

                  {/* Category Selector */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {CATEGORIES.map((c) => {
                      const active = category === c.key;
                      return (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() => setCategory(c.key)}
                          className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                            active
                              ? 'border-dawly-600 bg-dawly-50 text-dawly-700 dark:border-dawly-500 dark:bg-dawly-950/50 dark:text-dawly-200'
                              : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {c.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Optional Linked Order */}
                  {recentOrders.length > 0 && (
                    <div>
                      <label className="mb-1 block text-[11px] font-extrabold text-slate-500 dark:text-slate-400">
                        ربط بطلب معيّن (اختياري)
                      </label>
                      <select
                        value={selectedOrderId}
                        onChange={(e) => setSelectedOrderId(e.target.value)}
                        className="input-field min-h-[44px] text-xs font-bold"
                      >
                        <option value="">بدون تحديد طلب</option>
                        {recentOrders.map((o) => (
                          <option key={o.id} value={o.id}>
                            طلب #{o.order_number} · {o.vendor_name} ({o.total} ج)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <input
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    maxLength={140}
                    placeholder="عنوان الشكوى (مثال: تأخير طلب أو نقص صنف)"
                    className="input-field min-h-[44px] text-xs font-bold"
                  />

                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    rows={3}
                    maxLength={1200}
                    placeholder="اشرح المشكلة بالتفصيل عشان نقدر نساعدك فوراً..."
                    className="input-field resize-none text-xs leading-6"
                  />

                  <button
                    type="submit"
                    disabled={creating || message.trim().length < 5}
                    className="btn-primary min-h-[46px] w-full !text-sm"
                  >
                    <Send size={15} />
                    {creating ? 'جاري الإرسال للإدارة...' : 'إرسال الشكوى وبدء الشات'}
                  </button>
                </form>
              )}

              {/* My Complaints List */}
              <div className="card overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Headphones size={16} className="text-dawly-600 dark:text-dawly-400" />
                    <span className="text-sm font-black text-slate-900 dark:text-white">
                      شكاواي والمحادثات المباشرة
                    </span>
                    <span className="text-xs font-bold text-slate-400 tabular-nums">
                      ({tickets.length})
                    </span>
                  </div>
                  {!composerOpen && tickets.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setComposerOpen(true)}
                      className="min-h-[44px] px-2 text-xs font-extrabold text-dawly-600 hover:underline dark:text-dawly-300"
                    >
                      + شكوى جديدة
                    </button>
                  )}
                </div>

                {loadingTickets ? (
                  <div className="px-4 py-8 text-center text-xs font-bold text-slate-400">
                    جاري تحميل المحادثات...
                  </div>
                ) : tickets.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs font-semibold text-slate-400">
                    لا توجد شكاوى سابقة لهذا الحساب.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {tickets.map((t) => {
                      const active = selectedTicketId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setSelectedTicketId(t.id)}
                          className={`flex min-h-[72px] w-full flex-col gap-1 px-4 py-3 text-right transition ${
                            active
                              ? 'bg-dawly-50/70 dark:bg-dawly-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="truncate text-sm font-black text-slate-900 dark:text-white">
                              {t.subject}
                            </span>
                            {t.customerUnreadCount > 0 && (
                              <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-dawly-600 px-1.5 text-[10px] font-black text-white tabular-nums">
                                {t.customerUnreadCount}
                              </span>
                            )}
                          </div>
                          <div className="flex w-full items-center gap-1.5 text-[11px] font-bold">
                            <span className={statusAccentClass(t.status)}>
                              {SUPPORT_STATUS_LABELS[t.status]}
                            </span>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <span className="text-slate-500 dark:text-slate-400">
                              {SUPPORT_CATEGORY_LABELS[t.category]}
                            </span>
                            {t.orderNumber ? (
                              <>
                                <span className="text-slate-300 dark:text-slate-600">·</span>
                                <span className="text-slate-500 tabular-nums dark:text-slate-400">
                                  طلب #{t.orderNumber}
                                </span>
                              </>
                            ) : null}
                            <span className="mr-auto text-[10px] text-slate-400 tabular-nums">
                              {formatTicketDate(t.updatedAt)}
                            </span>
                          </div>
                          <p className="w-full truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                            {t.lastSender === 'admin' ? 'خدمة العملاء: ' : 'أنت: '}
                            {t.lastMessage}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Right / Live Chat Room */}
            {selectedTicket && (
              <div className="card flex h-[540px] flex-col overflow-hidden md:col-span-7">
                {/* Chat Header */}
                <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/40">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-black text-slate-900 dark:text-white">
                        {selectedTicket.subject}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                        <span className={statusAccentClass(selectedTicket.status)}>
                          {SUPPORT_STATUS_LABELS[selectedTicket.status]}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {SUPPORT_CATEGORY_LABELS[selectedTicket.category]}
                        </span>
                        {selectedTicket.orderNumber && (
                          <>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <span className="inline-flex items-center gap-1 text-slate-600 tabular-nums dark:text-slate-300">
                              <ShoppingBag size={12} />
                              طلب #{selectedTicket.orderNumber}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 text-[11px] font-bold text-slate-400">
                      {selectedTicket.status === 'resolved' ? (
                        <CheckCircle2 size={14} className="text-emerald-500" />
                      ) : (
                        <Clock size={14} />
                      )}
                      <span>محادثة مباشرة</span>
                    </div>
                  </div>
                </div>

                {/* Chat Messages Feed */}
                <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
                  {activeMessages.length === 0 ? (
                    <div className="py-12 text-center text-xs font-semibold text-slate-400">
                      جاري تحميل رسائل المحادثة...
                    </div>
                  ) : (
                    activeMessages.map((msg) => {
                      const isMine = msg.senderRole === 'customer';
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMine ? 'items-start' : 'items-end'}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-6 ${
                              isMine
                                ? 'rounded-tr-sm bg-dawly-600 text-white'
                                : 'rounded-tl-sm border border-slate-200 bg-slate-100 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {!isMine && (
                              <div className="mb-0.5 text-[10px] font-black text-dawly-600 dark:text-dawly-300">
                                {msg.senderName || 'خدمة عملاء الدولي'}
                              </div>
                            )}
                            <div className="whitespace-pre-wrap break-words font-medium">
                              {msg.body}
                            </div>
                          </div>
                          <span className="mt-1 px-1 text-[10px] font-semibold text-slate-400 tabular-nums">
                            {formatChatTime(msg.createdAt)}
                          </span>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Chat Composer */}
                {selectedTicket.status === 'closed' ? (
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3 text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Lock size={14} />
                      تم إغلاق هذه الشكوى من الإدارة.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTicketId(null);
                        setComposerOpen(true);
                      }}
                      className="min-h-[40px] font-extrabold text-dawly-600 hover:underline dark:text-dawly-300"
                    >
                      فتح شكوى جديدة
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => void sendChatReply(e)}
                    className="flex items-center gap-2 border-t border-slate-100 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-[#0D121F]"
                  >
                    <input
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      maxLength={1200}
                      placeholder="اكتب ردك للإدارة هنا..."
                      className="input-field min-h-[44px] flex-1 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={sendingMsg || !chatText.trim()}
                      className="btn-primary min-h-[44px] min-w-[44px] shrink-0 !px-4 !text-xs"
                      aria-label="إرسال الرد"
                    >
                      <Send size={15} />
                      <span className="hidden sm:inline">إرسال</span>
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        )}

        {/* FAQ (hidden when full-screen chat is open on mobile) */}
        <div className={`${selectedTicket ? 'hidden md:block' : ''} card divide-y divide-gray-100 overflow-hidden dark:divide-gray-800`}>
          <div className="px-4 py-3 text-sm font-extrabold">أسئلة متكررة</div>
          {FAQS.map((f, i) => (
            <button
              type="button"
              key={f.q}
              onClick={() => setOpenFaq(openFaq === i ? null : i)}
              className="min-h-[48px] w-full px-4 py-3.5 text-right"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold">{f.q}</span>
                <span className="text-gray-400">{openFaq === i ? '−' : '+'}</span>
              </div>
              {openFaq === i && <div className="mt-1.5 text-xs leading-6 text-gray-500">{f.a}</div>}
            </button>
          ))}
        </div>

        <div className={`${selectedTicket ? 'hidden md:grid' : 'grid'} grid-cols-2 gap-2.5`}>
          <button
            type="button"
            onClick={() => navigate({ name: 'privacy' })}
            className="card min-h-[44px] py-3 text-center text-xs font-extrabold text-slate-600 transition hover:text-dawly-600 dark:text-slate-300"
          >
            سياسة الخصوصية
          </button>
          <button
            type="button"
            onClick={() => navigate({ name: 'terms' })}
            className="card min-h-[44px] py-3 text-center text-xs font-extrabold text-slate-600 transition hover:text-dawly-600 dark:text-slate-300"
          >
            الشروط والأحكام
          </button>
        </div>
      </div>
    </div>
  );
}
