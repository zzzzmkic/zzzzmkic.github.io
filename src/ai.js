// src/ai.js — 可选 AI 校准（萩语 → 中文），纯 ESM，无 DOM 依赖，BYOK。
// 契约见 docs/AI.md 第 2 节：本地解码始终可用；AI 只做可选增强，密钥只用于本次请求头。

export const DEFAULT_ENDPOINT = 'https://api.openai.com/v1/chat/completions';

const NETWORK_MESSAGE = '请求失败：请检查网络，或该 API 是否允许浏览器跨域（CORS）';
const CONFIG_MESSAGE = '请先填写接口地址、模型名和 API Key';

function toText(value) {
  return value == null ? '' : String(value);
}

function fieldForPrompt(value) {
  const s = toText(value);
  return s.trim() === '' ? '（空）' : s;
}

// 报错参考清洗：仅字符串，trim、去空、每条 ≤300 字、去重、最多 5 条。
function cleanReferences(references) {
  if (!Array.isArray(references)) return [];
  const seen = new Set();
  const out = [];
  for (const item of references) {
    if (typeof item !== 'string') continue;
    let s = item.trim();
    if (!s) continue;
    if (s.length > 300) s = s.slice(0, 300);
    if (seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= 5) break;
  }
  return out;
}

export function normalizeEndpoint(input) {
  const s = toText(input).trim();
  if (!s) return '';
  if (/\/chat\/completions$/i.test(s)) return s;
  const base = s.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(base)) return base;
  if (/\/v1$/i.test(base)) return base + '/chat/completions';
  return base + '/chat/completions';
}

export function buildMessages({ source, pinyin, local, references } = {}) {
  const refs = cleanReferences(references);
  const systemLines = [
    '你是一个细心的中文校对助手。用户会给你一段「萩语」原文、它对应的带调数字拼音，以及一个本地解码得到的中文草稿。',
    '本地草稿是按同音字直接拼出的，可能有错字或不够通顺；请结合拼音和上下文校准用词，改写为准确、自然、通顺的中文。',
    '',
    '萩语规则：',
    '- 每个汉字写成带声调数字的普通话拼音（1/2/3/4 表示声调，轻声记作 0，ü 写作 v）。',
    '- 有声母时把声母移到末尾：wo3 → o3w，zhong1 → ong1zh；',
    '- 没有声母时把拼音第一个字母移到末尾：ai4 → i4a，an1 → n1a；',
    '- 音节之间用英文句点「.」分隔，中文标点、空格、英文和数字原样保留。',
    '',
    '任务要求：',
    '1. 依据原句、带调拼音和本地候选结果，修正同音字，并润色为准确、自然、通顺的中文。',
    '2. 保留原有标点、英文和数字；不增删原意。',
    '3. 只输出最终中文，不要解释、不要引号、不要代码块或 Markdown。',
  ];
  if (refs.length) {
    systemLines.push('4. 若用户提供了「参考中文」，它们只是用户报错时提供的参考，可能有误：请结合拼音和上下文自行判断是否采用，不要盲从，也不要在回答中提及这些说明。');
  }
  const system = systemLines.join('\n');

  const userLines = [
    '萩语原文：',
    fieldForPrompt(source),
    '',
    '带调拼音：',
    fieldForPrompt(pinyin),
    '',
    '本地解码（可能有同音字错误）：',
    fieldForPrompt(local),
    '',
  ];
  if (refs.length) {
    userLines.push('用户报错时提供的参考中文（仅供参考，可能有误，请结合拼音自行判断是否采用）：');
    for (const ref of refs) userLines.push('- ' + ref);
    userLines.push('');
  }
  userLines.push('要求：直接输出校准后的中文。');
  const user = userLines.join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

function cleanContent(raw) {
  let s = toText(raw).trim();
  if (!s) return '';
  // 整段包裹的三反引号代码块（可带语言名，如 ```text）
  const fenced = /^```[^\n`]*\r?\n?([\s\S]*?)\r?\n?```$/.exec(s);
  if (fenced) s = fenced[1].trim();
  // 首尾成对的引号（AI 偶尔会把整句包起来）
  const pairs = [
    ['"', '"'],
    ["'", "'"],
    ['“', '”'],
    ['‘', '’'],
    ['「', '」'],
    ['『', '』'],
  ];
  for (const [open, close] of pairs) {
    if (s.length >= 2 && s.startsWith(open) && s.endsWith(close)) {
      const inner = s.slice(open.length, s.length - close.length).trim();
      if (inner) {
        s = inner;
        break;
      }
    }
  }
  return s.trim();
}

export function parseAiResponse(json) {
  if (!json || typeof json !== 'object') throw new Error('响应格式错误：不是 JSON 对象');
  const choices = json.choices;
  if (!Array.isArray(choices) || choices.length === 0) throw new Error('响应格式错误：缺少 choices');
  const message = choices[0] && choices[0].message;
  const content = message && message.content;
  let raw = '';
  if (typeof content === 'string') {
    raw = content;
  } else if (Array.isArray(content)) {
    raw = content
      .map((part) => {
        if (typeof part === 'string') return part;
        return part && typeof part.text === 'string' ? part.text : '';
      })
      .join('');
  } else {
    throw new Error('响应格式错误：缺少 choices[0].message.content');
  }
  return cleanContent(raw);
}

function isAborted(err) {
  if (!err) return false;
  return err.name === 'AbortError' || err.code === 'ABORT_ERR' || err.name === 'TimeoutError';
}

function redact(text, secrets) {
  let s = toText(text);
  const list = Array.isArray(secrets) ? secrets : [secrets];
  for (const secret of list) {
    if (!secret) continue;
    const key = toText(secret);
    if (!key) continue;
    if (key) s = s.split(key).join('***');
    const trimmed = key.trim();
    if (trimmed && trimmed !== key) s = s.split(trimmed).join('***');
  }
  return s;
}

async function readErrorDetail(res) {
  try {
    if (typeof res.text === 'function') {
      const text = await res.text();
      const trimmed = toText(text).trim();
      if (!trimmed) return '';
      try {
        const data = JSON.parse(trimmed);
        if (data && typeof data === 'object') {
          const err = data.error;
          if (err && typeof err === 'object' && typeof err.message === 'string') return err.message;
          if (typeof err === 'string') return err;
          if (typeof data.message === 'string') return data.message;
          if (typeof data.msg === 'string') return data.msg;
        }
      } catch { /* 不是 JSON，直接用文本 */ }
      return trimmed;
    }
    if (typeof res.json === 'function') {
      const data = await res.json();
      if (data && typeof data === 'object') {
        if (data.error && typeof data.error === 'object' && typeof data.error.message === 'string') return data.error.message;
        if (typeof data.message === 'string') return data.message;
      }
    }
  } catch { /* 忽略读取失败 */ }
  return '';
}

// 浏览器直连 Anthropic 官方接口时，官方要求带这个头，否则 CORS 预检会被拒（OpenAI 兼容层同样需要）。
function buildHeaders(url, apiKey) {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + apiKey,
  };
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === 'api.anthropic.com') headers['anthropic-dangerous-direct-browser-access'] = 'true';
  } catch { /* 非标准 URL 交给 fetch 报错 */ }
  return headers;
}

export async function polishChinese(options = {}) {
  const {
    source, pinyin, local, references, endpoint, model, apiKey, fetchImpl, signal,
  } = options || {};

  const endpointText = toText(endpoint).trim();
  const modelText = toText(model).trim();
  const keyText = toText(apiKey).trim();
  if (!endpointText || !modelText || !keyText) {
    return { ok: false, error: { kind: 'config', message: CONFIG_MESSAGE } };
  }

  const url = normalizeEndpoint(endpointText);
  if (!url) {
    return { ok: false, error: { kind: 'config', message: CONFIG_MESSAGE } };
  }

  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  if (typeof doFetch !== 'function') {
    return { ok: false, error: { kind: 'network', message: NETWORK_MESSAGE } };
  }

  const messages = buildMessages({ source, pinyin, local, references });
  // 错误信息脱敏用：密钥 + 参考中文（含原始/清洗后的形式）不得进入错误对象
  const refSecrets = [];
  if (Array.isArray(references)) {
    for (const r of references) {
      if (typeof r !== 'string') continue;
      const t = r.trim();
      if (t) {
        refSecrets.push(t);
        if (t.length > 300) refSecrets.push(t.slice(0, 300));
      }
    }
  }
  const secrets = [keyText, ...refSecrets, ...cleanReferences(references)];
  const body = JSON.stringify({
    model: modelText,
    messages,
    temperature: 0.2,
    stream: false,
  });

  let res;
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: buildHeaders(url, keyText),
      body,
      signal,
    });
  } catch (err) {
    if (isAborted(err) || (signal && signal.aborted)) {
      return { ok: false, error: { kind: 'aborted', message: '请求已取消' } };
    }
    return { ok: false, error: { kind: 'network', message: NETWORK_MESSAGE } };
  }

  const status = res && Number.isFinite(Number(res.status)) ? Number(res.status) : 0;

  if (status === 401 || status === 403) {
    return {
      ok: false,
      error: { kind: 'auth', status, message: 'API 密钥无效或没有权限' },
    };
  }

  const okStatus = res && typeof res.ok === 'boolean' ? res.ok : status >= 200 && status < 300;
  if (!okStatus) {
    const detailRaw = await readErrorDetail(res);
    const detail = redact(detailRaw, secrets).replace(/\s+/g, ' ').trim();
    const suffix = detail ? '：' + detail : '';
    const full = '接口返回错误（HTTP ' + (status || '未知') + '）' + suffix;
    const message = full.length > 200 ? full.slice(0, 200) : full;
    return {
      ok: false,
      error: { kind: 'http', status: status || undefined, message },
    };
  }

  let data;
  try {
    if (res && typeof res.json === 'function') {
      data = await res.json();
    } else if (res && typeof res.text === 'function') {
      data = JSON.parse(await res.text());
    } else {
      throw new Error('响应对象无法读取');
    }
  } catch {
    return { ok: false, error: { kind: 'parse', message: 'AI 接口返回的内容不是有效的 JSON' } };
  }

  let text;
  try {
    text = parseAiResponse(data);
  } catch (err) {
    return { ok: false, error: { kind: 'parse', message: redact(err && err.message ? err.message : '无法解析 AI 返回的内容', secrets) } };
  }

  if (!text) {
    return { ok: false, error: { kind: 'parse', message: 'AI 返回了空内容' } };
  }

  const result = { ok: true, text };
  if (data && data.usage !== undefined) result.usage = data.usage;
  return result;
}

export default {
  DEFAULT_ENDPOINT,
  normalizeEndpoint,
  buildMessages,
  parseAiResponse,
  polishChinese,
};
