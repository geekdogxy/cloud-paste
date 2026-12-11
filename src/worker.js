import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { v4 as uuid } from 'uuid';
import { EXPIRES, normPath, toK, sha256, checkPath, checkPaste } from './shared.js';

const DAY = 86400000;
const PAGE_SIZE = 20;
const PREVIEW_LEN = 20;

const fail = (status, message) => {
  throw new HTTPException(status, { message });
};
const randomPath = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => '0123456789abcdefghijklmnopqrstuvwxyz'[b % 36]).join('');
const isExpired = (row) => row.expires_at != null && row.expires_at <= Date.now();
const fileKeys = (row) => JSON.parse(row.files).map((f) => `${row.path}/${f.id}`);
const isAdmin = async (c) => !!c.env.ADMIN_PASSWORD && getCookie(c, 'admin') === (await sha256(c.env.ADMIN_PASSWORD));

/** 删除记录及其 R2 文件；rows 需含 id/path/files，单次 ≤ 100 条（D1 参数上限） */
async function removePastes(env, rows) {
  if (!rows.length) return;
  const keys = rows.flatMap(fileKeys);
  if (keys.length) await env.BUCKET.delete(keys);
  await env.DB.prepare(`DELETE FROM pastes WHERE id IN (${rows.map(() => '?').join()})`)
    .bind(...rows.map((r) => r.id))
    .run();
}

/** 查找未过期的 Paste，并校验密码（admin 跳过） */
async function loadPaste(c, k) {
  const path = normPath(c.req.param('path'));
  const row = await c.env.DB.prepare('SELECT * FROM pastes WHERE path = ?').bind(path).first();
  if (!row || isExpired(row)) fail(404, '内容不存在');
  if (row.password && row.password !== k && !(await isAdmin(c))) fail(401, k ? '密码错误' : '需要密码');
  return row;
}

const requireAdmin = async (c, next) => {
  if (!(await isAdmin(c))) fail(401, '请先登录');
  await next();
};

const app = new Hono();

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: '服务器错误' }, 500);
});
app.notFound((c) => c.json({ error: '接口不存在' }, 404));

// ---------- 公开 ----------

app.post('/api/pastes', async (c) => {
  const { DB, BUCKET } = c.env;
  const form = await c.req.formData();
  const content = form.get('content') ?? '';
  const files = form.getAll('files').filter((f) => typeof f !== 'string');
  const customPath = normPath(form.get('path') ?? '');
  const password = form.get('password') ?? '';
  const expiresIn = form.get('expiresIn') || 'never';

  const error = checkPath(customPath) || checkPaste(content, files) || (!(expiresIn in EXPIRES) && '过期时间无效');
  if (error) fail(400, error);

  const now = Date.now();
  const meta = files.map((f) => ({ id: uuid(), name: f.name, type: f.type || 'application/octet-stream', size: f.size }));
  const values = [
    content.trim() ? content : null,
    JSON.stringify(meta),
    password ? toK(password) : null,
    expiresIn === 'never' ? null : now + parseInt(expiresIn) * DAY,
    now,
  ];
  const insert = DB.prepare(
    'INSERT INTO pastes (path, content, files, password, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
  );

  // 先插库占位（冲突时不浪费上传）；自动生成的 path 冲突时重试
  let path, id;
  for (let i = 0; i < 5 && !id; i++) {
    path = customPath || randomPath();
    const old = await DB.prepare('SELECT id, path, files FROM pastes WHERE path = ? AND expires_at <= ?')
      .bind(path, now)
      .first();
    if (old) await removePastes(c.env, [old]); // 已过期但 Cron 还没清理，允许复用
    try {
      id = await insert.bind(path, ...values).first('id');
    } catch (e) {
      if (!String(e.message).includes('UNIQUE')) throw e;
      if (customPath) fail(409, `「${path}」已被占用，请更换`);
    }
  }
  if (!id) fail(500, '生成 Path 失败，请重试');

  try {
    for (const [i, f] of files.entries()) {
      await BUCKET.put(`${path}/${meta[i].id}`, f, { httpMetadata: { contentType: meta[i].type } });
    }
  } catch (e) {
    console.error('upload failed', path, e);
    await removePastes(c.env, [{ id, path, files: JSON.stringify(meta) }]);
    fail(500, '文件上传失败');
  }
  return c.json({ path });
});

app.get('/api/p/:path', async (c) => {
  const row = await loadPaste(c, c.req.header('X-Password'));
  return c.json({
    path: row.path,
    content: row.content,
    files: JSON.parse(row.files),
    k: row.password,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  });
});

app.get('/api/p/:path/files/:fileId', async (c) => {
  const row = await loadPaste(c, c.req.query('k'));
  const file = JSON.parse(row.files).find((f) => f.id === c.req.param('fileId'));
  const obj = file && (await c.env.BUCKET.get(`${row.path}/${file.id}`));
  if (!obj) fail(404, '文件不存在');

  const disposition = file.type.startsWith('image/') ? 'inline' : 'attachment';
  return new Response(obj.body, {
    headers: {
      'Content-Type': file.type,
      'Content-Length': String(obj.size),
      'Content-Disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'Cache-Control': 'private, max-age=3600',
      'Content-Security-Policy': 'sandbox', // 防止 SVG 等内联执行脚本
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

// ---------- Admin ----------

app.post('/api/admin/login', async (c) => {
  const { password } = await c.req.json().catch(() => ({}));
  if (!c.env.ADMIN_PASSWORD || password !== c.env.ADMIN_PASSWORD) fail(401, '密码错误');
  setCookie(c, 'admin', await sha256(c.env.ADMIN_PASSWORD), { httpOnly: true, path: '/', sameSite: 'Lax' });
  return c.json({ ok: true });
});

app.post('/api/admin/logout', (c) => {
  deleteCookie(c, 'admin', { path: '/' });
  return c.json({ ok: true });
});

app.get('/api/admin/pastes', requireAdmin, async (c) => {
  const q = `%${normPath(c.req.query('q')).replace(/[\\%_]/g, '\\$&')}%`;
  const page = Math.max(1, parseInt(c.req.query('page')) || 1);
  const where = "WHERE path LIKE ? ESCAPE '\\'";
  const [list, count] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT id, path, substr(content, 1, ${PREVIEW_LEN + 1}) AS preview, json_array_length(files) AS fileCount,
              password AS k, expires_at AS expiresAt, created_at AS createdAt
       FROM pastes ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    ).bind(q, PAGE_SIZE, (page - 1) * PAGE_SIZE),
    c.env.DB.prepare(`SELECT count(*) AS total FROM pastes ${where}`).bind(q),
  ]);
  return c.json({
    items: list.results.map((r) => ({
      ...r,
      preview: r.preview?.length > PREVIEW_LEN ? `${r.preview.slice(0, PREVIEW_LEN)}…` : r.preview,
    })),
    total: count.results[0].total,
  });
});

app.delete('/api/admin/pastes/:id', requireAdmin, async (c) => {
  const row = await c.env.DB.prepare('SELECT id, path, files FROM pastes WHERE id = ?').bind(c.req.param('id')).first();
  if (!row) fail(404, '记录不存在');
  await removePastes(c.env, [row]);
  return c.json({ ok: true });
});

// ---------- Cron：清理过期内容 ----------

async function cleanup(env) {
  let total = 0;
  for (;;) {
    const { results } = await env.DB.prepare(
      'SELECT id, path, files FROM pastes WHERE expires_at <= ? LIMIT 100',
    ).bind(Date.now()).all();
    if (!results.length) break;
    await removePastes(env, results);
    total += results.length;
  }
  console.log(`cleanup: removed ${total} expired pastes`);
}

export default {
  fetch: app.fetch,
  scheduled: (_event, env, ctx) => ctx.waitUntil(cleanup(env)),
};
