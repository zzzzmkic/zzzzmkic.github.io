// src/decode.js — 萩语（拼音倒序文字）→ 中文 解码引擎
// 规则见 SPEC.md 第 1、2.B 节：
//   编码：韵母 + 声调数字 + 声母（零声母：首字母移到末尾）
//   解码：数字后面的字母 + 数字前面的字母 = 原拼音；数字 = 声调（0 为轻声）；v / ü 都接受
// 数据：data/pinyin-dict.json（按字频排序的候选字）、data/phrasebook.json（短语/整句优先）
// 不依赖 pinyin-pro；Node 与浏览器都可用（浏览器用 fetch 读取同源 JSON，Node 读本地文件）。

const HAN_RE = /\p{Script=Han}/u;
const WS_ONLY_RE = /^\s+$/u;
const RUN_CHAR_RE = /[A-Za-z0-9üÜ.]/;
const PIECE_RE = /^([A-Za-züÜ]*)([0-9])([A-Za-züÜ]*)$/;
const PUNCT_START_RE = /^[，。！？、；：,.!?;:]/u;
const PUNCT_END_RE = /[，。！？、；：,.!?;:（）()【】\[\]「」『』《》〈〉“”‘’"'…—\-\s]/u;
const PUNCT_ONLY_RE = /^[，。！？、；：,.!?;:（）()【】\[\]「」『』《》〈〉“”‘’"'…—\-\s]+$/u;

async function loadJson(relPath) {
  const url = new URL(relPath, import.meta.url);
  if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    const fs = await import('node:fs/promises');
    return JSON.parse(await fs.readFile(url, 'utf8'));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error('加载数据失败: ' + relPath + ' (' + res.status + ')');
  return res.json();
}

const [DICT, PHRASEBOOK_RAW] = await Promise.all([
  loadJson('../data/pinyin-dict.json'),
  loadJson('../data/phrasebook.json'),
]);

// 所有合法拼音韵母/音节基（从词典键反推，共 400+ 个，覆盖普通话全部音节）
const VALID_BASES = new Set();
for (const key of Object.keys(DICT)) {
  const m = /^([a-z]+)[0-4]$/.exec(key);
  if (m) VALID_BASES.add(m[1]);
}
for (const extra of ['ng', 'n', 'm', 'hm', 'hng']) VALID_BASES.add(extra);

const normalizePiece = (s) => String(s).toLowerCase().replace(/ü/g, 'v');

// ---------- 短语本预处理 ----------
const PHRASES = [];
let MAX_PHRASE_LEN = 0;
for (const [key, value] of Object.entries(PHRASEBOOK_RAW)) {
  const pieces = normalizePiece(key).split('.').filter(Boolean);
  const chars = [];
  const suffixes = [];
  for (const ch of String(value)) {
    if (HAN_RE.test(ch)) {
      chars.push(ch);
      suffixes.push('');
    } else if (chars.length) {
      suffixes[suffixes.length - 1] += ch;
    }
  }
  if (!pieces.length || chars.length !== pieces.length) continue; // 数据不齐则忽略该条
  PHRASES.push({ pieces, chars, suffixes });
  if (pieces.length > MAX_PHRASE_LEN) MAX_PHRASE_LEN = pieces.length;
}
const PHRASE_MAP = new Map(PHRASES.map((p) => [p.pieces.join('.'), p]));

// ---------- 声调符号 ----------
const TONE_MARKS = {
  a: ['ā', 'á', 'ǎ', 'à'],
  o: ['ō', 'ó', 'ǒ', 'ò'],
  e: ['ē', 'é', 'ě', 'è'],
  i: ['ī', 'í', 'ǐ', 'ì'],
  u: ['ū', 'ú', 'ǔ', 'ù'],
  ü: ['ǖ', 'ǘ', 'ǚ', 'ǜ'],
};

function markPinyin(pinyin) {
  const m = /^([a-zü]+)([0-4])$/.exec(pinyin);
  if (!m) return pinyin;
  const base = m[1].replace(/v/g, 'ü');
  const tone = Number(m[2]);
  if (tone === 0 || !/[aoeiuü]/.test(base)) return base;
  let idx = -1;
  if (base.includes('a')) idx = base.indexOf('a');
  else if (base.includes('o')) idx = base.indexOf('o');
  else if (base.includes('e')) idx = base.indexOf('e');
  else if (base.includes('iu')) idx = base.indexOf('iu') + 1;
  else if (base.includes('ui')) idx = base.indexOf('ui') + 1;
  else {
    for (let i = base.length - 1; i >= 0; i--) {
      if ('iuü'.includes(base[i])) { idx = i; break; }
    }
  }
  if (idx < 0) return base;
  const marks = TONE_MARKS[base[idx]];
  if (!marks) return base;
  return base.slice(0, idx) + marks[tone - 1] + base.slice(idx + 1);
}

// ---------- 音节判定 ----------
function analyzePiece(piece) {
  const m = PIECE_RE.exec(piece);
  if (!m) return null;
  const before = m[1], digit = m[2], after = m[3];
  if (!before && !after) return null;
  const base = normalizePiece(after + before);
  if (!VALID_BASES.has(base)) return null;
  if (digit > '4') return { kind: 'invalid', reason: '声调数字无效（应为 0-4）' };
  const tone = Number(digit);
  return { kind: 'syllable', base, tone, pinyin: base + tone };
}

// ---------- 文本切分 ----------
function tokenize(text) {
  const tokens = [];
  const issues = [];
  let syllableCount = 0;
  let literal = '';
  let i = 0;

  const flushLiteral = () => {
    if (literal) {
      tokens.push({ type: 'literal', text: literal, raw: literal });
      literal = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];
    if (RUN_CHAR_RE.test(ch)) {
      let j = i;
      while (j < text.length && RUN_CHAR_RE.test(text[j])) j++;
      const run = text.slice(i, j);
      const pieces = run.split('.');
      const infos = pieces.filter(Boolean).map(analyzePiece);
      const customRun = infos.some((x) => x !== null);
      flushLiteral();
      if (!customRun) {
        // 普通英文/数字/小数点等：原样保留
        tokens.push({ type: 'literal', text: run, raw: run });
      } else {
        for (let p = 0; p < pieces.length; p++) {
          const piece = pieces[p];
          if (piece === '') continue; // 宽容：忽略连续句点/尾随句点
          const info = analyzePiece(piece);
          if (info && info.kind === 'syllable') {
            tokens.push({
              type: 'syllable',
              raw: piece,
              index: syllableCount++,
              pinyin: info.pinyin,
              base: info.base,
              tone: info.tone,
              candidates: DICT[info.pinyin] ? [...DICT[info.pinyin]] : [],
              chosen: 0,
            });
          } else {
            const reason = info && info.reason ? info.reason : '不是合法的萩语音节';
            tokens.push({ type: 'unknown', raw: piece, error: true });
            issues.push({ raw: piece, reason });
          }
        }
      }
      i = j;
    } else {
      literal += ch;
      i++;
    }
  }
  flushLiteral();
  return { tokens, issues };
}

// ---------- 主函数 ----------
export function decodeCustom(text, options = {}) {
  const input = text == null ? '' : String(text);
  const warnings = [];
  let ok = true;

  if (!input) {
    return { ok: true, pinyin: '', pinyinMarked: '', chinese: '', tokens: [], warnings: [] };
  }

  const { tokens, issues } = tokenize(input);

  for (const it of issues) {
    ok = false;
    warnings.push('无法解码片段：“' + it.raw + '”（' + it.reason + '）');
  }

  const syllables = [];
  for (const tok of tokens) {
    if (tok.type === 'syllable') syllables[tok.index] = tok;
  }

  // ---- 短语本：按音节序列做最长优先匹配（允许音节间出现空白字面量） ----
  const suffixByIndex = new Map();
  const runs = [];
  let cur = [];
  for (const tok of tokens) {
    if (tok.type === 'syllable') cur.push(tok);
    else if (tok.type === 'literal' && WS_ONLY_RE.test(tok.text)) continue;
    else {
      if (cur.length) runs.push(cur);
      cur = [];
    }
  }
  if (cur.length) runs.push(cur);

  for (const run of runs) {
    const cats = run.map((t) => normalizePiece(t.raw));
    let start = 0;
    while (start < cats.length) {
      let hit = null;
      const maxLen = Math.min(MAX_PHRASE_LEN, cats.length - start);
      for (let len = maxLen; len >= 1; len--) {
        const entry = PHRASE_MAP.get(cats.slice(start, start + len).join('.'));
        if (entry) { hit = { entry, len }; break; }
      }
      if (!hit) { start++; continue; }
      for (let k = 0; k < hit.len; k++) {
        const tok = run[start + k];
        const ch = hit.entry.chars[k];
        if (!tok.candidates.includes(ch)) tok.candidates.unshift(ch);
        tok.chosen = tok.candidates.indexOf(ch);
        const suffix = hit.entry.suffixes[k] || '';
        if (suffix) suffixByIndex.set(tok.index, suffix);
      }
      start += hit.len;
    }
  }

  // 短语本可能为生僻读音补上汉字；此时再检查是否仍无候选字
  for (const tok of syllables) {
    if (tok && !tok.candidates.length) {
      ok = false;
      warnings.push('音节 ' + tok.pinyin + '（' + tok.raw + '）没有可用候选字');
    }
  }

  // ---- options.choices：{ 音节序号: 候选下标 } ----
  const choices = options && options.choices && typeof options.choices === 'object' ? options.choices : {};
  for (const [key, val] of Object.entries(choices)) {
    const idx = Number(key);
    if (!Number.isInteger(idx)) {
      warnings.push('无效的候选选择键：“' + key + '”');
      continue;
    }
    const tok = syllables[idx];
    if (!tok) {
      warnings.push('候选选择指定的音节序号 ' + idx + ' 不存在');
      continue;
    }
    const ci = Number(val);
    if (!Number.isInteger(ci) || ci < 0 || ci >= tok.candidates.length) {
      warnings.push('音节 ' + idx + ' 的候选序号 ' + val + ' 超出范围');
      continue;
    }
    tok.chosen = ci;
  }

  // ---- 拼装输出 ----
  let chinese = '';
  let pinyin = '';
  let pinyinMarked = '';

  const appendWord = (out, word) => {
    if (!out) return word;
    const last = out[out.length - 1];
    if (PUNCT_END_RE.test(last)) return out + word;
    return out + ' ' + word;
  };

  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (tok.type === 'syllable') {
      const ch = tok.candidates[tok.chosen] != null ? tok.candidates[tok.chosen] : tok.raw;
      let suffix = suffixByIndex.get(tok.index) || '';
      if (suffix) {
        const next = tokens[t + 1];
        // 原文紧跟标点时，避免重复句末标点（例如 “…文字。，你试试” → “…文字，你试试”）
        if (next && next.type === 'literal' && PUNCT_START_RE.test(next.text.trimStart()) && PUNCT_ONLY_RE.test(suffix)) {
          suffix = '';
        }
      }
      chinese += ch + suffix;
      pinyin = appendWord(pinyin, tok.pinyin);
      pinyinMarked = appendWord(pinyinMarked, markPinyin(tok.pinyin));
    } else if (tok.type === 'unknown') {
      chinese += tok.raw;
      pinyin = appendWord(pinyin, tok.raw);
      pinyinMarked = appendWord(pinyinMarked, tok.raw);
    } else {
      chinese += tok.text;
      pinyin += tok.text;
      pinyinMarked += tok.text;
    }
  }

  return { ok, pinyin, pinyinMarked, chinese, tokens, warnings };
}

// 多变体解码：主结果 + 最多 max-1 个互异的参考结果（萩语 → 中文 是多向的）。
// 规则见 docs/REPORTS.md 第 1 节：基于 primary.tokens 中有多个候选的音节，
// 逐位置尝试下一个候选、再尝试更后面的候选；每个变体给出可直接回传 decodeCustom 的 choices。
export function decodeVariants(text, options = {}) {
  const rawMax = Number(options && options.max);
  const max = Number.isFinite(rawMax) ? Math.min(3, Math.max(1, Math.trunc(rawMax))) : 3;
  const userChoices = options && options.choices && typeof options.choices === 'object' ? { ...options.choices } : {};
  const primary = decodeCustom(text, { choices: userChoices });
  const alternatives = [];

  if (max <= 1 || !primary || !Array.isArray(primary.tokens)) {
    return { ...primary, alternatives };
  }

  const positions = [];
  for (const tok of primary.tokens) {
    if (tok && tok.type === 'syllable' && Array.isArray(tok.candidates) && tok.candidates.length > 1) {
      positions.push(tok);
    }
  }
  if (!positions.length || !primary.chinese) {
    return { ...primary, alternatives };
  }

  const seen = new Set([primary.chinese]);
  let maxStep = 0;
  for (const tok of positions) {
    const steps = tok.candidates.length - 1;
    if (steps > maxStep) maxStep = steps;
  }

  for (let step = 1; step <= maxStep && alternatives.length < max - 1; step++) {
    for (const tok of positions) {
      if (alternatives.length >= max - 1) break;
      const len = tok.candidates.length;
      if (step >= len) continue;
      const nextIdx = (tok.chosen + step) % len;
      const choices = { ...userChoices, [tok.index]: nextIdx };
      const result = decodeCustom(text, { choices });
      const chinese = result && typeof result.chinese === 'string' ? result.chinese : '';
      if (!chinese || seen.has(chinese)) continue;
      seen.add(chinese);
      alternatives.push({ chinese, choices });
    }
  }

  return { ...primary, alternatives };
}

export default { decodeCustom, decodeVariants };
