import { useEffect, useRef, useState } from 'react';
import { EXPIRES, normPath, checkPath, checkPaste } from '../shared.js';
import { api, formatSize, isImage, Layout, Card, Button, Input, CopyButton, ErrorText, inputClass } from './ui.jsx';

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

/** 截图粘贴进来通常叫 image.png，重命名为 paste-<时间>.png */
const renamePasted = (f) => (f.name === 'image.png' ? new File([f], `paste-${stamp()}.png`, { type: f.type }) : f);

export default function Create() {
  const [content, setContent] = useState('');
  const [files, setFiles] = useState([]);
  const [path, setPath] = useState('');
  const [password, setPassword] = useState('');
  const [expiresIn, setExpiresIn] = useState('never');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef();

  const addFiles = (list) => list.length && setFiles((prev) => [...prev, ...list]);

  useEffect(() => {
    const onPaste = (e) => {
      const pasted = [...(e.clipboardData?.files ?? [])];
      if (!pasted.length) return;
      e.preventDefault();
      addFiles(pasted.map(renamePasted));
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  const submit = async () => {
    const p = normPath(path);
    const err = checkPath(p) || checkPaste(content, files);
    if (err) return setError(err);

    const form = new FormData();
    Object.entries({ path: p, content, password, expiresIn }).forEach(([k, v]) => v && form.append(k, v));
    files.forEach((f) => form.append('files', f));

    setBusy(true);
    setError('');
    try {
      const res = await api('/api/pastes', { method: 'POST', body: form });
      setLink(`${location.origin}/${res.path}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (link) {
    return (
      <Layout>
        <Card className="space-y-4">
          <p className="font-medium">✅ 已保存</p>
          <div className="flex flex-wrap items-center gap-2">
            <a href={link} className="min-w-0 flex-1 truncate text-primary hover:underline">
              {link}
            </a>
            <CopyButton text={link} />
          </div>
          <Button variant="secondary" onClick={() => location.reload()}>
            再建一个
          </Button>
        </Card>
      </Layout>
    );
  }

  return (
    <Layout>
      <Card className="space-y-4">
        <textarea
          autoFocus
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="粘贴文字，或 ⌘V 粘贴图片"
          className={`${inputClass} block h-56 w-full resize-y font-mono sm:h-72 lg:h-96`}
        />

        <div
          onClick={() => fileInput.current.click()}
          onDragOver={(e) => (e.preventDefault(), setDragging(true))}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            addFiles([...e.dataTransfer.files]);
          }}
          className={`cursor-pointer rounded-xl border-2 border-dashed p-4 text-center text-sm text-slate-500 transition lg:p-6 lg:text-base ${
            dragging ? 'border-primary bg-primary/5' : 'border-slate-300 hover:border-primary'
          }`}
        >
          <span className="hidden sm:inline">拖拽文件到这里，或</span>点击选择文件
          <span className="block text-xs text-slate-400">单个 ≤ 20MB，最多 10 个，总计 ≤ 50MB</span>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => (addFiles([...e.target.files]), (e.target.value = ''))}
          />
        </div>

        {files.length > 0 && (
          <ul className="space-y-2">
            {files.map((f, i) => (
              <li key={i} className="flex items-center gap-3 rounded-xl bg-white/70 p-2 text-sm">
                {isImage(f.type) ? <Thumb file={f} /> : <span className="w-10 text-center text-2xl">📄</span>}
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="shrink-0 text-slate-400">{formatSize(f.size)}</span>
                <Button variant="danger" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                  移除
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_14rem_10rem]">
          <label className={`${inputClass} flex items-center sm:col-span-2 lg:col-span-1`}>
            <span className="text-slate-400">cp.dog0.fun/</span>
            <input
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="留空自动生成"
              className="min-w-0 flex-1 bg-transparent outline-none"
            />
          </label>
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="密码（可选）" />
          <select value={expiresIn} onChange={(e) => setExpiresIn(e.target.value)} className={inputClass}>
            {Object.entries(EXPIRES).map(([v, label]) => (
              <option key={v} value={v}>
                {v === 'never' ? label : `${label}后过期`}
              </option>
            ))}
          </select>
        </div>

        <ErrorText>{error}</ErrorText>
        <Button onClick={submit} disabled={busy} className="w-full py-3">
          {busy ? '上传中…' : '保存'}
        </Button>
      </Card>
    </Layout>
  );
}

function Thumb({ file }) {
  const [url, setUrl] = useState();
  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url ? <img src={url} alt="" className="h-10 w-10 rounded-lg object-cover" /> : null;
}
