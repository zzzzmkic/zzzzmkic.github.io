// 萩语 · 中文互译 — 前端交互
// 加载顺序：vendor/pinyin-pro.js -> src/app.js（本文件）-> 依赖 src/encode.js、src/decode.js、src/ai.js
import { encodeChinese } from './encode.js';
import { decodeCustom, decodeVariants } from './decode.js';
import { polishChinese, normalizeEndpoint } from './ai.js';
import { AI_PROVIDERS } from './providers.js';

const MODES = {
  encode: {
    inputLabel: '中文',
    outputLabel: '萩语',
    placeholder: '在这里输入中文',
    emptyText: '输入中文开始。',
    emptyStats: '0 字',
  },
  decode: {
    inputLabel: '萩语',
    outputLabel: '中文',
    placeholder: '在这里粘贴萩语',
    emptyText: '输入或粘贴萩语开始。',
    emptyStats: '0 音节',
  },
};

const AI_DEBOUNCE = 700;
const AI_STORE = {
  endpoint: 'qiuyu.ai.endpoint',
  model: 'qiuyu.ai.model',
  remember: 'qiuyu.ai.remember',
  key: 'qiuyu.ai.key',
};

const state = {
  mode: 'encode',
  inputs: { encode: '', decode: '' },
  choices: {},
  current: { copy: '' },
  composing: false,
  aiPayload: null,
  ai: { timer: null, controller: null, seq: 0, text: '' },
};

const $ = (id) => document.getElementById(id);
const els = {
  tabs: Array.from(document.querySelectorAll('.dir-btn')),
  panel: $('translator-panel'),
  inputLabel: $('input-label'),
  outputLabel: $('output-label'),
  stats: $('stats'),
  input: $('input-text'),
  clearBtn: $('clear-btn'),
  copyBtn: $('copy-btn'),
  output: $('output'),
  pinyinLine: $('pinyin-line'),
  syllableBar: $('syllable-bar'),
  outputHint: $('output-hint'),
  toast: $('toast'),
  variantRow: $('variant-row'),
  variantLabel: $('variant-label'),
  variants: $('variants'),
  reportBtn: $('report-btn'),
  reportNote: $('report-note'),
  reportModal: $('report-modal'),
  reportContext: $('report-context'),
  reportInput: $('report-input'),
  reportCancel: $('report-cancel'),
  reportSave: $('report-save'),
  reportExisting: $('report-existing'),
  aiSection: $('ai-section'),
  aiToggle: $('ai-toggle'),
  aiSettings: $('ai-settings'),
  aiEndpoint: $('ai-endpoint'),
  aiProvider: $('ai-provider'),
  aiModel: $('ai-model'),
  aiKey: $('ai-key'),
  aiRemember: $('ai-remember'),
  aiRun: $('ai-run'),
  aiResult: $('ai-result'),
  aiStatus: $('ai-status'),
  aiResultText: $('ai-result-text'),
  aiCopyBtn: $('ai-copy-btn'),
};

const HAN_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
let toastTimer = null;
let copyTimer = null;
let aiCopyTimer = null;

function countHan(text) {
  const m = text.match(HAN_RE);
  return m ? m.length : 0;
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => els.toast.classList.remove('show'), 1800);
}

/* ---------- 报错参考存储（仅本机，只作 AI 参考） ---------- */

const REPORT_STORE_KEY = 'qiuyu.reports.v1';
const REPORT_MAX_PER_SOURCE = 5;
const REPORT_MAX_LEN = 500;
const REPORT_MAX_SOURCES = 100;
const reportFallback = {};

function normalizeRefList(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const ref = item.trim().slice(0, REPORT_MAX_LEN);
    if (!ref || out.includes(ref)) continue;
    out.push(ref);
    if (out.length >= REPORT_MAX_PER_SOURCE) break;
  }
  return out;
}

function readReportsStore() {
  let raw = null;
  try {
    raw = window.localStorage.getItem(REPORT_STORE_KEY);
  } catch (err) {
    return Object.assign({}, reportFallback);
  }
  if (raw) {
    try {
      const data = JSON.parse(raw);
      if (data && typeof data === 'object' && !Array.isArray(data)) return data;
    } catch (err) {
      // 数据损坏时退回内存
    }
  }
  return Object.assign({}, reportFallback);
}

function writeReportsStore(data) {
  for (const key of Object.keys(reportFallback)) delete reportFallback[key];
  Object.assign(reportFallback, data);
  try {
    window.localStorage.setItem(REPORT_STORE_KEY, JSON.stringify(data));
  } catch (err) {
    // localStorage 不可用时静默降级为内存
  }
}

function getReportReferences(source) {
  const key = String(source == null ? '' : source).trim();
  if (!key) return [];
  const all = readReportsStore();
  if (!all || typeof all !== 'object' || Array.isArray(all)) return [];
  return normalizeRefList(all[key]);
}

// 把用户报错过的中文对齐到当前音节：仅当汉字数与音节数一致且每个字都在候选里时生效；后报的覆盖先报的。
function getLearnedChoices(source, tokens) {
  const learned = {};
  const refs = getReportReferences(source);
  if (!refs.length || !Array.isArray(tokens)) return learned;
  const syllables = tokens.filter((t) => t && t.type === 'syllable');
  if (!syllables.length) return learned;
  const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
  for (const ref of refs) {
    const chars = String(ref).match(HAN) || [];
    if (chars.length !== syllables.length) continue;
    const map = {};
    let ok = true;
    for (let i = 0; i < syllables.length; i++) {
      const tok = syllables[i];
      const cands = Array.isArray(tok.candidates) ? tok.candidates : [];
      const ci = cands.indexOf(chars[i]);
      if (ci < 0) { ok = false; break; }
      map[tok.index] = ci;
    }
    if (ok) Object.assign(learned, map);
  }
  return learned;
}

function addReportReference(source, refText) {
  const key = String(source == null ? '' : source).trim();
  const ref = String(refText == null ? '' : refText).trim().slice(0, REPORT_MAX_LEN);
  if (!key || !ref) return [];
  const all = readReportsStore();
  const next = {};
  for (const [k, v] of Object.entries(all || {})) {
    if (k === key) continue;
    const clean = normalizeRefList(v);
    if (clean.length) next[k] = clean;
  }
  const existing = normalizeRefList(all && all[key]).filter((item) => item !== ref);
  existing.push(ref);
  next[key] = existing.slice(-REPORT_MAX_PER_SOURCE);

  const keys = Object.keys(next);
  let result = next;
  if (keys.length > REPORT_MAX_SOURCES) {
    result = {};
    for (const k of keys.slice(keys.length - REPORT_MAX_SOURCES)) result[k] = next[k];
  }
  writeReportsStore(result);
  return result[key] || [];
}

function updateReportNote() {
  if (!els.reportNote) return;
  if (state.mode !== 'decode') {
    els.reportNote.hidden = true;
    els.reportNote.textContent = '';
    return;
  }
  const refs = getReportReferences(state.inputs.decode);
  if (refs.length > 0) {
    els.reportNote.hidden = false;
    els.reportNote.textContent = '已记录 ' + refs.length + ' 条参考，翻译这句时会优先采用';
  } else {
    els.reportNote.hidden = true;
    els.reportNote.textContent = '';
  }
}

function openReportModal() {
  if (state.mode !== 'decode') return;
  const source = state.inputs.decode.trim();
  if (!source) return;
  const current = state.current.localChinese || '';
  els.reportContext.textContent = '原文：' + source + '\n当前结果：' + (current || '（暂无）');
  els.reportInput.value = '';
  const refs = getReportReferences(source);
  if (refs.length > 0) {
    els.reportExisting.hidden = false;
    els.reportExisting.textContent = '已记录的参考：' + refs.join(' / ');
  } else {
    els.reportExisting.hidden = true;
    els.reportExisting.textContent = '';
  }
  els.reportModal.hidden = false;
  window.setTimeout(() => {
    if (typeof els.reportInput.focus === 'function') els.reportInput.focus();
    if (typeof els.reportInput.select === 'function') els.reportInput.select();
  }, 0);
}

function closeReportModal(restoreFocus) {
  if (!els.reportModal || els.reportModal.hidden) return;
  els.reportModal.hidden = true;
  if (restoreFocus !== false && els.reportBtn && typeof els.reportBtn.focus === 'function') {
    els.reportBtn.focus({ preventScroll: true });
  }
}

function saveReportFromModal() {
  const source = state.inputs.decode.trim();
  const text = els.reportInput.value.trim();
  if (!source) return;
  if (!text) {
    if (typeof els.reportInput.focus === 'function') els.reportInput.focus();
    return;
  }
  addReportReference(source, text);
  state.choices = {};
  closeReportModal();
  showToast('已记录参考，翻译这句时会优先采用');
  render();
}

/* ---------- AI 配置存储（密钥仅在勾选「记住」时落盘） ---------- */

function storageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (err) {
    return null;
  }
}

function storageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch (err) {
    // 隐私模式或存储不可用时忽略，降级为内存
  }
}

function storageRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch (err) {
    // 忽略
  }
}

function saveAiConfig() {
  if (!els.aiEndpoint) return;
  const endpoint = els.aiEndpoint.value.trim();
  const model = els.aiModel.value.trim();
  const remember = !!(els.aiRemember && els.aiRemember.checked);

  if (endpoint) storageSet(AI_STORE.endpoint, endpoint);
  else storageRemove(AI_STORE.endpoint);
  if (model) storageSet(AI_STORE.model, model);
  else storageRemove(AI_STORE.model);

  if (remember) {
    storageSet(AI_STORE.remember, '1');
    const apiKey = els.aiKey.value.trim();
    if (apiKey) storageSet(AI_STORE.key, apiKey);
    else storageRemove(AI_STORE.key);
  } else {
    storageRemove(AI_STORE.remember);
    storageRemove(AI_STORE.key);
  }
}

function populateProviders() {
  if (!els.aiProvider) return;
  els.aiProvider.replaceChildren();
  const ph = document.createElement('option');
  ph.value = '';
  ph.textContent = '选择厂商（自动填写地址）';
  els.aiProvider.appendChild(ph);
  for (const p of AI_PROVIDERS) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    els.aiProvider.appendChild(opt);
  }
  const custom = document.createElement('option');
  custom.value = 'custom';
  custom.textContent = '自定义（手动填写）';
  els.aiProvider.appendChild(custom);
}

function syncProviderFromEndpoint() {
  if (!els.aiProvider) return;
  const raw = els.aiEndpoint ? els.aiEndpoint.value.trim() : '';
  if (!raw) { els.aiProvider.value = ''; return; }
  let norm = raw;
  try { norm = normalizeEndpoint(raw); } catch (err) { norm = raw; }
  const match = AI_PROVIDERS.find((p) => {
    let ep = p.endpoint;
    try { ep = normalizeEndpoint(p.endpoint); } catch (err) { /* ignore */ }
    return ep.toLowerCase() === norm.toLowerCase();
  });
  els.aiProvider.value = match ? match.id : 'custom';
}

function handleProviderChange() {
  if (!els.aiProvider) return;
  const id = els.aiProvider.value;
  if (id === 'custom') {
    if (els.aiEndpoint && typeof els.aiEndpoint.focus === 'function') els.aiEndpoint.focus();
    return;
  }
  const p = AI_PROVIDERS.find((item) => item.id === id);
  if (!p) return;
  els.aiEndpoint.value = p.endpoint;
  if (p.model) {
    els.aiModel.value = p.model;
  } else if (AI_PROVIDERS.some((item) => item.model && item.model === els.aiModel.value.trim())) {
    els.aiModel.value = '';
  }
  saveAiConfig();
  resetAiOutput();
  scheduleAi();
}

function initAiConfig() {
  if (!els.aiEndpoint) return;
  const endpoint = storageGet(AI_STORE.endpoint) || '';
  const model = storageGet(AI_STORE.model) || '';
  const remember = storageGet(AI_STORE.remember) === '1';
  const apiKey = remember ? (storageGet(AI_STORE.key) || '') : '';
  if (!remember) storageRemove(AI_STORE.key);

  els.aiEndpoint.value = endpoint;
  els.aiModel.value = model;
  els.aiRemember.checked = remember;
  els.aiKey.value = apiKey;
  els.aiToggle.checked = false;
  els.aiSettings.hidden = true;
  els.aiResult.hidden = true;
  syncProviderFromEndpoint();
}

function getAiConfig() {
  return {
    endpoint: els.aiEndpoint ? els.aiEndpoint.value.trim() : '',
    model: els.aiModel ? els.aiModel.value.trim() : '',
    apiKey: els.aiKey ? els.aiKey.value.trim() : '',
  };
}

function canRunAi() {
  if (state.mode !== 'decode') return false;
  if (!els.aiToggle || !els.aiToggle.checked) return false;
  if (!state.aiPayload) return false;
  const cfg = getAiConfig();
  return !!(cfg.endpoint && cfg.model && cfg.apiKey);
}

function defaultAiError(kind) {
  switch (kind) {
    case 'config':
      return '请先填写 API 地址、模型和密钥。';
    case 'auth':
      return 'API 密钥无效或没有权限。';
    case 'network':
      return '请求失败：请检查网络，或该 API 是否允许浏览器跨域（CORS）。';
    case 'parse':
      return 'AI 返回的内容无法解析。';
    case 'http':
      return '接口返回错误，请检查配置后重试。';
    default:
      return 'AI 校准失败，请稍后重试。';
  }
}

function redactKey(message, apiKey) {
  let text = message == null ? '' : String(message);
  if (apiKey) text = text.split(apiKey).join('***');
  return text;
}

function resetAiOutput() {
  window.clearTimeout(state.ai.timer);
  state.ai.timer = null;
  if (state.ai.controller) {
    try {
      state.ai.controller.abort();
    } catch (err) {
      // 忽略
    }
    state.ai.controller = null;
  }
  state.ai.seq += 1;
  state.ai.text = '';
  window.clearTimeout(aiCopyTimer);

  if (els.aiResult) {
    els.aiResult.hidden = true;
    els.aiResult.removeAttribute('aria-busy');
  }
  if (els.aiStatus) {
    els.aiStatus.textContent = '';
    els.aiStatus.classList.remove('is-error');
  }
  if (els.aiResultText) {
    els.aiResultText.textContent = '';
    els.aiResultText.hidden = true;
  }
  if (els.aiCopyBtn) {
    els.aiCopyBtn.disabled = true;
    els.aiCopyBtn.classList.remove('is-done');
    els.aiCopyBtn.textContent = '复制';
  }
}

function scheduleAi(delay = AI_DEBOUNCE) {
  window.clearTimeout(state.ai.timer);
  state.ai.timer = null;
  if (!canRunAi()) return;
  state.ai.timer = window.setTimeout(() => {
    state.ai.timer = null;
    startAiRequest();
  }, delay);
}

async function startAiRequest() {
  if (!canRunAi()) return;
  const payload = state.aiPayload;
  const cfg = getAiConfig();

  if (state.ai.controller) {
    try {
      state.ai.controller.abort();
    } catch (err) {
      // 忽略
    }
    state.ai.controller = null;
  }
  window.clearTimeout(state.ai.timer);
  state.ai.timer = null;

  const seq = ++state.ai.seq;
  let controller = null;
  if (typeof AbortController !== 'undefined') controller = new AbortController();
  state.ai.controller = controller;

  state.ai.text = '';
  els.aiResult.hidden = false;
  els.aiResult.setAttribute('aria-busy', 'true');
  els.aiStatus.textContent = '请求中…';
  els.aiStatus.classList.remove('is-error');
  els.aiResultText.hidden = true;
  els.aiResultText.textContent = '';
  els.aiCopyBtn.disabled = true;
  els.aiCopyBtn.classList.remove('is-done');
  els.aiCopyBtn.textContent = '复制';

  let res;
  try {
    const args = {
      source: payload.source,
      pinyin: payload.pinyin,
      local: payload.local,
      endpoint: cfg.endpoint,
      model: cfg.model,
      apiKey: cfg.apiKey,
      references: getReportReferences(payload.source),
    };
    if (controller) args.signal = controller.signal;
    res = await polishChinese(args);
  } catch (err) {
    res = { ok: false, error: { kind: 'network', message: err && err.message ? err.message : '请求失败' } };
  }

  // 已被新请求、输入变化、切换方向或关闭开关取代
  if (seq !== state.ai.seq) return;
  state.ai.controller = null;
  els.aiResult.removeAttribute('aria-busy');

  if (res && res.ok && typeof res.text === 'string' && res.text.trim()) {
    state.ai.text = res.text;
    els.aiStatus.textContent = '';
    els.aiStatus.classList.remove('is-error');
    els.aiResultText.textContent = res.text;
    els.aiResultText.hidden = false;
    els.aiCopyBtn.disabled = false;
    return;
  }

  if (res && res.ok) {
    res = { ok: false, error: { kind: 'parse', message: 'AI 返回的内容为空。' } };
  }
  const error = (res && res.error) || { kind: 'parse', message: defaultAiError('parse') };
  if (error.kind === 'aborted') {
    els.aiResult.hidden = true;
    els.aiStatus.textContent = '';
    return;
  }
  const message = redactKey(error.message || defaultAiError(error.kind), cfg.apiKey) || defaultAiError(error.kind);
  state.ai.text = '';
  els.aiResultText.hidden = true;
  els.aiResultText.textContent = '';
  els.aiCopyBtn.disabled = true;
  els.aiStatus.textContent = message;
  els.aiStatus.classList.add('is-error');
}

function handleAiRunClick() {
  if (state.mode !== 'decode' || !els.aiToggle.checked) return;
  resetAiOutput();
  if (!state.aiPayload) {
    els.aiResult.hidden = false;
    els.aiStatus.textContent = '先输入萩语，本地解码后再校准。';
    return;
  }
  const cfg = getAiConfig();
  if (!cfg.endpoint || !cfg.model || !cfg.apiKey) {
    els.aiResult.hidden = false;
    els.aiStatus.textContent = '请先填写 API 地址、模型和密钥。';
    return;
  }
  startAiRequest();
}

async function handleAiCopy() {
  const text = state.ai.text;
  if (!text) return;
  try {
    await copyText(text);
    els.aiCopyBtn.classList.add('is-done');
    els.aiCopyBtn.textContent = '已复制';
    window.clearTimeout(aiCopyTimer);
    aiCopyTimer = window.setTimeout(() => {
      els.aiCopyBtn.classList.remove('is-done');
      els.aiCopyBtn.textContent = '复制';
    }, 1600);
  } catch (err) {
    showToast('复制失败，请长按选择文字');
  }
}

/* ---------- 翻译 ---------- */

function setMode(mode) {
  if (!MODES[mode]) return;
  state.mode = mode;
  state.choices = {};
  document.body.dataset.mode = mode;
  for (const tab of els.tabs) {
    const active = tab.dataset.mode === mode;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
    tab.tabIndex = active ? 0 : -1;
  }
  els.panel.setAttribute('aria-labelledby', 'tab-' + mode);
  const cfg = MODES[mode];
  els.inputLabel.textContent = cfg.inputLabel;
  els.outputLabel.textContent = cfg.outputLabel;
  els.input.placeholder = cfg.placeholder;
  els.input.value = state.inputs[mode];
  els.input.spellcheck = false;
  els.aiSection.hidden = mode !== 'decode';
  render();
}

function handleInput() {
  state.inputs[state.mode] = els.input.value;
  if (state.mode === 'decode') state.choices = {};
  render();
}

function showError(err) {
  const msg = err && err.message ? err.message : '未知错误';
  els.output.classList.add('is-error');
  els.output.textContent = '无法转换：' + msg;
  els.copyBtn.disabled = true;
  els.stats.textContent = '—';
  els.outputHint.textContent = '请检查输入内容后重试。';
  els.outputHint.classList.add('is-warn');
}

function render() {
  const mode = state.mode;
  const cfg = MODES[mode];
  const value = state.inputs[mode];

  state.current = { copy: '', localChinese: '' };
  state.aiPayload = null;
  resetAiOutput();
  if (els.reportModal && !els.reportModal.hidden) closeReportModal(false);
  els.variantRow.hidden = true;
  els.variantLabel.hidden = true;
  els.variants.replaceChildren();
  if (els.reportBtn) els.reportBtn.disabled = true;
  els.reportNote.hidden = true;
  els.reportNote.textContent = '';
  window.clearTimeout(copyTimer);
  els.copyBtn.classList.remove('is-done');
  els.copyBtn.textContent = '复制';
  els.copyBtn.disabled = true;
  els.output.className = 'output';
  els.pinyinLine.hidden = true;
  els.pinyinLine.textContent = '';
  els.pinyinLine.removeAttribute('title');
  els.syllableBar.hidden = true;
  els.syllableBar.replaceChildren();
  els.outputHint.textContent = '';
  els.outputHint.classList.remove('is-warn');

  if (!value.trim()) {
    els.output.classList.add('is-empty');
    els.output.textContent = cfg.emptyText;
    els.stats.textContent = cfg.emptyStats;
    if (mode === 'decode') {
      els.variantRow.hidden = false;
      els.variantLabel.hidden = true;
      if (els.reportBtn) els.reportBtn.disabled = true;
    }
    return;
  }

  if (mode === 'encode') {
    renderEncode(value);
    return;
  }

  renderDecode(value);
  if (state.aiPayload) scheduleAi();
}

function renderEncode(value) {
  let res;
  try {
    res = encodeChinese(value);
  } catch (err) {
    showError(err);
    return;
  }
  const output = res && typeof res.output === 'string' ? res.output : '';
  state.current.copy = output;
  els.copyBtn.disabled = !output;
  els.output.classList.add('is-code');
  if (output) {
    els.output.textContent = output;
  } else {
    els.output.classList.add('is-empty');
    els.output.textContent = '没有可转换的内容。';
  }

  const tokens = res && Array.isArray(res.tokens) ? res.tokens : [];
  const syllables = tokens.filter((t) => t && t.type === 'syllable').length;
  els.stats.textContent = countHan(value) + ' 字 · ' + syllables + ' 音节';

  const warnings = res && Array.isArray(res.warnings) ? res.warnings.filter(Boolean) : [];
  if (warnings.length) {
    els.outputHint.textContent = warnings.slice(0, 2).join('；');
    els.outputHint.classList.add('is-warn');
  }
}

function normalizeChosen(token, total) {
  let idx = Number.isInteger(token && token.chosen) ? token.chosen : 0;
  if (total > 0 && state.choices && Number.isInteger(state.choices[token.index])) {
    idx = state.choices[token.index];
  }
  if (total <= 0) return 0;
  if (idx < 0 || idx >= total) idx = ((idx % total) + total) % total;
  return idx;
}

function pickNext(token, total) {
  if (total <= 1) return;
  const current = normalizeChosen(token, total);
  state.choices[token.index] = (current + 1) % total;
  render();
  window.setTimeout(() => {
    const selector = 'button.syl[data-syllable-index="' + token.index + '"]';
    const btn = els.syllableBar.querySelector(selector);
    if (btn && typeof btn.focus === 'function') btn.focus({ preventScroll: true });
  }, 0);
}

function renderDecode(value) {
  const manualChoices = {};
  for (const [k, v] of Object.entries(state.choices)) {
    if (Number.isInteger(v)) manualChoices[k] = v;
  }

  let res;
  try {
    const base = decodeCustom(value, { choices: {} });
    const learned = getLearnedChoices(value, base.tokens);
    const choices = Object.assign({}, learned, manualChoices);
    res = typeof decodeVariants === 'function'
      ? decodeVariants(value, { choices, max: 3 })
      : decodeCustom(value, { choices });
  } catch (err) {
    showError(err);
    return;
  }

  const chinese = res && typeof res.chinese === 'string' ? res.chinese : '';
  const alternatives = res && Array.isArray(res.alternatives)
    ? res.alternatives.filter((alt) => alt && typeof alt.chinese === 'string' && alt.chinese.trim()).slice(0, 2)
    : [];
  state.current.copy = chinese;
  state.current.localChinese = chinese;
  state.aiPayload = {
    source: value,
    pinyin: res && (res.pinyin || res.pinyinMarked) || '',
    local: chinese,
  };
  els.copyBtn.disabled = !chinese;
  els.output.classList.add('is-chinese');
  if (chinese) {
    els.output.textContent = chinese;
  } else {
    els.output.classList.add('is-empty');
    els.output.textContent = '没有可转换的内容。';
  }

  const pinyin = res && (res.pinyinMarked || res.pinyin) || '';
  if (pinyin) {
    els.pinyinLine.hidden = false;
    els.pinyinLine.textContent = '拼音 · ' + pinyin;
    if (res.pinyin) els.pinyinLine.title = '数字声调：' + res.pinyin;
  }

  const tokens = res && Array.isArray(res.tokens) ? res.tokens : [];
  const syllables = tokens.filter((t) => t && t.type === 'syllable');
  const unknowns = tokens.filter((t) => t && t.type === 'unknown');
  const warnings = res && Array.isArray(res.warnings) ? res.warnings.filter(Boolean) : [];
  const ok = !res || res.ok !== false;

  const statParts = ['音节 ' + syllables.length];
  if (unknowns.length) statParts.push('未识别 ' + unknowns.length);
  else if (!ok) statParts.push('部分未识别');
  els.stats.textContent = statParts.join(' · ');

  const frag = document.createDocumentFragment();

  for (const token of tokens) {
    if (!token) continue;
    if (token.type === 'syllable') {
      const candidates = Array.isArray(token.candidates) ? token.candidates : [];
      const chosen = normalizeChosen(token, candidates.length);
      const char = candidates[chosen] || token.raw || token.pinyin || '?';
      const canPick = candidates.length > 1;
      const el = document.createElement(canPick ? 'button' : 'span');
      el.className = 'syl';
      if (canPick) {
        el.type = 'button';
        el.dataset.syllableIndex = String(token.index);
        const label = char + '（' + (token.pinyin || '') + '），点击换下一个候选';
        el.title = label;
        el.setAttribute('aria-label', label);
        el.addEventListener('click', () => pickNext(token, candidates.length));
        if (state.choices && Number.isInteger(state.choices[token.index])) el.classList.add('is-chosen');
      } else {
        el.classList.add('is-fixed');
      }
      el.textContent = char;
      frag.appendChild(el);
    } else if (token.type === 'unknown') {
      const el = document.createElement('span');
      el.className = 'syl is-unknown';
      el.title = '无法识别的片段';
      el.textContent = token.raw || '';
      frag.appendChild(el);
    }
  }

  if (frag.childNodes.length > 0) {
    els.syllableBar.hidden = false;
    els.syllableBar.appendChild(frag);
  }

  if (unknowns.length > 0) {
    els.outputHint.textContent = '有 ' + unknowns.length + ' 个片段无法识别，已原样保留。';
    els.outputHint.classList.add('is-warn');
  } else if (warnings.length > 0) {
    els.outputHint.textContent = warnings.slice(0, 2).join('；');
    els.outputHint.classList.add('is-warn');
  } else if (!ok) {
    els.outputHint.textContent = '有片段未能识别，已原样保留。';
    els.outputHint.classList.add('is-warn');
  }

  renderVariants(alternatives);
  updateReportNote();
}

function renderVariants(alternatives) {
  els.variants.replaceChildren();
  els.variantRow.hidden = false;
  if (els.reportBtn) els.reportBtn.disabled = false;
  els.variantLabel.hidden = alternatives.length === 0;
  alternatives.forEach((alt, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'variant-btn';
    btn.textContent = alt.chinese;
    btn.title = '点击把这条参考换为主结果';
    btn.setAttribute('aria-label', '参考 ' + (i + 1) + '：' + alt.chinese + '，点击替换主结果');
    btn.addEventListener('click', () => applyVariant(alt));
    els.variants.appendChild(btn);
  });
}

function applyVariant(alt) {
  if (!alt || !alt.choices || typeof alt.choices !== 'object' || Array.isArray(alt.choices)) return;
  const next = {};
  for (const [k, v] of Object.entries(alt.choices)) {
    const idx = Number(k);
    const val = Number(v);
    if (Number.isInteger(idx) && Number.isInteger(val)) next[idx] = val;
  }
  state.choices = next;
  render();
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (err) {
      // 某些浏览器在非安全上下文中拒绝，走降级方案
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-1000px';
  ta.style.left = '-1000px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } finally {
    ta.remove();
  }
  if (!ok) throw new Error('copy failed');
}

async function handleCopy() {
  const text = state.current.copy;
  if (!text) return;
  try {
    await copyText(text);
    els.copyBtn.classList.add('is-done');
    els.copyBtn.textContent = '已复制';
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      els.copyBtn.classList.remove('is-done');
      els.copyBtn.textContent = '复制';
    }, 1600);
  } catch (err) {
    showToast('复制失败，请长按选择文字');
  }
}

function handleClear() {
  state.inputs[state.mode] = '';
  els.input.value = '';
  state.choices = {};
  render();
  if (typeof els.input.focus === 'function') els.input.focus({ preventScroll: true });
}

/* ---------- 事件绑定 ---------- */

for (const tab of els.tabs) {
  tab.addEventListener('click', () => setMode(tab.dataset.mode));
  tab.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    let next;
    if (e.key === 'Home') next = 'encode';
    else if (e.key === 'End') next = 'decode';
    else next = state.mode === 'encode' ? 'decode' : 'encode';
    setMode(next);
    const target = document.getElementById('tab-' + next);
    if (target) target.focus();
  });
}

els.input.addEventListener('compositionstart', () => {
  state.composing = true;
});
els.input.addEventListener('compositionend', () => {
  state.composing = false;
  handleInput();
});
els.input.addEventListener('input', () => {
  if (state.composing) return;
  handleInput();
});
els.clearBtn.addEventListener('click', handleClear);
els.copyBtn.addEventListener('click', handleCopy);

if (els.aiToggle) {
  els.aiToggle.addEventListener('change', () => {
    els.aiSettings.hidden = !els.aiToggle.checked;
    resetAiOutput();
    if (els.aiToggle.checked) scheduleAi();
  });
}

for (const field of [els.aiEndpoint, els.aiModel, els.aiKey]) {
  if (!field) continue;
  field.addEventListener('input', () => {
    if (field === els.aiEndpoint) syncProviderFromEndpoint();
    saveAiConfig();
    resetAiOutput();
    scheduleAi();
  });
}

if (els.aiProvider) els.aiProvider.addEventListener('change', handleProviderChange);
if (els.aiRemember) els.aiRemember.addEventListener('change', saveAiConfig);
if (els.aiRun) els.aiRun.addEventListener('click', handleAiRunClick);
if (els.aiCopyBtn) els.aiCopyBtn.addEventListener('click', handleAiCopy);

if (els.reportBtn) els.reportBtn.addEventListener('click', openReportModal);
if (els.reportCancel) els.reportCancel.addEventListener('click', () => closeReportModal());
if (els.reportSave) els.reportSave.addEventListener('click', saveReportFromModal);
if (els.reportModal) {
  els.reportModal.addEventListener('click', (e) => {
    if (e.target === els.reportModal) closeReportModal();
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && els.reportModal && !els.reportModal.hidden) {
    e.preventDefault();
    closeReportModal();
  }
});

populateProviders();
initAiConfig();
setMode('encode');
document.documentElement.dataset.ready = 'true';
