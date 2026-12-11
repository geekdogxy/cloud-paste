// 前后端共用的规则与工具

const MB = 1024 * 1024;
export const LIMITS = { text: MB, file: 20 * MB, count: 10, total: 50 * MB, path: 12, password: 12 };
export const EXPIRES = { never: '永久', '1d': '1 天', '3d': '3 天', '7d': '7 天', '30d': '30 天' };
const RESERVED = ['api', 'admin', 'assets'];

export const normPath = (p = '') => p.trim().toLowerCase().replace(/^\/+|\/+$/g, '');
export const randomPath = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => '0123456789abcdefghijklmnopqrstuvwxyz'[b % 36]).join('');

const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));
/** 密码 → k：UTF-8 字节再 base64（直接 btoa 中文会报错） */
export const toK = (password) => toBase64(new TextEncoder().encode(password));
/** k → 明文密码 */
export const fromK = (k) => new TextDecoder().decode(Uint8Array.from(atob(k), (c) => c.charCodeAt(0)));
export const sha256 = async (s) =>
  toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));

/** 校验 path（已 normPath），空表示自动生成；返回错误信息或 null */
export function checkPath(path) {
  if (!path) return null;
  if (path.length > LIMITS.path) return `Path 最多 ${LIMITS.path} 位`;
  if (!/^[0-9a-z_-]+$/.test(path)) return 'Path 只能包含 0-9 a-z _ -';
  if (RESERVED.includes(path)) return `「${path}」是保留字，请更换`;
  return null;
}

/** 校验密码（可为空），按字符数计 */
export const checkPassword = (password = '') =>
  [...password].length > LIMITS.password ? `密码最多 ${LIMITS.password} 位` : null;

/** 校验文字和文件；返回错误信息或 null */
export function checkPaste(content = '', files = []) {
  if (!content.trim() && !files.length) return '请填写文字或添加文件';
  if (new TextEncoder().encode(content).length > LIMITS.text) return '文字不能超过 1MB';
  if (files.length > LIMITS.count) return `最多 ${LIMITS.count} 个文件`;
  const big = files.find((f) => f.size > LIMITS.file);
  if (big) return `「${big.name}」超过 20MB`;
  if (files.reduce((sum, f) => sum + f.size, 0) > LIMITS.total) return '文件总计不能超过 50MB';
  return null;
}
