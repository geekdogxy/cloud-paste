import { useEffect, useState } from 'react';

// ---------- 工具 ----------

/** fetch JSON；非 2xx 抛出带 status 的 Error */
export async function api(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `请求失败（${res.status}）`), { status: res.status });
  return data;
}

export const formatSize = (n) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`;

const SHORT_TIME = { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' };
/** short：省略年份和秒，用于表格 */
export const formatTime = (ts, short = false) =>
  ts ? new Date(ts).toLocaleString('zh-CN', { hour12: false, ...(short && SHORT_TIME) }) : '永久';

export const isImage = (type = '') => type.startsWith('image/');

// ---------- 组件 ----------

export function Layout({ children }) {
  return (
    <div className="min-h-screen bg-linear-to-br from-slate-50 to-blue-50 font-sans text-slate-800">
      <main className="mx-auto max-w-3xl space-y-4 px-3 py-6 sm:px-6 sm:py-10 lg:max-w-5xl lg:space-y-6 lg:py-14">
        <a href="/" className="block text-xl font-semibold tracking-tight lg:text-2xl">
          📋 Cloud Paste
        </a>
        {children}
      </main>
    </div>
  );
}

export function Card({ className = '', ...props }) {
  return (
    <div
      className={`rounded-2xl border border-white/50 bg-white/60 p-4 shadow-sm backdrop-blur-xl sm:p-6 lg:p-8 ${className}`}
      {...props}
    />
  );
}

const BUTTON = {
  primary: 'bg-primary text-white hover:bg-primary/90',
  secondary: 'bg-white/80 text-primary border border-slate-200 hover:bg-white',
  danger: 'text-danger hover:bg-danger/10',
};

export function Button({ variant = 'primary', className = '', ...props }) {
  return (
    <button
      className={`cursor-pointer shrink-0 rounded-xl px-4 py-2 text-sm font-medium transition lg:text-base disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON[variant]} ${className}`}
      {...props}
    />
  );
}

export const inputClass =
  'rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-base outline-none sm:text-sm lg:text-base focus:border-primary focus:ring-2 focus:ring-primary/20';

export function Input({ className = '', ...props }) {
  return <input className={`${inputClass} ${className}`} {...props} />;
}

export function CopyButton({ text, ...props }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <Button variant="secondary" onClick={copy} {...props}>
      {copied ? '已复制 ✓' : '复制'}
    </Button>
  );
}

export const ErrorText = ({ children }) => children && <p className="text-sm text-danger">{children}</p>;

/** 居中弹窗：点遮罩或按 Esc 关闭 */
export function Modal({ onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
