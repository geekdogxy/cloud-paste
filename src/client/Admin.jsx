import { useEffect, useState } from 'react';
import { fromK } from '../shared.js';
import { api, formatTime, Layout, Card, Button, Input, ErrorText, EyeIcon } from './ui.jsx';

const PAGE_SIZE = 20;

export default function Admin() {
  const [authed, setAuthed] = useState(null); // null = 检查中
  const [query, setQuery] = useState({ q: '', page: 1 });
  const [data, setData] = useState({ items: [], total: 0 });
  const [error, setError] = useState('');
  const [showPlain, setShowPlain] = useState(false); // 密码列：false = 存储值，true = 原始密码

  const load = async () => {
    try {
      setData(await api(`/api/admin/pastes?${new URLSearchParams(query)}`));
      setAuthed(true);
    } catch (e) {
      if (e.status === 401) setAuthed(false);
      else setError(e.message);
    }
  };

  useEffect(() => {
    load();
  }, [query]);

  const remove = async (item) => {
    if (!confirm(`确定删除 /${item.path}？`)) return;
    await api(`/api/admin/pastes/${item.id}`, { method: 'DELETE' }).catch((e) => alert(e.message));
    load();
  };

  const logout = async () => {
    await api('/api/admin/logout', { method: 'POST' });
    setAuthed(false);
  };

  if (authed === null) return <Layout />;
  if (!authed) return <Login onLogin={load} />;

  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const now = Date.now();

  return (
    <Layout>
      <Card className="space-y-4">
        <div className="flex gap-2">
          <form
            className="flex flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery({ q: new FormData(e.target).get('q'), page: 1 });
            }}
          >
            <Input name="q" defaultValue={query.q} placeholder="按 path 搜索" className="min-w-0 flex-1" />
            <Button type="submit">搜索</Button>
          </form>
          <Button variant="secondary" onClick={logout}>
            退出
          </Button>
        </div>
        <ErrorText>{error}</ErrorText>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap lg:text-base">
            <thead className="text-slate-400">
              <tr className="[&>th]:px-2 [&>th]:py-2 [&>th]:font-normal">
                <th>Path</th>
                <th className="hidden md:table-cell">内容摘要</th>
                <th>文件</th>
                <th>
                  <span className="flex items-center gap-1.5">
                    密码
                    <button
                      onClick={() => setShowPlain(!showPlain)}
                      title={showPlain ? '隐藏原始密码' : '显示原始密码'}
                      className={`cursor-pointer rounded-md p-1 transition hover:bg-primary/10 hover:text-primary ${
                        showPlain ? 'text-primary' : ''
                      }`}
                    >
                      <EyeIcon open={showPlain} />
                    </button>
                  </span>
                </th>
                <th className="hidden sm:table-cell">过期时间</th>
                <th className="hidden md:table-cell">创建时间</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr
                  key={item.id}
                  className={`border-t border-slate-200/70 [&>td]:px-2 [&>td]:py-2 ${
                    item.expiresAt && item.expiresAt <= now ? 'opacity-40' : ''
                  }`}
                >
                  <td>
                    <a href={`/${item.path}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                      {item.path}
                    </a>
                  </td>
                  <td className="hidden text-slate-500 md:table-cell">{item.preview}</td>
                  <td>{item.fileCount}</td>
                  <td className="max-w-28 truncate font-mono">{item.k && (showPlain ? fromK(item.k) : item.k)}</td>
                  <td className="hidden sm:table-cell">{formatTime(item.expiresAt, true)}</td>
                  <td className="hidden md:table-cell">{formatTime(item.createdAt, true)}</td>
                  <td>
                    <Button variant="danger" onClick={() => remove(item)}>
                      删除
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.items.length && <p className="py-8 text-center text-slate-400">暂无数据</p>}
        </div>

        <div className="flex items-center justify-between text-sm text-slate-500">
          <span>共 {data.total} 条</span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>
              上一页
            </Button>
            <span>
              {query.page} / {pages}
            </span>
            <Button variant="secondary" disabled={query.page >= pages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>
              下一页
            </Button>
          </div>
        </div>
      </Card>
    </Layout>
  );
}

function Login({ onLogin }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      onLogin();
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <Layout>
      <Card>
        <form onSubmit={submit} className="space-y-3">
          <p className="font-medium">管理员登录</p>
          <div className="flex gap-2">
            <Input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="flex-1" />
            <Button type="submit">登录</Button>
          </div>
          <ErrorText>{error}</ErrorText>
        </form>
      </Card>
    </Layout>
  );
}
