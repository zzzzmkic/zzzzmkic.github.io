// src/providers.js — AI 校准可选厂商预设（只含公开接口地址与常用模型名，不含任何密钥）
// 顺序：按大众知名度大致降序（OpenAI/Claude/Gemini/DeepSeek 等，国内主流随后，本地与聚合平台靠后）。
// 核对来源与日期见 docs/PROVIDERS.md（2026-12-27 联网整理；各家地址/模型可能调整，用户仍可手动修改）。
export const AI_PROVIDERS = [
  { id: 'openai', name: 'OpenAI（ChatGPT）', endpoint: 'https://api.openai.com/v1/chat/completions', model: 'gpt-5.6-terra' },
  { id: 'anthropic', name: 'Anthropic Claude', endpoint: 'https://api.anthropic.com/v1/chat/completions', model: 'claude-haiku-5-5' },
  { id: 'gemini', name: 'Google Gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-3.8-flash' },
  { id: 'deepseek', name: 'DeepSeek', endpoint: 'https://api.deepseek.com/v1/chat/completions', model: 'deepseek-flash' },
  { id: 'xai', name: 'xAI Grok', endpoint: 'https://api.x.ai/v1/chat/completions', model: 'grok-4.5' },
  { id: 'qwen', name: '通义千问（阿里云百炼）', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen3.7-plus' },
  { id: 'kimi', name: '月之暗面 Kimi', endpoint: 'https://api.moonshot.cn/v1/chat/completions', model: 'kimi-k3' },
  { id: 'zhipu', name: '智谱 GLM', endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'glm-5.3' },
  { id: 'ark', name: '火山方舟（豆包）', endpoint: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions', model: 'doubao-seed-2-0-lite-260428' },
  { id: 'minimax', name: 'MiniMax', endpoint: 'https://api.minimax.cn/v1/chat/completions', model: 'MiniMax-M3.1-Flash' },
  { id: 'tencent', name: '腾讯 TokenHub（混元）', endpoint: 'https://tokenhub.tencentmaas.com/v1/chat/completions', model: 'hy3' },
  { id: 'qianfan', name: '百度千帆', endpoint: 'https://qianfan.baidubce.com/v2/chat/completions', model: 'deepseek-v4.1-flash' },
  { id: 'siliconflow', name: '硅基流动 SiliconFlow', endpoint: 'https://api.siliconflow.cn/v1/chat/completions', model: 'deepseek-ai/DeepSeek-V4.1-Flash' },
  { id: 'openrouter', name: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1/chat/completions', model: 'anthropic/claude-sonnet-5' },
  { id: 'groq', name: 'Groq', endpoint: 'https://api.groq.com/openai/v1/chat/completions', model: 'openai/gpt-oss-120b' },
  { id: 'mistral', name: 'Mistral AI', endpoint: 'https://api.mistral.ai/v1/chat/completions', model: 'mistral-small-latest' },
  { id: 'cohere', name: 'Cohere', endpoint: 'https://api.cohere.ai/compatibility/v1/chat/completions', model: 'command-a-03-2025' },
  { id: 'together', name: 'Together AI', endpoint: 'https://api.together.xyz/v1/chat/completions', model: 'zai-org/GLM-5.3-Flash' },
  { id: 'stepfun', name: '阶跃星辰', endpoint: 'https://api.stepfun.com/v1/chat/completions', model: 'step-3.5-flash' },
  { id: 'baichuan', name: '百川智能', endpoint: 'https://api.baichuan-ai.com/v1/chat/completions', model: 'Baichuan4-Turbo' },
  { id: 'mimo', name: '小米 MiMo', endpoint: 'https://api.xiaomimimo.com/v1/chat/completions', model: 'mimo-v2.6-flash' },
  { id: 'ollama', name: 'Ollama（本地）', endpoint: 'http://localhost:11434/v1/chat/completions', model: 'qwen3:8b' },
  { id: 'lmstudio', name: 'LM Studio（本地）', endpoint: 'http://localhost:1234/v1/chat/completions', model: '' },
  { id: 'vllm', name: 'vLLM / 自建（本地）', endpoint: 'http://localhost:8000/v1/chat/completions', model: '' },
];

export default { AI_PROVIDERS };
