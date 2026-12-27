// src/encode.js — 中文 → 萩语（拼音倒序文字）编码引擎
// 规则见 SPEC.md 第 1、2.A 节。
import { pinyinArray } from './pinyin.js';

const HAN_RE = /\p{Script=Han}/u;

// 零声母音节可出现的韵母（a/ai/an/ang/ao/e/ei/en/eng/er/o/ou 开头）。
const ZERO_FINALS = new Set([
  'a', 'o', 'e', 'ai', 'ei', 'ao', 'ou', 'an', 'en', 'ang', 'eng', 'er',
]);

// 常见韵母（用于校验 encodeSyllable 的输入；含 y/w 声母后的写法，如 yue→y+ue）。
const FINALS = new Set([
  'a', 'o', 'e', 'i', 'u', 'v',
  'ai', 'ei', 'ui', 'ao', 'ou', 'iu', 'ie', 've', 'ue', 'er',
  'an', 'en', 'in', 'un', 'vn',
  'ang', 'eng', 'ing', 'ong',
  'ia', 'iao', 'ian', 'iang', 'iong',
  'ua', 'uo', 'uai', 'uan', 'uang', 'ueng',
]);

// 声母表（y、w 依 SPEC 视作声母）。
const SINGLE_INITIALS = new Set([
  'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h',
  'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w',
]);
const DOUBLE_INITIALS = ['zh', 'ch', 'sh'];

// 成音节鼻音（嗯、呣等），没有韵母，按零声母规则整体处理。
const SYLLABIC_NASALS = new Set(['m', 'n', 'ng', 'hm', 'hng']);

const WORD_CHAR_RE = /[A-Za-z0-9üÜ]/;

function isHan(ch) {
  return HAN_RE.test(ch);
}

function normalizePinyinText(value) {
  return value.trim().toLowerCase().replace(/ü/g, 'v').replace(/u:/g, 'v');
}

/**
 * 将一个带调数字拼音编码为萩语音节。
 * @param {string} pinyin 例如 zhong1 / lv4 / le0
 * @returns {string} 例如 ong1zh / v4l / e0l
 * @throws {Error} 输入不是合法拼音音节时抛出
 */
export function encodeSyllable(pinyin) {
  if (typeof pinyin !== 'string') {
    throw new Error('拼音音节必须是字符串');
  }
  const normalized = normalizePinyinText(pinyin);
  const match = /^([a-z]+)([0-4])$/.exec(normalized);
  if (!match) {
    throw new Error('无效拼音音节：' + JSON.stringify(pinyin));
  }
  const letters = match[1];
  const tone = match[2];

  let initial = '';
  let final = '';
  if (SYLLABIC_NASALS.has(letters)) {
    initial = '';
    final = letters;
  } else if (letters.length > 2 && DOUBLE_INITIALS.some((i) => letters.startsWith(i))) {
    initial = letters.slice(0, 2);
    final = letters.slice(2);
  } else if (letters.length >= 2 && SINGLE_INITIALS.has(letters[0])) {
    initial = letters[0];
    final = letters.slice(1);
  } else {
    initial = '';
    final = letters;
  }

  if (!final) {
    throw new Error('无效拼音音节：' + JSON.stringify(pinyin));
  }

  if (initial) {
    if (!FINALS.has(final)) {
      throw new Error('无效拼音音节：' + JSON.stringify(pinyin));
    }
    // 有声母：韵母 + 声调 + 声母
    return final + tone + initial;
  }

  // 无声母：首个字母移到末尾，声调数字放在剩余字母之后
  if (!ZERO_FINALS.has(final) && !SYLLABIC_NASALS.has(final)) {
    throw new Error('无效拼音音节：' + JSON.stringify(pinyin));
  }
  return final.slice(1) + tone + final[0];
}

// 取一段连续汉字（逐个码点）的拼音数组；若 pinyin-pro 返回数量不符则逐个回退。
function pinyinOfHanRun(runChars) {
  const run = runChars.join('');
  let list = null;
  try {
    list = pinyinArray(run);
  } catch {
    list = null;
  }
  if (Array.isArray(list) && list.length === runChars.length) {
    return list.map((p) => (typeof p === 'string' ? p : ''));
  }
  return runChars.map((ch) => {
    try {
      const one = pinyinArray(ch);
      return Array.isArray(one) && typeof one[0] === 'string' ? one[0] : '';
    } catch {
      return '';
    }
  });
}

// 「谢谢」的第二个字在普通话里读轻声，黄金对照为 ie4x.ie0x；pinyin-pro 输出 xie4 xie4，这里做定点轻声修正。
function applyNeutralXieXie(runChars, pinyins) {
  for (let i = 0; i + 1 < runChars.length; i++) {
    if (runChars[i] === '谢' && runChars[i + 1] === '谢') {
      if (pinyins[i] === 'xie4' && pinyins[i + 1] === 'xie4') {
        pinyins[i + 1] = 'xie0';
      }
      i++;
    }
  }
}

/**
 * 把中文文本编码为萩语。
 * @param {string} text
 * @returns {{ output: string, tokens: Array<object>, warnings: string[] }}
 */
export function encodeChinese(text) {
  if (typeof text !== 'string') {
    throw new TypeError('encodeChinese 的输入必须是字符串');
  }

  const tokens = [];
  const warnings = [];
  const chars = Array.from(text);

  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (!isHan(ch)) {
      tokens.push({ type: 'literal', char: ch });
      i += 1;
      continue;
    }

    // 连续汉字段落整体送 pinyin-pro，保留上下文多音字与「一/不」变调。
    let j = i;
    while (j < chars.length && isHan(chars[j])) j += 1;
    const runChars = chars.slice(i, j);
    const pinyins = pinyinOfHanRun(runChars);
    applyNeutralXieXie(runChars, pinyins);

    for (let k = 0; k < runChars.length; k++) {
      const c = runChars[k];
      const pinyin = pinyins[k];
      try {
        const encoded = encodeSyllable(pinyin);
        tokens.push({ type: 'syllable', char: c, pinyin, encoded });
      } catch (error) {
        warnings.push('字符「' + c + '」无法编码：' + (error && error.message ? error.message : String(error)));
        tokens.push({ type: 'literal', char: c });
      }
    }
    i = j;
  }

  // 组装输出：每个音节后跟一个分隔点；若其前面是英文/数字（可能粘连成一个片段），先补一个点；
  // 最后按规范去掉末尾多余的点。
  let output = '';
  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k];
    if (token.type === 'syllable') {
      if (output.length > 0 && WORD_CHAR_RE.test(output[output.length - 1])) {
        output += '.';
      }
      output += token.encoded + '.';
    } else {
      output += token.char;
    }
  }
  if (tokens.length > 0 && tokens[tokens.length - 1].type === 'syllable' && output.endsWith('.')) {
    output = output.slice(0, -1);
  }

  return { output, tokens, warnings };
}
