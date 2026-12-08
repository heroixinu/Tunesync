import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Bot, Check, Cpu, RefreshCw, Sparkles } from 'lucide-react';
import type { AiProviderMode, AiSettings } from '@tunesync/shared';
import { api } from '../api';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  FormField,
  Input,
  PageHeader,
  Select,
  cn,
} from '../components/ui';

interface Props {
  initialSettings: AiSettings | null;
  onSaved: (saved: AiSettings) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const MODE_OPTIONS: Array<{
  mode: AiProviderMode;
  title: string;
  icon: typeof Cpu;
  description: ReactNode;
}> = [
  {
    mode: 'disabled',
    title: '关闭 AI',
    icon: Cpu,
    description: '纯规则模式：仅使用 ISRC + 边界正则 + 歌手别名库，零外部调用。',
  },
  {
    mode: 'ollama',
    title: '本地小模型 Ollama',
    icon: Bot,
    description: (
      <>
        免费、离线隐私；推荐{' '}
        <span className="font-mono text-slate-700 dark:text-zinc-200">qwen2.5:3b</span> 或{' '}
        <span className="font-mono text-slate-700 dark:text-zinc-200">qwen2.5:7b</span>。
      </>
    ),
  },
  {
    mode: 'openai_compatible',
    title: 'OpenAI 兼容 API',
    icon: Sparkles,
    description: '支持 OpenAI、Gemini、DeepSeek 等任意兼容接口。',
  },
];

export function SettingsPage({ initialSettings, onSaved, onNotify }: Props) {
  const [loaded, setLoaded] = useState(Boolean(initialSettings));
  const [dirty, setDirty] = useState(false);
  const [settings, setSettings] = useState<AiSettings>(() =>
    initialSettings
      ? { ...initialSettings, apiKey: '' }
      : {
          mode: 'disabled',
          baseUrl: 'http://127.0.0.1:11434/v1',
          model: 'qwen2.5:3b',
          apiKey: '',
          hasApiKey: false,
        },
  );
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (initialSettings && !dirty) {
      setSettings({ ...initialSettings, apiKey: '' });
      setLoaded(true);
    }
  }, [initialSettings, dirty]);

  useEffect(() => {
    if (initialSettings) return;
    let active = true;
    api
      .getAiSettings()
      .then((s) => {
        if (!active) return;
        setSettings({ ...s, apiKey: '' });
        onSaved(s);
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [initialSettings, onSaved]);

  const selectMode = (mode: AiProviderMode) => {
    setDirty(true);
    setTestResult(null);
    if (mode === 'ollama') {
      setSettings((s) => ({
        ...s,
        mode,
        baseUrl:
          s.baseUrl && s.baseUrl.includes('11434') ? s.baseUrl : 'http://127.0.0.1:11434/v1',
        model: s.model || 'qwen2.5:3b',
      }));
    } else if (mode === 'openai_compatible') {
      setSettings((s) => ({
        ...s,
        mode,
        baseUrl:
          s.baseUrl && !s.baseUrl.includes('11434')
            ? s.baseUrl
            : 'https://api.openai.com/v1',
        model: s.model === 'qwen2.5:3b' ? 'gpt-4o-mini' : s.model,
      }));
    } else {
      setSettings((s) => ({ ...s, mode }));
    }
  };

  const handleDiscoverOllama = async () => {
    setDiscovering(true);
    try {
      const { models } = await api.listOllamaModels(settings.baseUrl);
      setOllamaModels(models);
      if (models.length > 0 && !models.includes(settings.model)) {
        setSettings((s) => ({ ...s, model: models[0]! }));
      }
      onNotify(
        models.length > 0 ? `发现 ${models.length} 个本机 Ollama 模型` : 'Ollama 已连接，但尚未拉取模型',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDiscovering(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await api.saveAiSettings(settings);
      setSettings({ ...saved, apiKey: '' });
      setDirty(false);
      onSaved(saved);
      onNotify('AI 鉴别引擎设置已保存');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testAiSettings(settings);
      setTestResult({ ok: res.ok, message: res.message });
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI 与设置"
        description="用于辅助处理 Apple Music 跨区译名（如《晴天》↔ Sunny Day）及华语音综/演唱会现场版判别。仅在 ISRC 与本地规则无法高置信度决断时按需触发，且结果会永久缓存。"
      />

      <form onSubmit={handleSave} className="max-w-3xl">
        <Card>
          <CardHeader
            title="AI 曲目翻译与 Live / Studio 鉴别引擎"
            description="选择离线规则模式或接入本地 / 云端模型以提升疑难曲目命中率。"
          />

          <CardBody className="space-y-6">
            {/* 3 Mode Selector */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {MODE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = loaded && settings.mode === opt.mode;

                return (
                  <button
                    key={opt.mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectMode(opt.mode)}
                    className={cn(
                      'p-4 rounded-xl border text-left flex flex-col gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                      active
                        ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-blue-500/30'
                        : 'border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-950/50 hover:bg-slate-50 dark:hover:bg-zinc-800/50 hover:border-slate-300 dark:hover:border-zinc-700',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span
                        className={cn(
                          'size-8 rounded-lg inline-grid place-items-center shrink-0',
                          active
                            ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400'
                            : 'bg-slate-200/70 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400',
                        )}
                      >
                        <Icon className="size-4" />
                      </span>

                      <span
                        className={cn(
                          'size-4 rounded-full border inline-grid place-items-center shrink-0',
                          active
                            ? 'border-blue-600 dark:border-blue-500 bg-blue-600 dark:bg-blue-500 text-white'
                            : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900',
                        )}
                        aria-hidden="true"
                      >
                        {active && <Check className="size-2.5" />}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                        {opt.title}
                      </div>
                      <div className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                        {opt.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {loaded && settings.mode !== 'disabled' && (
              <div className="space-y-4 pt-5 border-t border-slate-200 dark:border-zinc-800">
                <FormField
                  label="API Base URL"
                  htmlFor="ai-base-url"
                  help={
                    settings.mode === 'ollama'
                      ? '默认指向本机 Ollama 的 OpenAI 兼容端点。'
                      : '填写兼容 OpenAI Chat Completions 协议的基础地址。'
                  }
                >
                  <Input
                    id="ai-base-url"
                    mono
                    value={settings.baseUrl}
                    onChange={(e) => {
                      setDirty(true);
                      setSettings({ ...settings, baseUrl: e.target.value });
                    }}
                    required
                    placeholder={
                      settings.mode === 'ollama'
                        ? 'http://127.0.0.1:11434/v1'
                        : 'https://api.openai.com/v1'
                    }
                  />
                </FormField>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField
                    label="模型名称 (Model)"
                    htmlFor="ai-model"
                    action={
                      settings.mode === 'ollama' ? (
                        <Button
                          variant="ghost"
                          size="xs"
                          loading={discovering}
                          onClick={handleDiscoverOllama}
                          className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                        >
                          {!discovering && <RefreshCw className="size-3" />}
                          拉取本机模型列表
                        </Button>
                      ) : undefined
                    }
                  >
                    {ollamaModels.length > 0 && settings.mode === 'ollama' ? (
                      <Select
                        id="ai-model"
                        mono
                        value={settings.model}
                        onChange={(e) => {
                          setDirty(true);
                          setSettings({ ...settings, model: e.target.value });
                        }}
                      >
                        {ollamaModels.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Input
                        id="ai-model"
                        mono
                        value={settings.model}
                        onChange={(e) => {
                          setDirty(true);
                          setSettings({ ...settings, model: e.target.value });
                        }}
                        required
                        placeholder={settings.mode === 'ollama' ? 'qwen2.5:3b' : 'gpt-4o-mini'}
                      />
                    )}
                  </FormField>

                  {settings.mode === 'openai_compatible' && (
                    <FormField
                      label="API Key"
                      htmlFor="ai-api-key"
                      help={
                        settings.hasApiKey
                          ? '已加密保存，留空则保持不变。'
                          : '密钥仅在本地加密存储，不会上传至第三方。'
                      }
                    >
                      <Input
                        id="ai-api-key"
                        type="password"
                        mono
                        value={settings.apiKey ?? ''}
                        onChange={(e) => {
                          setDirty(true);
                          setSettings({ ...settings, apiKey: e.target.value });
                        }}
                        placeholder={settings.hasApiKey ? '••••••••••••' : 'sk-...'}
                      />
                    </FormField>
                  )}
                </div>
              </div>
            )}

            {testResult && (
              <AlertBanner
                tone={testResult.ok ? 'success' : 'error'}
                title={testResult.ok ? '连接与判别测试通过' : '连接或判别测试失败'}
                description={testResult.message}
              />
            )}
          </CardBody>

          <CardFooter>
            <Button variant="secondary" loading={testing} onClick={handleTest}>
              {testing ? '测试判别样本中...' : '实测翻译与 Live/Studio 鉴别'}
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              {saving ? '保存中...' : '保存设置'}
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}
