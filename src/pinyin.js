// 供浏览器与 Node 测试共用的 pinyin-pro 访问层。
// 浏览器：先加载 vendor/pinyin-pro.js（全局 pinyinPro）。
// Node：测试里先 createRequire 加载 vendor/pinyin-pro.cjs 并赋给 globalThis.pinyinPro。
export function pinyinPro() {
  const pp = globalThis.pinyinPro;
  if (!pp || typeof pp.pinyin !== 'function') {
    throw new Error('pinyin-pro 未加载：请先引入 vendor/pinyin-pro.js');
  }
  return pp;
}

export function pinyinArray(text, opts = {}) {
  return pinyinPro().pinyin(text, { toneType: 'num', type: 'array', v: true, ...opts });
}
