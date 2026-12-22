import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Headphones,
  Lock,
  Phone,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  User,
} from 'lucide-react';
import {
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_STATUS_LABELS,
  type SupportMessage,
  type SupportTicket,
  type SupportTicketStatus,
} from '@/lib/types';
import { sanitizeTelHref } from '@/lib/utils';

interface AdminSupportConsoleProps {
  fbAdminEmail: string | null;
  onConnectGoogle: () => Promise<void>;
  tickets: SupportTicket[];
  selectedTicketId: string | null;
  onSelectTicket: (ticketId: string | null) => void;
  messages: SupportMessage[];
  onSendReply: (ticket: SupportTicket, body: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateStatus: (ticketId: string, status: SupportTicketStatus) => Promise<void>;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ar-EG', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTimeOnly(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

function statusTextClass(status: SupportTicketStatus): string {
  if (status === 'open') return 'text-red-600 dark:text-red-400';
  if (status === 'in_progress') return 'text-amber-600 dark:text-amber-400';
  if (status === 'resolved') return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-400 dark:text-slate-500';
}

export function AdminSupportConsole({
  fbAdminEmail,
  onConnectGoogle,
  tickets,
  selectedTicketId,
  onSelectTicket,
  messages,
  onSendReply,
  onUpdateStatus,
}: AdminSupportConsoleProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | SupportTicketStatus>('all');
  const [search, setSearch] = useState('');
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.subject.toLowerCase().includes(q) ||
        t.userName.toLowerCase().includes(q) ||
        t.userPhone.toLowerCase().includes(q) ||
        t.lastMessage.toLowerCase().includes(q) ||
        (t.orderNumber ? String(t.orderNumber).includes(q) : false)
      );
    });
  }, [tickets, statusFilter, search]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  const counts = useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let resolved = 0;
    let closed = 0;
    for (const t of tickets) {
      if (t.status === 'open') open += 1;
      else if (t.status === 'in_progress') inProgress += 1;
      else if (t.status === 'resolved') resolved += 1;
      else if (t.status === 'closed') closed += 1;
    }
    return { all: tickets.length, open, in_progress: inProgress, resolved, closed };
  }, [tickets]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, selectedTicketId]);

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedTicket || sending) return;
    const body = replyText.trim();
    if (!body) return;
    setLocalError(null);
    setSending(true);
    setReplyText('');
    const res = await onSendReply(selectedTicket, body);
    setSending(false);
    if (!res.ok) {
      setReplyText(body);
      setLocalError(res.error || 'تعذر إرسال الرد');
    }
  };

  const handleStatusChange = async (next: SupportTicketStatus) => {
    if (!selectedTicket || statusBusy) return;
    setStatusBusy(true);
    await onUpdateStatus(selectedTicket.id, next);
    setStatusBusy(false);
  };

  return (
    <div className="space-y-4">
      {!fbAdminEmail && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 dark:border-amber-900/50 dark:bg-amber-950/30">
          <div className="flex items-center gap-2.5 text-xs font-bold text-amber-900 dark:text-amber-200">
            <ShieldCheck size={18} className="shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              لربط شكاوى العملاء والشات المباشر من كل الأجهزة لحظياً، قم بتأكيد الدخول بحساب Google الأدمن.
            </span>
          </div>
          <button
            type="button"
            disabled={connectingGoogle}
            onClick={async () => {
              setConnectingGoogle(true);
              try {
                await onConnectGoogle();
              } finally {
                setConnectingGoogle(false);
              }
            }}
            className="btn-primary min-h-[42px] !rounded-xl !px-4 !text-xs"
          >
            {connectingGoogle ? 'جاري الربط...' : 'تأكيد بحساب Google الأدمن'}
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0D121F]">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { k: 'all', label: `الكل (${counts.all})` },
              { k: 'open', label: `جديدة (${counts.open})` },
              { k: 'in_progress', label: `قيد المتابعة (${counts.in_progress})` },
              { k: 'resolved', label: `تم الحل (${counts.resolved})` },
              { k: 'closed', label: `مغلقة (${counts.closed})` },
            ] as const
          ).map((item) => {
            const active = statusFilter === item.k;
            return (
              <button
                key={item.k}
                type="button"
                onClick={() => setStatusFilter(item.k)}
                className={`min-h-[40px] rounded-xl px-3 py-1.5 text-xs font-extrabold tabular-nums transition ${
                  active
                    ? 'bg-dawly-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث باسم العميل أو الهاتف أو رقم الطلب..."
            className="input-field min-h-[40px] !pr-9 text-xs"
          />
        </div>
      </div>

      {/* Master-Detail Split Chat Workspace */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Ticket Queue List */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-[#0D121F] lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Headphones size={16} className="text-dawly-600 dark:text-dawly-400" />
              <span className="text-sm font-black text-slate-900 dark:text-white">
                صندوق الشكاوى
              </span>
            </div>
            <span className="text-xs font-bold text-slate-400 tabular-nums">
              {filteredTickets.length} شكوى
            </span>
          </div>

          {filteredTickets.length === 0 ? (
            <div className="px-4 py-14 text-center text-xs font-semibold text-slate-400">
              لا توجد شكاوى مطابقة في هذا التصنيف حالياً.
            </div>
          ) : (
            <div className="max-h-[580px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {filteredTickets.map((t) => {
                const active = selectedTicketId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelectTicket(t.id)}
                    className={`flex min-h-[82px] w-full flex-col gap-1 px-4 py-3 text-right transition ${
                      active
                        ? 'bg-dawly-50/80 dark:bg-dawly-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="truncate text-sm font-black text-slate-900 dark:text-white">
                        {t.userName || 'عميل الدولي'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {t.adminUnreadCount > 0 && (
                          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[10px] font-black text-white tabular-nums">
                            {t.adminUnreadCount}
                          </span>
                        )}
                        <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                          {formatDateTime(t.updatedAt)}
                        </span>
                      </div>
                    </div>

                    <div className="truncate text-xs font-extrabold text-slate-700 dark:text-slate-200">
                      {t.subject}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                      <span className={statusTextClass(t.status)}>
                        {SUPPORT_STATUS_LABELS[t.status]}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {SUPPORT_CATEGORY_LABELS[t.category]}
                      </span>
                      {t.orderNumber ? (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-dawly-600 tabular-nums dark:text-dawly-300">
                            طلب #{t.orderNumber}
                          </span>
                        </>
                      ) : null}
                      {t.userPhone ? (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-slate-400 tabular-nums" dir="ltr">
                            {t.userPhone}
                          </span>
                        </>
                      ) : null}
                    </div>

                    <p className="w-full truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                      {t.lastSender === 'admin' ? 'الإدارة: ' : 'العميل: '}
                      {t.lastMessage}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Complaint Live Chat Panel */}
        <div className="flex h-[620px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D121F] lg:col-span-7">
          {!selectedTicket ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800">
                <Headphones size={24} />
              </div>
              <div className="text-sm font-black text-slate-800 dark:text-white">
                اختار شكوى من القائمة للرد على العميل
              </div>
              <p className="max-w-xs text-xs leading-5 text-slate-400">
                الرسائل بتوصل وتُعرض فوراً بينك وبين العميل في الشات المباشر داخل التطبيق.
              </p>
            </div>
          ) : (
            <>
              {/* Ticket Header + Actions */}
              <div className="space-y-2.5 border-b border-slate-100 bg-slate-50/70 px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900/40">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-black text-slate-900 dark:text-white">
                      {selectedTicket.subject}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        <User size={13} className="text-slate-400" />
                        {selectedTicket.userName}
                      </span>
                      {selectedTicket.userPhone && (
                        <a
                          href={sanitizeTelHref(selectedTicket.userPhone)}
                          className="inline-flex items-center gap-1 text-dawly-600 hover:underline tabular-nums dark:text-dawly-300"
                          dir="ltr"
                        >
                          <Phone size={12} />
                          {selectedTicket.userPhone}
                        </a>
                      )}
                      {selectedTicket.orderNumber && (
                        <span className="inline-flex items-center gap-1 text-slate-700 tabular-nums dark:text-slate-200">
                          <ShoppingBag size={13} className="text-dawly-500" />
                          طلب #{selectedTicket.orderNumber}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {selectedTicket.status !== 'in_progress' && selectedTicket.status !== 'closed' && (
                      <button
                        type="button"
                        disabled={statusBusy}
                        onClick={() => void handleStatusChange('in_progress')}
                        className="min-h-[38px] rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-extrabold text-amber-700 transition hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                      >
                        <Clock size={12} className="ml-1 inline" />
                        قيد المتابعة
                      </button>
                    )}
                    {selectedTicket.status !== 'resolved' && selectedTicket.status !== 'closed' && (
                      <button
                        type="button"
                        disabled={statusBusy}
                        onClick={() => void handleStatusChange('resolved')}
                        className="min-h-[38px] rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-extrabold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                      >
                        <CheckCircle2 size={12} className="ml-1 inline" />
                        تم الحل
                      </button>
                    )}
                    {selectedTicket.status !== 'closed' ? (
                      <button
                        type="button"
                        disabled={statusBusy}
                        onClick={() => void handleStatusChange('closed')}
                        className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-extrabold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        <Lock size={12} className="ml-1 inline" />
                        إغلاق
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={statusBusy}
                        onClick={() => void handleStatusChange('in_progress')}
                        className="min-h-[38px] rounded-xl border border-dawly-300 bg-dawly-50 px-3 text-xs font-extrabold text-dawly-700 transition hover:bg-dawly-100 dark:border-dawly-800 dark:bg-dawly-950/40 dark:text-dawly-300"
                      >
                        إعادة فتح المحادثة
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Messages Stream */}
              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
                {messages.length === 0 ? (
                  <div className="py-12 text-center text-xs font-semibold text-slate-400">
                    جاري تحميل سجل المحادثة...
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isAdmin = msg.senderRole === 'admin';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isAdmin ? 'items-start' : 'items-end'}`}
                      >
                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-6 ${
                            isAdmin
                              ? 'rounded-tr-sm bg-dawly-600 text-white'
                              : 'rounded-tl-sm border border-slate-200 bg-slate-100 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                          }`}
                        >
                          <div
                            className={`mb-0.5 text-[10px] font-black ${
                              isAdmin ? 'text-white/80' : 'text-dawly-600 dark:text-dawly-300'
                            }`}
                          >
                            {msg.senderName}
                          </div>
                          <div className="whitespace-pre-wrap break-words font-medium">
                            {msg.body}
                          </div>
                        </div>
                        <span className="mt-1 px-1 text-[10px] font-semibold text-slate-400 tabular-nums">
                          {formatTimeOnly(msg.createdAt)}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {localError && (
                <div className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs font-bold text-red-600 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                  {localError}
                </div>
              )}

              {/* Admin Reply Composer */}
              <form
                onSubmit={(e) => void handleSend(e)}
                className="flex items-center gap-2 border-t border-slate-100 bg-white px-3 py-3 dark:border-slate-800 dark:bg-[#0D121F]"
              >
                <input
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  maxLength={1200}
                  placeholder="اكتب رد الإدارة للعميل هنا..."
                  className="input-field min-h-[44px] flex-1 text-xs"
                />
                <button
                  type="submit"
                  disabled={sending || !replyText.trim()}
                  className="btn-primary min-h-[44px] shrink-0 !px-4 !text-xs"
                >
                  <Send size={15} />
                  {sending ? 'جاري الإرسال...' : 'إرسال الرد'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
