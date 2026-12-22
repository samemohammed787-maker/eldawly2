import { useRef } from 'react';

interface OtpDigitInputProps {
  value: string;
  onChange: (code: string) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}

export function OtpDigitInput({
  value,
  onChange,
  onComplete,
  disabled = false,
  autoFocus = true,
}: OtpDigitInputProps) {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

  const commit = (nextArr: string[], focusIndex?: number) => {
    const joined = nextArr.join('').replace(/\D/g, '').slice(0, 6);
    onChange(joined);
    if (typeof focusIndex === 'number' && focusIndex >= 0 && focusIndex < 6) {
      inputsRef.current[focusIndex]?.focus();
    }
    if (joined.length === 6 && onComplete) {
      onComplete(joined);
    }
  };

  const handleChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...digits];
      next[index] = '';
      commit(next);
      return;
    }

    // Handle multi-character SMS autofill or paste directly into any box
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('');
      const next = Array.from({ length: 6 }, (_, i) => chars[i] || '');
      commit(next, Math.min(5, chars.length));
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    commit(next, index < 5 ? index + 1 : 5);
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        const next = [...digits];
        next[index] = '';
        commit(next);
      } else if (index > 0) {
        const next = [...digits];
        next[index - 1] = '';
        commit(next, index - 1);
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputsRef.current[index - 1]?.focus();
      e.preventDefault();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputsRef.current[index + 1]?.focus();
      e.preventDefault();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = Array.from({ length: 6 }, (_, i) => pasted[i] || '');
    commit(next, Math.min(5, pasted.length - 1));
  };

  return (
    <div dir="ltr" className="grid grid-cols-6 gap-2 sm:gap-2.5">
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => {
            inputsRef.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          disabled={disabled}
          autoFocus={autoFocus && i === 0}
          value={digit}
          aria-label={`الرقم ${i + 1} من كود التحقق`}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={handlePaste}
          onFocus={(e) => e.currentTarget.select()}
          className={`h-14 w-full rounded-2xl border-2 text-center text-xl font-black tabular-nums outline-none transition-all ${
            digit
              ? 'border-dawly-600 bg-dawly-50/40 text-slate-900 dark:border-dawly-400 dark:bg-dawly-950/30 dark:text-white'
              : 'border-slate-200 bg-white text-slate-900 focus:border-dawly-500 focus:ring-4 focus:ring-dawly-500/10 dark:border-slate-700 dark:bg-[#0B111D] dark:text-white'
          } disabled:opacity-50`}
        />
      ))}
    </div>
  );
}
