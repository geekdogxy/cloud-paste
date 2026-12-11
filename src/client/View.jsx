import { useEffect, useState } from 'react';
import { toK } from '../shared.js';
import { api, formatSize, formatTime, isImage, Layout, Card, Button, Input, CopyButton, ErrorText } from './ui.jsx';

export default function View({ path }) {
  // status: loading | locked | ok | missing | error
  const [state, setState] = useState({ status: 'loading' });

  const load = async (password) => {
    const k = password && toK(password);
    try {
      const paste = await api(`/api/p/${encodeURIComponent(path)}`, k ? { headers: { 'X-Password': k } } : undefined);
      setState({ status: 'ok', paste });
    } catch (e) {
      if (e.status === 401) setState({ status: 'locked', error: password ? '密码错误' : '' });
      else if (e.status === 404) setState({ status: 'missing' });
      else setState({ status: 'error', error: e.message });
    }
  };

  useEffect(() => {
    load();
  }, []);

  const { status, paste, error } = state;
  return (
    <Layout>
      {status === 'loading' && <Card className="text-center text-slate-400">加载中…</Card>}
      {status === 'locked' && <Unlock error={error} onSubmit={load} />}
      {status === 'ok' && <PasteView paste={paste} />}
      {(status === 'missing' || status === 'error') && (
        <Card className="space-y-4 text-center">
          <p className="text-slate-500">{status === 'missing' ? '内容不存在' : error}</p>
          <Button onClick={() => (location.href = '/')}>新建</Button>
        </Card>
      )}
    </Layout>
  );
}

function Unlock({ error, onSubmit }) {
  const [password, setPassword] = useState('');
  return (
    <Card>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          password && onSubmit(password);
        }}
      >
        <p className="font-medium">🔒 此内容需要密码</p>
        <div className="flex gap-2">
          <Input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="flex-1" />
          <Button type="submit">解锁</Button>
        </div>
        <ErrorText>{error}</ErrorText>
      </form>
    </Card>
  );
}

function PasteView({ paste }) {
  const fileUrl = (f) =>
    `/api/p/${encodeURIComponent(paste.path)}/files/${f.id}${paste.k ? `?k=${encodeURIComponent(paste.k)}` : ''}`;
  const images = paste.files.filter((f) => isImage(f.type));
  const others = paste.files.filter((f) => !isImage(f.type));

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm font-medium lg:text-base">
        <Badge className="bg-white/80 text-slate-600">🕒 创建于 {formatTime(paste.createdAt)}</Badge>
        {paste.expiresAt ? (
          <Badge className="bg-amber-100 text-amber-700">⏳ {formatTime(paste.expiresAt)} 过期</Badge>
        ) : (
          <Badge className="bg-emerald-100 text-emerald-700">♾️ 永久有效</Badge>
        )}
      </div>

      {paste.content && (
        <Card className="relative">
          <CopyButton text={paste.content} className="absolute top-3 right-3" />
          <pre className="overflow-x-auto pr-16 font-mono text-sm break-words whitespace-pre-wrap lg:text-base">{paste.content}</pre>
        </Card>
      )}

      {images.map((f) => (
        <Card key={f.id} className="space-y-2">
          <a href={fileUrl(f)} target="_blank" rel="noreferrer">
            <img src={fileUrl(f)} alt={f.name} className="mx-auto max-h-[70vh] rounded-xl" />
          </a>
          <p className="text-center text-xs text-slate-400">
            {f.name} · {formatSize(f.size)}
          </p>
        </Card>
      ))}

      {others.length > 0 && (
        <Card className="divide-y divide-slate-200/70">
          {others.map((f) => (
            <div key={f.id} className="flex items-center gap-3 py-2 text-sm lg:text-base">
              <span className="text-2xl">📄</span>
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="shrink-0 text-slate-400">{formatSize(f.size)}</span>
              <a href={fileUrl(f)} className="shrink-0 rounded-xl px-3 py-1.5 font-medium text-primary hover:bg-primary/10">
                下载
              </a>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

const Badge = ({ className, children }) => (
  <span className={`rounded-full border border-white/60 px-3 py-1 shadow-sm ${className}`}>{children}</span>
);
