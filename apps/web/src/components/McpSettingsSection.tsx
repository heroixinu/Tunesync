import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Plug,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import type { McpSettingsDto } from '@tunesync/shared';
import { api } from '../api';
import { useI18n } from '../lib/i18n';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  CardHeader,
  Pill,
  SegmentedControl,
  Switch,
} from './ui';

type ConfigMode = 'http' | 'stdio';

export function McpSettingsSection({
  onNotify,
}: {
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<McpSettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [configMode, setConfigMode] = useState<ConfigMode>('http');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getMcpSettings();
      setSettings(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleToggle = async (patch: { enabled?: boolean; readOnly?: boolean }) => {
    if (!settings) return;
    const wasNoToken = !settings.hasToken;
    setSaving(true);
    try {
      const updated = await api.updateMcpSettings(patch);
      setSettings(updated);
      // If first-time enable auto-generated a token, immediately rotate once? No, keep it clean:
      // if user wants plaintext token they can click Rotate Token, or if first enable generated one,
      // call rotateToken automatically when enabling from scratch so user can copy immediately!
      if (patch.enabled && wasNoToken && !updated.managedByEnv) {
        const rotated = await api.rotateMcpToken();
        setFreshToken(rotated.token);
        setSettings(rotated.settings);
      }
      onNotify(t('mcp.saved'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  };

  const handleRotateToken = async () => {
    if (settings?.hasToken && !window.confirm(t('mcp.rotateConfirm'))) {
      return;
    }
    setRotating(true);
    try {
      const res = await api.rotateMcpToken();
      setFreshToken(res.token);
      setSettings(res.settings);
      onNotify(t('mcp.tokenRotated'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRotating(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      onNotify('Clipboard unavailable', true);
    }
  };

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://127.0.0.1:3000';
  const endpointUrl = `${origin}${settings?.endpointPath ?? '/mcp'}`;
  const tokenPlaceholder = freshToken ?? '<YOUR_TUNESYNC_MCP_TOKEN>';

  const httpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        tunesync: {
          url: endpointUrl,
          headers: {
            Authorization: `Bearer ${tokenPlaceholder}`,
          },
        },
      },
    },
    null,
    2,
  );

  const stdioConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        tunesync: {
          command: 'node',
          args: ['/path/to/Tunesync/packages/mcp/dist/cli.js'],
          env: {
            TUNESYNC_URL: origin,
            TUNESYNC_MCP_TOKEN: tokenPlaceholder,
          },
        },
      },
    },
    null,
    2,
  );

  const activeSnippet = configMode === 'http' ? httpConfigSnippet : stdioConfigSnippet;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2 flex-wrap">
              <Plug className="size-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>{t('mcp.title')}</span>
              {settings && (
                <>
                  <Pill tone={settings.enabled ? 'success' : 'neutral'}>
                    {settings.enabled ? t('mcp.enabled') : t('mcp.disabled')}
                  </Pill>
                  <Pill tone={settings.readOnly ? 'warning' : 'info'}>
                    {settings.readOnly ? t('mcp.readOnly') : t('mcp.readWrite')}
                  </Pill>
                </>
              )}
            </span>
          }
          description={t('mcp.subtitle')}
          action={
            settings ? (
              <Pill tone="neutral" mono>
                {t('mcp.toolsSummary', { count: settings.toolCount })}
              </Pill>
            ) : undefined
          }
        />

        <CardBody className="space-y-5">
          {loading || !settings ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <RefreshCw className="size-4 animate-spin" />
              <span>{t('common.loading')}</span>
            </div>
          ) : (
            <>
              {settings.managedByEnv && (
                <AlertBanner tone="info">{t('mcp.managedByEnv')}</AlertBanner>
              )}

              {/* Enable & Read-Only Switches */}
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-4 p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-zinc-800">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100">
                      {t('mcp.enableLabel')}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                      {t('mcp.enableDesc', { endpoint: settings.endpointPath })}
                    </p>
                  </div>
                  <Switch
                    checked={settings.enabled}
                    disabled={saving}
                    onChange={(next) => void handleToggle({ enabled: next })}
                  />
                </div>

                <div className="flex items-start justify-between gap-4 p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-zinc-800">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100">
                      {t('mcp.readOnlyLabel')}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                      {t('mcp.readOnlyDesc')}
                    </p>
                  </div>
                  <Switch
                    checked={settings.readOnly}
                    disabled={saving}
                    onChange={(next) => void handleToggle({ readOnly: next })}
                  />
                </div>
              </div>

              {/* Endpoint & Token */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2">
                  <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                    {t('mcp.endpointUrl')}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <code className="text-xs font-mono text-slate-900 dark:text-zinc-100 truncate">
                      {endpointUrl}
                    </code>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => void copyText('endpoint', endpointUrl)}
                    >
                      {copiedKey === 'endpoint' ? (
                        <Check className="size-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                      {copiedKey === 'endpoint' ? t('mcp.copied') : t('mcp.copy')}
                    </Button>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2">
                  <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                    {t('mcp.bearerToken')}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <code className="text-xs font-mono text-slate-900 dark:text-zinc-100 truncate">
                      {freshToken ?? settings.tokenPreview ?? t('mcp.tokenNotGenerated')}
                    </code>
                    <div className="flex items-center gap-1 shrink-0">
                      {freshToken && (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => void copyText('token', freshToken)}
                        >
                          {copiedKey === 'token' ? (
                            <Check className="size-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                          {copiedKey === 'token' ? t('mcp.copied') : t('mcp.copy')}
                        </Button>
                      )}
                      {!settings.managedByEnv && (
                        <Button
                          variant="secondary"
                          size="xs"
                          loading={rotating}
                          onClick={() => void handleRotateToken()}
                        >
                          <KeyRound className="size-3" />
                          {settings.hasToken ? t('mcp.rotateToken') : t('mcp.generateToken')}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {freshToken && (
                <AlertBanner tone="warning" title={t('mcp.newTokenBannerTitle')}>
                  <p className="text-xs">{t('mcp.newTokenBannerDesc')}</p>
                </AlertBanner>
              )}
            </>
          )}
        </CardBody>
      </Card>

      {/* Client Config Generator */}
      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <Terminal className="size-4 text-slate-600 dark:text-zinc-400" aria-hidden="true" />
              <span>{t('mcp.clientConfigTitle')}</span>
            </span>
          }
          description={t('mcp.clientConfigDesc')}
          action={
            <SegmentedControl<ConfigMode>
              value={configMode}
              onChange={setConfigMode}
              options={[
                { value: 'http', label: t('mcp.modeHttp') },
                { value: 'stdio', label: t('mcp.modeStdio') },
              ]}
            />
          }
        />
        <CardBody className="space-y-3">
          {configMode === 'stdio' && (
            <p className="text-xs text-slate-500 dark:text-zinc-400">{t('mcp.stdioHint')}</p>
          )}
          <div className="relative rounded-xl bg-slate-950 text-slate-100 border border-slate-800 overflow-hidden">
            <div className="absolute top-2.5 right-2.5">
              <Button
                variant="secondary"
                size="xs"
                onClick={() => void copyText('snippet', activeSnippet)}
              >
                {copiedKey === 'snippet' ? (
                  <Check className="size-3.5 text-emerald-600" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                {copiedKey === 'snippet' ? t('mcp.copied') : t('mcp.copy')}
              </Button>
            </div>
            <pre className="p-4 pr-24 text-xs font-mono leading-relaxed overflow-x-auto">
              <code>{activeSnippet}</code>
            </pre>
          </div>
        </CardBody>
      </Card>

      {/* Capabilities & Security Guardrails */}
      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>{t('mcp.capabilitiesTitle')}</span>
            </span>
          }
        />
        <CardBody className="space-y-2.5 text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
          <ul className="space-y-1.5 list-disc pl-4">
            <li>{t('mcp.cap1')}</li>
            <li>{t('mcp.cap2')}</li>
            <li>{t('mcp.cap3')}</li>
            <li>{t('mcp.cap4')}</li>
          </ul>
          <AlertBanner tone="info">{t('mcp.securityNote')}</AlertBanner>
        </CardBody>
      </Card>
    </div>
  );
}
