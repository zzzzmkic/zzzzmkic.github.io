# 萩语互译站

一个默认完全离线可用的静态网站：把**萩语**（拼音倒序文字，来自用户分享的对话）与**中文**互相翻译。

**在线地址**：<https://zzzzmkic.github.io/>（GitHub Pages 静态托管，无需构建）

## 它是什么

萩语是一种用拼音变形写成的文字：每个汉字写成「韵母 + 声调数字 + 声母」，没有声母时把首字母移到末尾，轻声记作 `0`，音节之间用 `.` 连接。例如：

- 我 → `o3w`，看 → `an4k`，懂 → `ong3d`，了 → `e0l`
- **我看懂了** → `o3w.an4k.ong3d.e0l.`
- **我自己编了一种文字。** → `o3w.i4z.i3j.ian1b.e0l.i4y.ong3zh.en2w.i4z.`

## 功能

- **中文 → 萩语**：多音字结合上下文（pinyin-pro），保留标点、英文与数字。
- **萩语 → 中文**：还原拼音，并结合常用字频、短语对照给出中文；同音字有歧义时可在结果里点音节换字。
- **多参考结果（仅萩语 → 中文）**：一次最多给出 3 个互不相同的中文结果——1 个主结果 + 最多 2 个参考结果；参考结果以主结果下方的小号文字按钮呈现，点一下即可把该参考换成主结果。中文 → 萩语是单向的，不显示参考与报错。
- **报错参考（仅萩语 → 中文）**：结果下方有小号「报错」按钮；弹窗里可写你真正想表达的中文，记录保存在本机浏览器（`localStorage`）；下次翻译同一句时，若该写法与音节一一对应，会优先采用（仍可点音节或参考按钮改回），不写死进短语本；开启 AI 校准时，这些参考（最多 5 条）也会随请求发给你自己的模型接口供参考。
- **可选 AI 校准（仅萩语 → 中文）**：用户可自行接入 OpenAI 兼容的模型 API，让模型修正同音字并检查句子是否通顺；本地解码结果保留不变。默认关闭，不填配置、不开启时完全不联网。
- **手机优先**：响应式布局，默认离线可用，不加载任何外部资源。
- **字体**：中文界面使用苹果系统自带的苹方（`PingFang SC`，非苹果设备回退到系统中文黑体）；萩语（拉丁字母/数字/点）优先使用本机已安装的 `Anthropic Mono`，否则使用随站点离线打包的开源等宽字体 [Anthrosevka Mono](https://github.com/nanxstats/anthrosevka)（SIL OFL 1.1，灵感来自 Anthropic Mono，非 Anthropic 官方字体；字体子集以 base64 内嵌在 `src/styles.css`，许可文本见 `assets/fonts/AnthrosevkaMono-OFL.txt`）。Anthropic 官方字体属专有字体，未获授权未打包进公开仓库。

### 可选 AI 校准（萩语 → 中文）

- 在「萩语 → 中文」方向打开「AI 校准」，可直接在 API 地址旁的「选择厂商」下拉里选（如 OpenAI、Anthropic Claude、Google Gemini、DeepSeek、通义千问、Kimi、智谱 GLM、OpenRouter、Ollama 等 24 家，按知名度大致降序），选中后自动填写接口地址和默认模型；也可以继续手动填写/修改自己的 OpenAI 兼容接口、模型名和 API 密钥。厂商清单与来源见 `docs/PROVIDERS.md`。
- 该接口需要允许浏览器直接跨域请求（CORS）；不通时页面会提示，本地解码仍照常可用。Anthropic 官方地址会由本站自动附带浏览器直连头（`anthropic-dangerous-direct-browser-access`）。
- 密钥默认只放在当前页面内存里；只有勾选「在本机记住密钥」才会保存到本机浏览器，取消勾选立即删除。密钥只随请求发送到用户自己填写的接口，不写入 URL、日志或本仓库。
- 开启后输入变化会自动请求（约 0.7 秒防抖），结果与本地解码并排显示；若当前输入留有本机报错参考，会一并附上（最多 5 条，仅供模型参考，不保证采用）；请求失败、401 或跨域错误只影响 AI 区域，本地解码不受影响。
- 未开启该功能时，网站不发起任何网络请求；中文 → 萩语方向不会调用 AI。

## 运行

```bash
cd ziyan-site
python3 scripts/serve.py --port 8787
# 浏览器打开 http://127.0.0.1:8787/
```

也可以直接用任意静态服务器（例如 `python3 -m http.server 8787`）托管本目录。页面是纯静态文件，无需构建、无需安装依赖；默认不联网，只有开启「AI 校准」并填写接口后才会访问用户指定的模型接口。

### 在线访问与部署

- 公网地址：<https://zzzzmkic.github.io/>
- 源码仓库：<https://github.com/zzzzmkic/zzzzmkic.github.io>（GitHub Pages，`main` 分支只放运行时文件，无自定义域名、无后端）。
- 发布文件清单：`index.html`、`assets/`、`src/`、`data/`、`vendor/`、`.nojekyll`。`test/`、`docs/`、`scripts/`、`SPEC.md`、`README.md` 不推送到线上仓库。
- 更新方式：改完本地文件并测试通过后，把上述运行时文件同步推送到仓库 `main` 分支即可；GitHub Pages 会自动重新发布（通常有短暂延迟），无需构建。
- 发布后检查：<https://zzzzmkic.github.io/> 返回 200 且标题为「萩语 · 中文互译」；`assets/favicon.svg`、`src/*`、`data/*.json`、`vendor/pinyin-pro.js` 可访问；浏览器控制台无 404/报错。

### 手机端

- 本地站点已在本机启动：<http://localhost:8787/>（在浏览器标签里打开即可）。
- 同一份页面也已装成 App 内的 Mini App **萩语**：`~/apps/ziyan-translator/`，在 Explore → Mini Apps 里点开可全屏使用，也可添加到主屏幕；完全离线运行。
- 公网使用直接打开 <https://zzzzmkic.github.io/>；也可以把 `ziyan-site/` 的运行时文件部署到任意静态托管（无需构建）。

## 测试

```bash
node --test test/*.test.mjs
```

- `test/encode.test.mjs`：编码引擎单测
- `test/decode.test.mjs`：解码引擎单测
- `test/acceptance.test.mjs`：黑盒验收（黄金句子、边界、静态资源）

## 目录结构

| 路径 | 作用 |
|---|---|
| `index.html` / `src/app.js` / `src/styles.css` | 页面与交互（QAQ 2） |
| `src/encode.js` | 中文 → 萩语（QAQ） |
| `src/decode.js` | 萩语 → 中文（QAQ 3） |
| `src/ai.js` | 可选 AI 校准模块（QAQ 3） |
| `src/providers.js` | AI 厂商预设（地址与常用模型名，选自公开资料） |
| `src/pinyin.js` | pinyin-pro 访问层（Zzzic） |
| `data/pinyin-dict.json` / `data/phrasebook.json` | 候选字词典 / 短语对照（QAQ 3） |
| `vendor/pinyin-pro.js` | 离线拼音库（pinyin-pro 3.29.5 UMD） |
| `test/` | 单元测试与验收测试 |
| `SPEC.md` | 规则、接口契约与分工 |
| `docs/PROVIDERS.md` | AI 厂商下拉预设的来源与说明 |
| `docs/QA.md` | 验收记录与已知限制 |

## 已知限制

- 萩语只记录拼音，**同音字天然有歧义**：逆向结果按常用度给默认字，并支持按音节切换候选；最多展示 3 个互异结果（主结果 + 最多 2 个参考），短语对照能覆盖分享对话中的完整句子。
- 报错参考仅保存在本机浏览器（`localStorage` 的 `qiuyu.reports.v1`），不随站点上传；不开启 AI 时只在本机用于同句候选优先（对不上音节则不影响解码），不联网；开启 AI 后仅随请求发往你填写的接口。
- 「一/不」等变调与轻声以 pinyin-pro 为准；「谢谢」第二音节按分享对话习惯记作轻声 `xie0`（`ie0x`）。
- 编码端输出规范形（末尾不加多余句点）；解码端对尾随句点、连续句点宽容。
- AI 校准依赖用户自己的模型接口及其跨域设置，效果与费用由用户选择的模型决定；不使用 AI 时仍可完全离线解码。
- 公网站点由 GitHub Pages 托管，无自定义域名、无后端；页面资源均为纯静态文件。厂商下拉的地址/模型为公开资料预设（见 `docs/PROVIDERS.md`），实际可用性以各接口返回为准；报错学习与报错参考只保存在用户本机浏览器，不会同步到线上或他人。