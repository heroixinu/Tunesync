import { useState } from 'react';
import {
  ExternalLink,
  HardDrive,
  KeyRound,
  Pencil,
  RefreshCw,
  RotateCcw,
  Server,
  Trash2,
  Users,
} from 'lucide-react';
import { isLocalMediaPlatform, type Platform, type PlatformAccountDto } from '@tunesync/shared';
import { api, type UpdateAccountCredentialsPayload } from '../api';
import { HealthBadge, PLATFORM_LABELS, PlatformBadge } from '../components/Badges';
import { PlatformLogo } from '../components/PlatformLogos';
import {
  CopyChip,
  DeezerArlCookieMockup,
  DeezerPlaylistMockup,
  DeezerTokenGuideMockup,
  DevToolsMockup,
  ModeCard,
  NetEasePlaylistMockup,
  QQPlaylistMockup,
  SpotifyCurlMockup,
  SpotifyDashboardMockup,
  StepWizard,
  TidalDashboardMockup,
  YouTubeMusicPlaylistMockup,
  type WizardStep,
} from '../components/AuthStepGuide';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  FormField,
  Input,
  Modal,
  PageHeader,
  Pill,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
  cn,
} from '../components/ui';

interface Props {
  accounts: PlatformAccountDto[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

const SPOTIFY_CALLBACK_URI = 'http://127.0.0.1:3000/api/auth/spotify/callback';
const TIDAL_CALLBACK_URI =
  typeof window !== 'undefined'
    ? `${window.location.origin}/api/auth/tidal/callback`
    : 'http://127.0.0.1:3000/api/auth/tidal/callback';

const TIDAL_COUNTRY_OPTIONS = [
  { value: 'US', label: 'US (美国)' },
  { value: 'GB', label: 'GB (英国)' },
  { value: 'JP', label: 'JP (日本)' },
  { value: 'HK', label: 'HK (香港)' },
  { value: 'TW', label: 'TW (台湾)' },
  { value: 'DE', label: 'DE (德国)' },
  { value: 'FR', label: 'FR (法国)' },
  { value: 'CA', label: 'CA (加拿大)' },
  { value: 'AU', label: 'AU (澳大利亚)' },
  { value: 'SG', label: 'SG (新加坡)' },
];

const ONLINE_PLATFORM_CATALOG: Array<{
  id: Platform;
  label: string;
  authSummary: string;
}> = [
  { id: 'spotify', label: 'Spotify', authSummary: 'OAuth 授权' },
  { id: 'qqmusic', label: 'QQ 音乐', authSummary: '公开 · Cookie' },
  { id: 'netease', label: '网易云音乐', authSummary: '公开 · Cookie' },
  { id: 'apple_music', label: 'Apple Music', authSummary: 'Web Token' },
  { id: 'youtube_music', label: 'YouTube Music', authSummary: '公开 · Cookie / cURL' },
  { id: 'tidal', label: 'Tidal', authSummary: 'Token · OAuth 2.0' },
  { id: 'deezer', label: 'Deezer', authSummary: 'Token · 公开只读' },
  { id: 'qobuz', label: 'Qobuz', authSummary: 'Token · 邮箱登录' },
];

const LOCAL_PLATFORM_CATALOG: Array<{
  id: Platform;
  label: string;
  authSummary: string;
}> = [
  { id: 'navidrome', label: 'Navidrome', authSummary: 'OpenSubsonic · 零限流' },
  { id: 'jellyfin', label: 'Jellyfin / Emby', authSummary: 'API Key · 账号密码' },
  { id: 'plex', label: 'Plex', authSummary: 'X-Plex-Token · 零限流' },
];

const TOTAL_PLATFORM_COUNT = ONLINE_PLATFORM_CATALOG.length + LOCAL_PLATFORM_CATALOG.length;

export function AccountsPage({ accounts, onRefresh, onNotify }: Props) {
  const [activePlatform, setActivePlatform] = useState<Platform>('spotify');
  const [stepIndex, setStepIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [retryingAccountId, setRetryingAccountId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // QQ Music form
  const [qqName, setQqName] = useState('我的 QQ 音乐');
  const [qqMode, setQqMode] = useState<'public_only' | 'cookie'>('public_only');
  const [qqCookie, setQqCookie] = useState('');
  const [qqUin, setQqUin] = useState('');

  // NetEase Cloud Music form
  const [neName, setNeName] = useState('我的网易云音乐');
  const [neMode, setNeMode] = useState<'public_only' | 'cookie'>('public_only');
  const [neCookie, setNeCookie] = useState('');
  const [neUserId, setNeUserId] = useState('');

  // Apple Music Web Token form
  const [amName, setAmName] = useState('我的 Apple Music');
  const [amDevToken, setAmDevToken] = useState('');
  const [amUserToken, setAmUserToken] = useState('');
  const [amStorefront, setAmStorefront] = useState('us');
  const [amLocale, setAmLocale] = useState('zh-Hans-CN');

  // YouTube Music form
  const [ytmName, setYtmName] = useState('我的 YouTube Music');
  const [ytmMode, setYtmMode] = useState<'public_only' | 'cookie'>('cookie');
  const [ytmCookieOrCurl, setYtmCookieOrCurl] = useState('');
  const [ytmAuthUser, setYtmAuthUser] = useState('0');
  const [ytmRegion, setYtmRegion] = useState('US');

  // Spotify form
  const [spName, setSpName] = useState('我的 Spotify');
  const [spClientId, setSpClientId] = useState('');
  const [spEnableWebAccel, setSpEnableWebAccel] = useState(false);
  const [spWebSearchToken, setSpWebSearchToken] = useState('');

  // Tidal form
  const [tdName, setTdName] = useState('我的 Tidal');
  const [tdMode, setTdMode] = useState<'token' | 'oauth'>('token');
  const [tdAccessToken, setTdAccessToken] = useState('');
  const [tdRefreshToken, setTdRefreshToken] = useState('');
  const [tdClientId, setTdClientId] = useState('');
  const [tdCountryCode, setTdCountryCode] = useState('US');

  // Deezer form
  const [dzName, setDzName] = useState('我的 Deezer');
  const [dzMode, setDzMode] = useState<'arl' | 'public_only' | 'token'>('arl');
  const [dzArl, setDzArl] = useState('');
  const [dzAccessToken, setDzAccessToken] = useState('');

  // Qobuz form
  const [qbName, setQbName] = useState('我的 Qobuz');
  const [qbMode, setQbMode] = useState<'token' | 'login'>('token');
  const [qbAppId, setQbAppId] = useState('');
  const [qbUserAuthToken, setQbUserAuthToken] = useState('');
  const [qbEmail, setQbEmail] = useState('');
  const [qbPassword, setQbPassword] = useState('');

  // Navidrome / OpenSubsonic form
  const [ndName, setNdName] = useState('我的 Navidrome');
  const [ndServerUrl, setNdServerUrl] = useState('');
  const [ndUsername, setNdUsername] = useState('');
  const [ndPassword, setNdPassword] = useState('');
  const [ndLegacyAuth, setNdLegacyAuth] = useState(false);

  // Jellyfin / Emby form
  const [jfName, setJfName] = useState('我的 Jellyfin');
  const [jfServerUrl, setJfServerUrl] = useState('');
  const [jfAuthMode, setJfAuthMode] = useState<'api_key' | 'password'>('api_key');
  const [jfApiKey, setJfApiKey] = useState('');
  const [jfUserId, setJfUserId] = useState('');
  const [jfUsername, setJfUsername] = useState('');
  const [jfPassword, setJfPassword] = useState('');

  // Plex form
  const [pxName, setPxName] = useState('我的 Plex');
  const [pxServerUrl, setPxServerUrl] = useState('');
  const [pxToken, setPxToken] = useState('');
  const [pxMusicSectionId, setPxMusicSectionId] = useState('');

  // Modal for updating Spotify Web Search Token on an existing account
  const [webTokenModalAcc, setWebTokenModalAcc] = useState<PlatformAccountDto | null>(null);
  const [modalStep, setModalStep] = useState(0);
  const [modalWebToken, setModalWebToken] = useState('');
  const [savingWebToken, setSavingWebToken] = useState(false);

  // Modal for in-place credential / displayName update on any existing account
  const [editModalAcc, setEditModalAcc] = useState<PlatformAccountDto | null>(null);
  const [editName, setEditName] = useState('');
  const [editMode, setEditMode] = useState<'public_only' | 'cookie'>('cookie');
  const [editCookie, setEditCookie] = useState('');
  const [editExtraId, setEditExtraId] = useState('');
  const [editRegion, setEditRegion] = useState('US');
  const [editLocale, setEditLocale] = useState('zh-Hans-CN');
  const [editDevToken, setEditDevToken] = useState('');
  const [editUserToken, setEditUserToken] = useState('');
  const [editClientId, setEditClientId] = useState('');
  const [editServerUrl, setEditServerUrl] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editUseLegacyAuth, setEditUseLegacyAuth] = useState(false);
  const [editUseLegacyAuthDirty, setEditUseLegacyAuthDirty] = useState(false);
  const [editJellyfinAuthMode, setEditJellyfinAuthMode] = useState<'api_key' | 'password'>(
    'api_key',
  );
  const [editApiKey, setEditApiKey] = useState('');
  const [editToken, setEditToken] = useState('');
  const [editMusicSectionId, setEditMusicSectionId] = useState('');
  const [editAccessToken, setEditAccessToken] = useState('');
  const [editRefreshToken, setEditRefreshToken] = useState('');
  const [editCountryCode, setEditCountryCode] = useState('US');
  const [editDeezerMode, setEditDeezerMode] = useState<'arl' | 'public_only' | 'token'>('arl');
  const [editArl, setEditArl] = useState('');
  const [editQobuzMode, setEditQobuzMode] = useState<'token' | 'login'>('token');
  const [editAppId, setEditAppId] = useState('');
  const [editUserAuthToken, setEditUserAuthToken] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const openEditModal = (acc: PlatformAccountDto) => {
    setEditModalAcc(acc);
    setEditName(acc.displayName);
    setEditMode(acc.authMode === 'public_only' ? 'public_only' : 'cookie');
    setEditCookie('');
    setEditExtraId(acc.platform === 'youtube_music' ? '0' : '');
    setEditRegion(
      acc.platform === 'apple_music'
        ? (acc.storefront || 'cn').toLowerCase()
        : (acc.storefront || 'US').toUpperCase(),
    );
    setEditLocale('zh-Hans-CN');
    setEditDevToken('');
    setEditUserToken('');
    setEditClientId('');
    setEditServerUrl(acc.serverUrl ?? '');
    setEditUsername('');
    setEditPassword('');
    setEditUseLegacyAuth(acc.authMode.toLowerCase().includes('legacy'));
    setEditUseLegacyAuthDirty(false);
    setEditJellyfinAuthMode(
      acc.authMode === 'user_password' || acc.authMode === 'password' ? 'password' : 'api_key',
    );
    setEditApiKey('');
    setEditToken('');
    setEditMusicSectionId('');
    setEditAccessToken('');
    setEditRefreshToken('');
    setEditCountryCode((acc.storefront || 'US').toUpperCase());
    setEditDeezerMode(
      acc.authMode === 'public_only'
        ? 'public_only'
        : acc.authMode === 'token'
          ? 'token'
          : 'arl',
    );
    setEditArl('');
    setEditQobuzMode('token');
    setEditAppId('');
    setEditUserAuthToken('');
    setEditEmail('');
  };

  const handleSaveAccountEdit = async () => {
    if (!editModalAcc) return;
    setSavingEdit(true);
    try {
      const payload: UpdateAccountCredentialsPayload = {
        displayName: editName.trim() || editModalAcc.displayName,
      };
      if (editModalAcc.platform === 'qqmusic') {
        payload.mode = editMode;
        if (editMode === 'cookie' && editCookie.trim()) payload.cookie = editCookie.trim();
        if (editMode === 'cookie' && editExtraId.trim()) payload.uin = editExtraId.trim();
      } else if (editModalAcc.platform === 'netease') {
        payload.mode = editMode;
        if (editMode === 'cookie' && editCookie.trim()) payload.cookie = editCookie.trim();
        if (editMode === 'cookie' && editExtraId.trim()) payload.userId = editExtraId.trim();
      } else if (editModalAcc.platform === 'youtube_music') {
        payload.mode = editMode;
        payload.region = editRegion;
        if (editMode === 'cookie' && editCookie.trim()) payload.cookieOrCurl = editCookie.trim();
        if (editMode === 'cookie' && editExtraId.trim()) payload.authUser = editExtraId.trim();
      } else if (editModalAcc.platform === 'apple_music') {
        payload.storefront = editRegion.toLowerCase();
        payload.preferredLocale = editLocale;
        if (editDevToken.trim()) payload.developerToken = editDevToken.trim();
        if (editUserToken.trim()) payload.mediaUserToken = editUserToken.trim();
      } else if (editModalAcc.platform === 'spotify') {
        if (editClientId.trim()) payload.clientId = editClientId.trim();
      } else if (editModalAcc.platform === 'navidrome') {
        if (editServerUrl.trim()) payload.serverUrl = editServerUrl.trim();
        if (editUsername.trim()) payload.username = editUsername.trim();
        if (editPassword) payload.password = editPassword;
        if (editUseLegacyAuthDirty) payload.useLegacyAuth = editUseLegacyAuth;
      } else if (editModalAcc.platform === 'jellyfin') {
        if (editServerUrl.trim()) payload.serverUrl = editServerUrl.trim();
        if (editJellyfinAuthMode === 'api_key') {
          if (editApiKey.trim()) payload.apiKey = editApiKey.trim();
          if (editExtraId.trim()) payload.userId = editExtraId.trim();
        } else {
          if (editUsername.trim()) payload.username = editUsername.trim();
          if (editPassword) payload.password = editPassword;
        }
      } else if (editModalAcc.platform === 'plex') {
        if (editServerUrl.trim()) payload.serverUrl = editServerUrl.trim();
        if (editToken.trim()) payload.token = editToken.trim();
        if (editMusicSectionId.trim()) payload.musicSectionId = editMusicSectionId.trim();
      } else if (editModalAcc.platform === 'tidal') {
        payload.countryCode = editCountryCode.toUpperCase();
        if (editAccessToken.trim()) payload.accessToken = editAccessToken.trim();
        if (editRefreshToken.trim()) payload.refreshToken = editRefreshToken.trim();
        if (editClientId.trim()) payload.clientId = editClientId.trim();
      } else if (editModalAcc.platform === 'deezer') {
        payload.mode = editDeezerMode;
        if (editDeezerMode === 'arl' && editArl.trim()) {
          payload.arl = editArl.trim();
        } else if (editDeezerMode === 'token' && editAccessToken.trim()) {
          payload.accessToken = editAccessToken.trim();
        }
      } else if (editModalAcc.platform === 'qobuz') {
        if (editAppId.trim()) payload.appId = editAppId.trim();
        if (editQobuzMode === 'token') {
          if (editUserAuthToken.trim()) {
            payload.mode = 'token';
            payload.userAuthToken = editUserAuthToken.trim();
          }
        } else if (editEmail.trim() && editPassword) {
          payload.mode = 'login';
          payload.email = editEmail.trim();
          payload.password = editPassword;
        }
      }

      const updated = await api.updateAccountCredentials(editModalAcc.id, payload);
      setEditModalAcc(null);
      await onRefresh();
      const healthy = updated.healthStatus === 'ACTIVE';
      onNotify(
        `已更新「${updated.displayName}」：${updated.healthMessage ?? updated.healthStatus}`,
        !healthy,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingEdit(false);
    }
  };

  const switchPlatform = (next: Platform) => {
    setActivePlatform(next);
    setStepIndex(0);
  };

  const handleAddQQ = async () => {
    setSubmitting(true);
    try {
      await api.createQQAccount({
        displayName: qqName.trim() || '我的 QQ 音乐',
        mode: qqMode,
        cookie: qqMode === 'cookie' ? qqCookie : undefined,
        uin: qqMode === 'cookie' ? qqUin : undefined,
      });
      setQqCookie('');
      setStepIndex(0);
      await onRefresh();
      onNotify('QQ 音乐账号已添加并完成校验');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddNetEase = async () => {
    setSubmitting(true);
    try {
      await api.createNetEaseAccount({
        displayName: neName.trim() || '我的网易云音乐',
        mode: neMode,
        cookie: neMode === 'cookie' ? neCookie : undefined,
        userId: neMode === 'cookie' ? neUserId : undefined,
      });
      setNeCookie('');
      setStepIndex(0);
      await onRefresh();
      onNotify('网易云音乐账号已添加并完成校验');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddAM = async () => {
    setSubmitting(true);
    try {
      await api.createAppleMusicAccount({
        displayName: amName.trim() || '我的 Apple Music',
        authMode: 'web_token',
        developerToken: amDevToken,
        mediaUserToken: amUserToken,
        storefront: amStorefront,
        preferredLocale: amLocale,
      });
      setAmDevToken('');
      setAmUserToken('');
      setStepIndex(0);
      await onRefresh();
      onNotify('Apple Music 账号已添加并完成 Storefront 校验');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddYouTubeMusic = async () => {
    setSubmitting(true);
    try {
      await api.createYouTubeMusicAccount({
        displayName: ytmName.trim() || '我的 YouTube Music',
        mode: ytmMode,
        cookieOrCurl: ytmMode === 'cookie' ? ytmCookieOrCurl : undefined,
        authUser: ytmMode === 'cookie' ? ytmAuthUser.trim() || '0' : undefined,
        region: ytmRegion,
        language: 'zh-CN',
      });
      setYtmCookieOrCurl('');
      setStepIndex(0);
      await onRefresh();
      onNotify('YouTube Music 账号已添加并完成校验');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddSpotify = async () => {
    setSubmitting(true);
    try {
      const { authUrl } = await api.createSpotifyAccount({
        displayName: spName.trim() || '我的 Spotify',
        clientId: spClientId,
        webSearchToken: spEnableWebAccel ? spWebSearchToken.trim() || undefined : undefined,
      });
      await onRefresh();
      window.location.href = authUrl;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
      setSubmitting(false);
    }
  };

  const handleAddNavidrome = async () => {
    setSubmitting(true);
    try {
      const created = await api.connectNavidrome({
        displayName: ndName.trim() || undefined,
        serverUrl: ndServerUrl.trim(),
        username: ndUsername.trim(),
        password: ndPassword,
        useLegacyAuth: ndLegacyAuth,
      });
      setNdPassword('');
      await onRefresh();
      onNotify(
        `Navidrome「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddJellyfin = async () => {
    setSubmitting(true);
    try {
      const created = await api.connectJellyfin({
        displayName: jfName.trim() || undefined,
        serverUrl: jfServerUrl.trim(),
        apiKey: jfAuthMode === 'api_key' ? jfApiKey.trim() : undefined,
        userId: jfAuthMode === 'api_key' && jfUserId.trim() ? jfUserId.trim() : undefined,
        username: jfAuthMode === 'password' ? jfUsername.trim() : undefined,
        password: jfAuthMode === 'password' ? jfPassword : undefined,
      });
      setJfApiKey('');
      setJfPassword('');
      await onRefresh();
      onNotify(
        `Jellyfin「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddPlex = async () => {
    setSubmitting(true);
    try {
      const created = await api.connectPlex({
        displayName: pxName.trim() || undefined,
        serverUrl: pxServerUrl.trim(),
        token: pxToken.trim(),
        musicSectionId: pxMusicSectionId.trim() || undefined,
      });
      setPxToken('');
      await onRefresh();
      onNotify(
        `Plex「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddTidal = async () => {
    setSubmitting(true);
    try {
      const res = await api.connectTidal({
        displayName: tdName.trim() || undefined,
        mode: tdMode,
        accessToken: tdMode === 'token' ? tdAccessToken.trim() : undefined,
        refreshToken:
          tdMode === 'token' && tdRefreshToken.trim() ? tdRefreshToken.trim() : undefined,
        clientId: tdMode === 'oauth' ? tdClientId.trim() : undefined,
        redirectUri: tdMode === 'oauth' ? TIDAL_CALLBACK_URI : undefined,
        countryCode: tdCountryCode,
      });
      if ('authUrl' in res && res.authUrl) {
        await onRefresh();
        window.location.href = res.authUrl;
        return;
      }
      const created = 'account' in res ? res.account : res;
      setTdAccessToken('');
      setTdRefreshToken('');
      setStepIndex(0);
      await onRefresh();
      onNotify(
        `Tidal「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
      );
      setSubmitting(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
      setSubmitting(false);
    }
  };

  const handleAddDeezer = async () => {
    setSubmitting(true);
    try {
      const created = await api.connectDeezer({
        displayName: dzName.trim() || undefined,
        mode: dzMode,
        arl: dzMode === 'arl' ? dzArl.trim() : undefined,
        accessToken: dzMode === 'token' ? dzAccessToken.trim() : undefined,
      });
      setDzArl('');
      setDzAccessToken('');
      setStepIndex(0);
      await onRefresh();
      onNotify(
        `Deezer「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddQobuz = async () => {
    setSubmitting(true);
    try {
      const created = await api.connectQobuz({
        displayName: qbName.trim() || undefined,
        mode: qbMode,
        appId: qbAppId.trim(),
        userAuthToken: qbMode === 'token' ? qbUserAuthToken.trim() : undefined,
        email: qbMode === 'login' ? qbEmail.trim() : undefined,
        password: qbMode === 'login' ? qbPassword : undefined,
      });
      setQbUserAuthToken('');
      setQbPassword('');
      setStepIndex(0);
      await onRefresh();
      onNotify(
        `Qobuz「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryAccountNotFound = async (acc: PlatformAccountDto) => {
    setRetryingAccountId(acc.id);
    try {
      const res = await api.retryAccountNotFound(acc.id, { triggerLibraryScan: true });
      await onRefresh();
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRetryingAccountId(null);
    }
  };

  const handleSaveModalWebToken = async (tokenValue: string) => {
    if (!webTokenModalAcc) return;
    setSavingWebToken(true);
    try {
      const res = await api.updateSpotifyWebToken(webTokenModalAcc.id, tokenValue);
      await onRefresh();
      onNotify(res.message, !res.valid);
      if (res.valid) {
        setWebTokenModalAcc(null);
        setModalWebToken('');
        setModalStep(0);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingWebToken(false);
    }
  };

  const handleReauthSpotify = async (id: string) => {
    try {
      const { authUrl } = await api.getSpotifyAuthUrl(id);
      window.location.href = authUrl;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleReauthTidal = async (id: string) => {
    try {
      const { authUrl } = await api.getTidalAuthUrl(id, TIDAL_CALLBACK_URI);
      window.location.href = authUrl;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleCheck = async (id: string) => {
    setCheckingId(id);
    try {
      const updated = await api.checkAccount(id);
      await onRefresh();
      onNotify(`${updated.displayName}：${updated.healthMessage ?? updated.healthStatus}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCheckingId(null);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`确定删除账号「${name}」及其关联同步规则？`)) return;
    setDeletingId(id);
    try {
      await api.deleteAccount(id);
      await onRefresh();
      onNotify(`已删除账号 ${name}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDeletingId(null);
    }
  };

  // ==================== BUILD STEPS PER PLATFORM ====================
  const spotifySteps: WizardStep[] = [
    {
      key: 'sp-mode',
      shortTitle: '选择模式',
      title: '选择 Spotify 搜歌策略',
      subtitle: '写入歌单统一使用官方 OAuth（100 首仅耗 1 次配额），搜歌可在两种模式间自由切换。',
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title="标准省配额模式"
            tag="日常推荐"
            selected={!spEnableWebAccel}
            onClick={() => setSpEnableWebAccel(false)}
            bullets={[
              { label: '适用', text: '日常增量同步（每天新增几首）' },
              { label: '原理', text: 'Deezer/iTunes 免费预匹配 + 本地缓存' },
              { label: '维护', text: 'OAuth 自动续期，配好后零维护' },
            ]}
          />
          <ModeCard
            title="网页搜索加速"
            tag="大歌单迁移"
            selected={spEnableWebAccel}
            onClick={() => setSpEnableWebAccel(true)}
            bullets={[
              { label: '适用', text: '首次一次性迁移几十～几百首存量' },
              { label: '原理', text: '搜歌走网页配额池（0 Dev Mode 消耗）' },
              { label: '有效期', text: '约 1 小时，过期自动回退标准模式' },
            ]}
          />
        </div>
      ),
    },
    {
      key: 'sp-dashboard',
      shortTitle: '创建 App',
      title: '在 Spotify 后台创建个人 App',
      subtitle: '打开开发者后台新建 App，勾选 Web API，并把下方本地回调地址添加到 Redirect URIs。',
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://developer.spotify.com/dashboard"
              target="_blank"
              rel="noreferrer"
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
            >
              打开 Spotify Dashboard ↗
            </a>
            <span>· 回调地址：</span>
            <CopyChip value={SPOTIFY_CALLBACK_URI} />
          </div>
          <SpotifyDashboardMockup redirectUri={SPOTIFY_CALLBACK_URI} />
        </div>
      ),
    },
    ...(spEnableWebAccel
      ? [
          {
            key: 'sp-web-token',
            shortTitle: '搜索 cURL',
            title: '从 Spotify 网页版复制任意 query 请求（Copy as cURL）',
            subtitle:
              '打开 open.spotify.com 登录后，在 F12 Network 筛选 pathfinder，右键任意一条 query 请求（如 accountAttributes）选 Copy as cURL 粘贴即可。',
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://open.spotify.com/search"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    打开 open.spotify.com/search ↗
                  </a>
                  <span>· 筛选：</span>
                  <CopyChip value="pathfinder" />
                </div>
                <SpotifyCurlMockup />
                <FormField
                  label="粘贴 Copy as cURL 整段内容（可留空稍后补）"
                  htmlFor="sp-web-token"
                  help="系统自动提取 Authorization、client-token 与 searchDesktop 查询哈希，仅用于加速搜歌。"
                >
                  <Textarea
                    id="sp-web-token"
                    mono
                    rows={3}
                    value={spWebSearchToken}
                    onChange={(e) => setSpWebSearchToken(e.target.value)}
                    placeholder="curl 'https://api-partner.spotify.com/pathfinder/v2/query' -H 'authorization: Bearer ...' --data-raw '{...}'"
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : []),
    {
      key: 'sp-finish',
      shortTitle: '填写并授权',
      title: '填写 Client ID 并跳转授权',
      subtitle: '只需 32 位 Client ID（无需 Client Secret），点击按钮后在 Spotify 页面同意授权即可。',
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="账号备注名" htmlFor="sp-name">
            <Input
              id="sp-name"
              value={spName}
              onChange={(e) => setSpName(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Spotify App Client ID" htmlFor="sp-client-id">
            <Input
              id="sp-client-id"
              mono
              value={spClientId}
              onChange={(e) => setSpClientId(e.target.value)}
              required
              placeholder="粘贴 32 位 Client ID"
            />
          </FormField>
        </div>
      ),
    },
  ];

  const qqSteps: WizardStep[] = [
    {
      key: 'qq-mode',
      shortTitle: '选择模式',
      title: '选择 QQ 音乐接入方式',
      subtitle: '只读取公开歌单选左侧免登模式；需要读私密歌单或“我喜欢”选右侧 Cookie 模式。',
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title="公开歌单模式"
            tag="免登推荐"
            selected={qqMode === 'public_only'}
            onClick={() => setQqMode('public_only')}
            bullets={[
              { label: '适用', text: '读取 QQ 公开歌单同步到其他平台' },
              { label: '优势', text: '免登录、永不过期、极低风控' },
              { label: '限制', text: '仅读公开歌单，不支持反向写入' },
            ]}
          />
          <ModeCard
            title="Cookie 登录模式"
            tag="完整读写"
            selected={qqMode === 'cookie'}
            onClick={() => setQqMode('cookie')}
            bullets={[
              { label: '适用', text: '读私密歌单、“我喜欢”或写回 QQ' },
              { label: '优势', text: '自动拉取全部自建歌单下拉列表' },
              { label: '有效期', text: '约数周有效，失效后重新粘贴即可' },
            ]}
          />
        </div>
      ),
    },
    ...(qqMode === 'public_only'
      ? [
          {
            key: 'qq-pub-finish',
            shortTitle: '保存账号',
            title: '保存公开歌单账号',
            subtitle: '保存后前往「同步规则」，直接粘贴 QQ 音乐公开歌单链接即可。',
            body: (
              <div className="space-y-4">
                <QQPlaylistMockup />
                <FormField label="账号备注名" htmlFor="qq-name-pub">
                  <Input
                    id="qq-name-pub"
                    value={qqName}
                    onChange={(e) => setQqName(e.target.value)}
                    required
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : [
          {
            key: 'qq-cookie-guide',
            shortTitle: '获取 Cookie',
            title: '从 QQ 音乐网页端复制 Cookie',
            subtitle: '登录 y.qq.com 后按 F12 打开 Network，刷新页面并复制任意请求的 Cookie。',
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://y.qq.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    打开 y.qq.com ↗
                  </a>
                  <span>· 筛选：</span>
                  <CopyChip value="y.qq.com" />
                </div>
                <DevToolsMockup
                  siteUrl="https://y.qq.com/n/ryqq/profile"
                  filterKeyword="y.qq.com"
                  requestName="musicu.fcg"
                  headers={[
                    {
                      name: 'Cookie',
                      preview: 'uin=o123456789; qm_keyst=Q_H_L_...; qqmusic_key=...',
                    },
                  ]}
                />
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'qq-cookie-finish',
            shortTitle: '粘贴并校验',
            title: '粘贴 Cookie 并校验登录态',
            subtitle: '系统会自动解析 uin 并检测可读取的自建歌单数量。',
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="账号备注名" htmlFor="qq-name">
                    <Input
                      id="qq-name"
                      value={qqName}
                      onChange={(e) => setQqName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label="QQ 号 / uin（可选）" htmlFor="qq-uin">
                    <Input
                      id="qq-uin"
                      mono
                      value={qqUin}
                      onChange={(e) => setQqUin(e.target.value)}
                      placeholder="留空自动从 Cookie 解析"
                    />
                  </FormField>
                </div>
                <FormField label="完整 Cookie" htmlFor="qq-cookie">
                  <Textarea
                    id="qq-cookie"
                    mono
                    rows={3}
                    value={qqCookie}
                    onChange={(e) => setQqCookie(e.target.value)}
                    required
                    placeholder="uin=...; qm_keyst=...;"
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]),
  ];

  const neteaseSteps: WizardStep[] = [
    {
      key: 'ne-mode',
      shortTitle: '选择模式',
      title: '选择网易云音乐接入方式',
      subtitle:
        '仅读取公开歌单选左侧免登模式；需要读私密歌单、“我喜欢的音乐”或支持镜像/双向写回选右侧 Cookie 模式。',
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title="公开歌单模式"
            tag="免登推荐"
            selected={neMode === 'public_only'}
            onClick={() => setNeMode('public_only')}
            bullets={[
              { label: '适用', text: '读取网易云公开歌单同步到其他平台' },
              { label: '优势', text: '免登录、永不过期、零账号风险' },
              { label: '限制', text: '仅读公开歌单，不支持反向写入' },
            ]}
          />
          <ModeCard
            title="Cookie 登录模式"
            tag="完整读写"
            selected={neMode === 'cookie'}
            onClick={() => setNeMode('cookie')}
            bullets={[
              { label: '适用', text: '读私密歌单、“我喜欢的音乐”及双向写入' },
              { label: '优势', text: '自动拉取全部自建/收藏歌单并支持增删曲' },
              { label: '有效期', text: 'MUSIC_U 通常较久有效，失效后重新粘贴即可' },
            ]}
          />
        </div>
      ),
    },
    ...(neMode === 'public_only'
      ? [
          {
            key: 'ne-pub-finish',
            shortTitle: '保存账号',
            title: '保存网易云公开歌单账号',
            subtitle: '保存后前往「同步规则」，直接粘贴网易云音乐公开歌单链接或数字 ID 即可。',
            body: (
              <div className="space-y-4">
                <NetEasePlaylistMockup />
                <FormField label="账号备注名" htmlFor="ne-name-pub">
                  <Input
                    id="ne-name-pub"
                    value={neName}
                    onChange={(e) => setNeName(e.target.value)}
                    required
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : [
          {
            key: 'ne-cookie-guide',
            shortTitle: '获取 Cookie',
            title: '从网易云音乐网页端复制 Cookie',
            subtitle:
              '登录 music.163.com 后按 F12 打开 Network，刷新页面并复制任意请求的完整 Cookie（需包含 MUSIC_U）。',
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://music.163.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    打开 music.163.com ↗
                  </a>
                  <span>· 筛选：</span>
                  <CopyChip value="weapi" />
                </div>
                <DevToolsMockup
                  siteUrl="https://music.163.com/#/my/"
                  filterKeyword="weapi"
                  requestName="user/playlist?csrf_token=..."
                  headers={[
                    {
                      name: 'Cookie',
                      preview: 'MUSIC_U=00A1B2C3...; __csrf=9f8e7d6c...;',
                    },
                  ]}
                />
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'ne-cookie-finish',
            shortTitle: '粘贴并校验',
            title: '粘贴 Cookie 并校验登录态',
            subtitle: '系统会自动调用账号接口解析 UID 与昵称，并解锁歌单下拉列表与写入权限。',
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="账号备注名" htmlFor="ne-name">
                    <Input
                      id="ne-name"
                      value={neName}
                      onChange={(e) => setNeName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label="用户 UID（可选）" htmlFor="ne-uid">
                    <Input
                      id="ne-uid"
                      mono
                      value={neUserId}
                      onChange={(e) => setNeUserId(e.target.value)}
                      placeholder="留空自动从登录态解析"
                    />
                  </FormField>
                </div>
                <FormField
                  label="完整 Cookie（需包含 MUSIC_U）"
                  htmlFor="ne-cookie"
                  help="推荐连同 __csrf 一起复制，用于稳定写入与删除歌单曲目。"
                >
                  <Textarea
                    id="ne-cookie"
                    mono
                    rows={3}
                    value={neCookie}
                    onChange={(e) => setNeCookie(e.target.value)}
                    required
                    placeholder="MUSIC_U=...; __csrf=...;"
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]),
  ];

  const appleSteps: WizardStep[] = [
    {
      key: 'am-mode',
      shortTitle: '了解模式',
      title: 'Apple Music 浏览器 Web Token 模式',
      subtitle: '无需 $99 Apple 开发者账号，直接通过浏览器 Token 读写你的个人云端歌单。',
      body: (
        <ModeCard
          title="浏览器 Web Token（国区 / 美区 / 港区 / 日区通用）"
          tag="个人自托管推荐"
          selected
          bullets={[
            { label: '适用', text: '任意区域 Apple Music 账号读取与追加同步歌单' },
            { label: '优势', text: '支持 25 条批量 ISRC 检索与中文 l 参数跨区纠偏' },
            { label: '有效期', text: 'Token 通常数周至数月有效，失效时按步骤重新粘贴即可' },
          ]}
        />
      ),
    },
    {
      key: 'am-guide',
      shortTitle: '抓取 Token',
      title: '从 music.apple.com 复制两个请求头',
      subtitle: '登录网页版后按 F12 打开 Network，点击任意个人歌单，在同一条请求里复制下面两项。',
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://music.apple.com"
              target="_blank"
              rel="noreferrer"
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
            >
              打开 music.apple.com ↗
            </a>
            <span>· 筛选：</span>
            <CopyChip value="api.music.apple.com" />
          </div>
          <DevToolsMockup
            siteUrl="https://music.apple.com/library/playlists"
            filterKeyword="api.music.apple.com"
            requestName="playlists?limit=100"
            headers={[
              {
                name: 'Authorization',
                preview: 'Bearer eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCIs...',
              },
              {
                name: 'Media-User-Token',
                preview: 'Atza|IwEBIA...（部分浏览器显示 Music-User-Token）',
              },
            ]}
          />
        </div>
      ),
    },
    {
      key: 'am-finish',
      shortTitle: '粘贴并校验',
      title: '选择区域并粘贴 Token',
      subtitle: '海外区账号听华语歌建议保持优先语言为 zh-Hans-CN，以自动还原中文歌名。',
      body: (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="账号备注名" htmlFor="am-name">
              <Input
                id="am-name"
                value={amName}
                onChange={(e) => setAmName(e.target.value)}
                required
              />
            </FormField>
            <FormField label="账号区域 (Storefront)" htmlFor="am-storefront">
              <Select
                id="am-storefront"
                value={amStorefront}
                onChange={(e) => setAmStorefront(e.target.value)}
              >
                <option value="cn">cn (中国大陆)</option>
                <option value="us">us (美国)</option>
                <option value="hk">hk (香港)</option>
                <option value="tw">tw (台湾)</option>
                <option value="jp">jp (日本)</option>
                <option value="gb">gb (英国)</option>
              </Select>
            </FormField>
            <FormField label="优先语言 (l 参数)" htmlFor="am-locale">
              <Select
                id="am-locale"
                value={amLocale}
                onChange={(e) => setAmLocale(e.target.value)}
              >
                <option value="zh-Hans-CN">zh-Hans-CN (简中)</option>
                <option value="zh-Hant-TW">zh-Hant-TW (繁中)</option>
                <option value="en-US">en-US (英文)</option>
                <option value="ja-JP">ja-JP (日文)</option>
              </Select>
            </FormField>
          </div>
          <FormField label="Authorization Bearer Token" htmlFor="am-dev-token">
            <Textarea
              id="am-dev-token"
              mono
              rows={2}
              value={amDevToken}
              onChange={(e) => setAmDevToken(e.target.value)}
              required
              placeholder="Bearer eyJhbGciOiJFUzI1NiIs..."
            />
          </FormField>
          <FormField label="Media-User-Token / Music-User-Token" htmlFor="am-user-token">
            <Textarea
              id="am-user-token"
              mono
              rows={2}
              value={amUserToken}
              onChange={(e) => setAmUserToken(e.target.value)}
              required
              placeholder="Atza|..."
            />
          </FormField>
        </div>
      ),
    },
  ];

  // Modal steps for existing Spotify account Web Search Pathfinder cURL
  const youtubeMusicSteps: WizardStep[] = [
    {
      key: 'ytm-mode',
      shortTitle: '选择模式',
      title: '选择 YouTube Music 接入方式',
      subtitle:
        '无需申请 Google Cloud API（避开官方 Data API 每日 100 次搜歌配额限制），直连网页端 InnerTube 接口。',
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title="Cookie / cURL 登录模式"
            tag="完整读写"
            selected={ytmMode === 'cookie'}
            onClick={() => setYtmMode('cookie')}
            bullets={[
              { label: '适用', text: '读取自建/私密歌单、“喜欢的音乐”及双向增删曲' },
              { label: '优势', text: '自动计算 SAPISIDHASH 签名，零配额限制且支持新建歌单' },
              { label: '便捷', text: '直接粘贴浏览器 Copy as cURL 或 Cookie 请求头即可' },
            ]}
          />
          <ModeCard
            title="公开歌单模式"
            tag="免登只读"
            selected={ytmMode === 'public_only'}
            onClick={() => setYtmMode('public_only')}
            bullets={[
              { label: '适用', text: '读取任意公开 YouTube / YouTube Music 歌单同步到其他平台' },
              { label: '优势', text: '免登录、永不过期、零账号风险' },
              { label: '限制', text: '仅读公开歌单，不支持读取私密歌单或写入' },
            ]}
          />
        </div>
      ),
    },
    ...(ytmMode === 'public_only'
      ? [
          {
            key: 'ytm-pub-finish',
            shortTitle: '保存账号',
            title: '保存 YouTube Music 公开歌单账号',
            subtitle: '保存后前往「同步规则」，直接粘贴公开歌单链接或 list ID（PL...）即可。',
            body: (
              <div className="space-y-4">
                <YouTubeMusicPlaylistMockup />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="账号备注名" htmlFor="ytm-name-pub">
                    <Input
                      id="ytm-name-pub"
                      value={ytmName}
                      onChange={(e) => setYtmName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label="曲库地区（gl）" htmlFor="ytm-region-pub">
                    <Select
                      id="ytm-region-pub"
                      value={ytmRegion}
                      onChange={(e) => setYtmRegion(e.target.value)}
                    >
                      <option value="US">美国 (US)</option>
                      <option value="HK">香港 (HK)</option>
                      <option value="TW">台湾 (TW)</option>
                      <option value="JP">日本 (JP)</option>
                      <option value="SG">新加坡 (SG)</option>
                      <option value="GB">英国 (GB)</option>
                      <option value="KR">韩国 (KR)</option>
                    </Select>
                  </FormField>
                </div>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : [
          {
            key: 'ytm-cookie-guide',
            shortTitle: '复制 cURL / Cookie',
            title: '从 music.youtube.com 复制请求（Copy as cURL）或 Cookie',
            subtitle:
              '登录 music.youtube.com 后按 F12 打开 Network，筛选 browse，右键任意一条 /youtubei/v1/browse 请求选择「Copy as cURL」（或直接复制请求头里的 Cookie）。',
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://music.youtube.com/library/playlists"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    打开 music.youtube.com/library/playlists ↗
                  </a>
                  <span>· 筛选：</span>
                  <CopyChip value="youtubei/v1/browse" />
                </div>
                <DevToolsMockup
                  siteUrl="https://music.youtube.com/library/playlists"
                  filterKeyword="youtubei/v1/browse"
                  requestName="browse?prettyPrint=false"
                  headers={[
                    {
                      name: 'Cookie',
                      preview: 'SAPISID=AbCdEf123...; __Secure-3PAPISID=AbCdEf123...; SID=...;',
                    },
                    {
                      name: 'X-Goog-AuthUser',
                      preview: '0',
                    },
                  ]}
                />
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'ytm-cookie-finish',
            shortTitle: '粘贴并校验',
            title: '粘贴 cURL 或 Cookie 并在线校验登录态',
            subtitle:
              '系统会自动提取 SAPISID、X-Goog-AuthUser 与品牌账号标识（如存在），并调用账号接口实测登录态。',
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FormField label="账号备注名" htmlFor="ytm-name">
                    <Input
                      id="ytm-name"
                      value={ytmName}
                      onChange={(e) => setYtmName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label="曲库地区（gl）" htmlFor="ytm-region">
                    <Select
                      id="ytm-region"
                      value={ytmRegion}
                      onChange={(e) => setYtmRegion(e.target.value)}
                    >
                      <option value="US">美国 (US)</option>
                      <option value="HK">香港 (HK)</option>
                      <option value="TW">台湾 (TW)</option>
                      <option value="JP">日本 (JP)</option>
                      <option value="SG">新加坡 (SG)</option>
                      <option value="GB">英国 (GB)</option>
                      <option value="KR">韩国 (KR)</option>
                    </Select>
                  </FormField>
                  <FormField label="Google 账号索引" htmlFor="ytm-authuser" help="多账号时可改为 1/2">
                    <Input
                      id="ytm-authuser"
                      mono
                      value={ytmAuthUser}
                      onChange={(e) => setYtmAuthUser(e.target.value)}
                      placeholder="0"
                    />
                  </FormField>
                </div>
                <FormField
                  label="Copy as cURL 或完整 Cookie（需包含 SAPISID）"
                  htmlFor="ytm-cookie"
                  help="推荐直接右键 Copy as cURL 粘贴，可自动保留 X-Goog-AuthUser 与 X-Goog-Visitor-Id。"
                >
                  <Textarea
                    id="ytm-cookie"
                    mono
                    rows={4}
                    value={ytmCookieOrCurl}
                    onChange={(e) => setYtmCookieOrCurl(e.target.value)}
                    required
                    placeholder="curl 'https://music.youtube.com/youtubei/v1/browse?...' -H 'cookie: SAPISID=...; ...' 或直接粘贴 Cookie 字符串"
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]),
  ];

  const tidalSteps: WizardStep[] = [
    {
      key: 'td-mode',
      shortTitle: '选择模式',
      title: '选择 Tidal 接入方式',
      subtitle:
        '支持 OpenAPI v2 批量 ISRC 匹配与无损歌单双向同步。已有 Token 选左侧直接连，需自动续期选右侧 OAuth。',
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title="Access Token 快速接入"
            tag="即连推荐"
            selected={tdMode === 'token'}
            onClick={() => setTdMode('token')}
            bullets={[
              { label: '适用', text: '跳过开发者后台配置，直接从网页版或客户端抓取 Bearer Token' },
              { label: '优势', text: '10 秒完成连接，不受 Developer Portal 权限或回调限制' },
              { label: '续期', text: '可选填 Refresh Token，或在过期后重新粘贴刷新' },
            ]}
          />
          <ModeCard
            title="OAuth 2.0 PKCE 授权"
            tag="自动续期"
            selected={tdMode === 'oauth'}
            onClick={() => setTdMode('oauth')}
            bullets={[
              { label: '适用', text: '在 Tidal Developer Dashboard 自建应用并完成官方 OAuth 授权' },
              { label: '优势', text: '授权后支持自动刷新 Refresh Token，长期稳定运行' },
              { label: '注意', text: '需准确填写 Redirect URI 并勾选所需 Scopes，否则会报 1002 / 11102' },
            ]}
          />
        </div>
      ),
    },
    ...(tdMode === 'token'
      ? [
          {
            key: 'td-token-guide',
            shortTitle: '抓取 Token',
            title: '从 Tidal 网页版复制 Bearer Access Token',
            subtitle:
              '登录 listen.tidal.com 后按 F12 打开 Network，刷新页面并筛选 openapi.tidal.com（或 api.tidal.com），在任意请求的 Request Headers 中复制 Authorization（不含 Bearer 前缀或整段均可，系统自动清理）。',
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://listen.tidal.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    打开 listen.tidal.com ↗
                  </a>
                  <span>· 筛选：</span>
                  <CopyChip value="tidal.com" />
                </div>
                <DevToolsMockup
                  siteUrl="https://listen.tidal.com/my-collection/playlists"
                  filterKeyword="tidal.com"
                  requestName="playlists?countryCode=US"
                  headers={[
                    {
                      name: 'Authorization',
                      preview: 'Bearer eyJraWQiOi...（整段复制即可，系统自动去除 Bearer 前缀）',
                    },
                  ]}
                />
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'td-token-finish',
            shortTitle: '粘贴并校验',
            title: '粘贴 Tidal Access Token 并校验',
            subtitle: '请选择与你的 Tidal 订阅地区一致的 Country Code，系统将自动调用 /users/me 校验身份。',
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="账号备注名（可选）"
                    htmlFor="td-name"
                    help="留空将自动按 Tidal 用户信息命名"
                  >
                    <Input
                      id="td-name"
                      value={tdName}
                      onChange={(e) => setTdName(e.target.value)}
                      placeholder="我的 Tidal"
                    />
                  </FormField>
                  <FormField
                    label="曲库区域 (Country Code)"
                    htmlFor="td-country"
                    help="需与你的 Tidal 订阅地区一致，默认 US"
                  >
                    <Select
                      id="td-country"
                      value={tdCountryCode}
                      onChange={(e) => setTdCountryCode(e.target.value)}
                    >
                      {TIDAL_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>

                <FormField
                  label="Tidal Access Token"
                  htmlFor="td-access-token"
                  help="粘贴从 Request Headers 中复制的 Authorization 值（支持自动去除 Bearer 前缀）。"
                >
                  <Textarea
                    id="td-access-token"
                    mono
                    rows={3}
                    value={tdAccessToken}
                    onChange={(e) => setTdAccessToken(e.target.value)}
                    placeholder="eyJraWQiOi... 或 Bearer eyJraWQiOi..."
                    required
                  />
                </FormField>

                <FormField
                  label="Refresh Token（可选）"
                  htmlFor="td-refresh-token"
                  help="可选填写，用于令牌临近过期时自动刷新续期。"
                >
                  <Input
                    id="td-refresh-token"
                    type="password"
                    mono
                    value={tdRefreshToken}
                    onChange={(e) => setTdRefreshToken(e.target.value)}
                    placeholder="可选，用于自动续期"
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : [
          {
            key: 'td-oauth-guide',
            shortTitle: '配置应用',
            title: '在 Tidal Developer Dashboard 创建并配置应用',
            subtitle:
              '创建应用后，进入该应用详情页添加下方回调地址并勾选 3 个基础 Scopes，再复制 Client ID。',
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://developer.tidal.com/dashboard"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    打开 Tidal Developer Dashboard ↗
                  </a>
                  <span>· 回调地址：</span>
                  <CopyChip value={TIDAL_CALLBACK_URI} />
                </div>
                <TidalDashboardMockup redirectUri={TIDAL_CALLBACK_URI} />
                <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                  提示：如果授权页仍提示 1002 / 11102，请确认开发者后台该应用已启用 User Authentication（Redirect URI 与当前浏览器地址的协议、域名、端口完全一致），或切回上一步的「Access Token 快速接入」模式。
                </div>
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'td-oauth-finish',
            shortTitle: '填写并授权',
            title: '填写 Client ID 并跳转 Tidal 授权',
            subtitle: '只需填写 Client ID（PKCE 模式无需 Client Secret），点击按钮后在 Tidal 页面同意授权即可。',
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="账号备注名（可选）"
                    htmlFor="td-name-oauth"
                    help="留空将自动按 Tidal 用户信息命名"
                  >
                    <Input
                      id="td-name-oauth"
                      value={tdName}
                      onChange={(e) => setTdName(e.target.value)}
                      placeholder="我的 Tidal"
                    />
                  </FormField>
                  <FormField
                    label="曲库区域 (Country Code)"
                    htmlFor="td-country-oauth"
                    help="需与你的 Tidal 订阅地区一致，默认 US"
                  >
                    <Select
                      id="td-country-oauth"
                      value={tdCountryCode}
                      onChange={(e) => setTdCountryCode(e.target.value)}
                    >
                      {TIDAL_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>

                <FormField
                  label="Tidal App Client ID"
                  htmlFor="td-client-id"
                  help="在 Tidal Developer Dashboard 应用详情页复制 Client ID。"
                >
                  <Input
                    id="td-client-id"
                    mono
                    value={tdClientId}
                    onChange={(e) => setTdClientId(e.target.value)}
                    placeholder="粘贴 Tidal Client ID"
                    required
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]),
  ];

  const deezerSteps: WizardStep[] = [
    {
      key: 'dz-mode',
      shortTitle: '选择模式',
      title: '选择 Deezer 接入方式',
      subtitle:
        'Deezer 官方已暂停新开发者应用创建，完整读写请使用左侧「ARL Cookie 模式」；仅读取公开歌单选右侧免登模式。',
      body: (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ModeCard
              title="ARL Cookie 登录模式"
              tag="双向读写推荐"
              selected={dzMode === 'arl'}
              onClick={() => setDzMode('arl')}
              bullets={[
                { label: '适用', text: '读取自建/私密歌单、创建新歌单及完整双向增删曲' },
                { label: '优势', text: '无需开发者应用或 OAuth，浏览器复制 arl 即可数月稳定运行' },
                { label: '检索', text: '自动结合 Deezer 免费 ISRC 接口与 30 秒试听片段' },
              ]}
            />
            <ModeCard
              title="公开歌单模式"
              tag="免登只读"
              selected={dzMode === 'public_only'}
              onClick={() => setDzMode('public_only')}
              bullets={[
                { label: '适用', text: '读取任意 Deezer 公开歌单并同步到其他平台' },
                { label: '优势', text: '免登录、永不过期、零凭证配置成本' },
                { label: '限制', text: '仅支持读取公开歌单，不支持反向写入' },
              ]}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-slate-500 dark:text-zinc-400 px-0.5">
            <span>已有历史 Deezer OAuth Access Token？</span>
            <button
              type="button"
              onClick={() => setDzMode(dzMode === 'token' ? 'arl' : 'token')}
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
            >
              {dzMode === 'token' ? '返回 ARL Cookie 模式' : '切换为旧版 Access Token 模式'}
            </button>
          </div>
        </div>
      ),
    },
    ...(dzMode === 'public_only'
      ? [
          {
            key: 'dz-pub-finish',
            shortTitle: '保存账号',
            title: '保存 Deezer 公开歌单账号',
            subtitle: '保存后前往「同步规则」，直接粘贴 Deezer 公开歌单链接或数字歌单 ID 即可。',
            body: (
              <div className="space-y-4">
                <DeezerPlaylistMockup />
                <FormField
                  label="账号备注名（可选）"
                  htmlFor="dz-name-pub"
                  help="留空将默认命名为 Deezer 公开歌单"
                >
                  <Input
                    id="dz-name-pub"
                    value={dzName}
                    onChange={(e) => setDzName(e.target.value)}
                    placeholder="我的 Deezer（公开只读）"
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : dzMode === 'arl'
        ? [
            {
              key: 'dz-arl-guide',
              shortTitle: '复制 arl',
              title: '从 deezer.com 浏览器 Cookie 中复制 arl',
              subtitle:
                '登录 deezer.com 网页版后按 F12，切换到 Application（Firefox 为 Storage）→ Cookies → https://www.deezer.com，找到名为 arl 的行并复制其 Value。',
              body: (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                    <a
                      href="https://www.deezer.com"
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                    >
                      打开 deezer.com ↗
                    </a>
                    <span>· Cookie 名称：</span>
                    <CopyChip value="arl" />
                  </div>
                  <DeezerArlCookieMockup />
                </div>
              ),
            } satisfies WizardStep,
            {
              key: 'dz-arl-finish',
              shortTitle: '粘贴并校验',
              title: '粘贴 Deezer arl Cookie 并校验会话',
              subtitle:
                '支持直接粘贴 192 位 arl 值，或粘贴包含 arl=... 的整段 Cookie；系统会自动调用 deezer.getUserData 验证登录态。',
              body: (
                <div className="space-y-3">
                  <FormField
                    label="账号备注名（可选）"
                    htmlFor="dz-name-arl"
                    help="留空将默认命名为 Deezer"
                  >
                    <Input
                      id="dz-name-arl"
                      value={dzName}
                      onChange={(e) => setDzName(e.target.value)}
                      placeholder="我的 Deezer"
                    />
                  </FormField>
                  <FormField
                    label="Deezer arl Cookie"
                    htmlFor="dz-arl-input"
                    help="保存在本地 SQLite AES-256-GCM 密文中，脱敏备份时自动剥离。"
                  >
                    <Textarea
                      id="dz-arl-input"
                      mono
                      rows={3}
                      value={dzArl}
                      onChange={(e) => setDzArl(e.target.value)}
                      placeholder="粘贴 arl 的 Value（约 192 位字符）或包含 arl=... 的 Cookie..."
                      required
                    />
                  </FormField>
                </div>
              ),
            } satisfies WizardStep,
          ]
        : [
            {
              key: 'dz-token-guide',
              shortTitle: '旧版 Token',
              title: '使用已有的 Deezer OAuth Access Token',
              subtitle:
                '注意：Deezer 官方已暂停新应用创建，此模式仅适用于已提前持有历史 OAuth Token 的用户；新用户请返回上一步使用 ARL Cookie 模式。',
              body: (
                <div className="space-y-3">
                  <DeezerTokenGuideMockup />
                </div>
              ),
            } satisfies WizardStep,
            {
              key: 'dz-token-finish',
              shortTitle: '粘贴并校验',
              title: '粘贴 Deezer Access Token 并校验',
              subtitle:
                '系统将自动调用 /user/me 接口核验身份与昵称，并将令牌加密保存在本地 SQLite。',
              body: (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="Deezer Access Token"
                    htmlFor="dz-access-token"
                    help="需包含 manage_library 与 delete_library 权限以支持完整读写。"
                  >
                    <Input
                      id="dz-access-token"
                      type="password"
                      mono
                      value={dzAccessToken}
                      onChange={(e) => setDzAccessToken(e.target.value)}
                      placeholder="粘贴 Deezer Access Token"
                      required
                    />
                  </FormField>
                  <FormField
                    label="账号备注名（可选）"
                    htmlFor="dz-name"
                    help="留空将自动使用 Deezer 账号昵称"
                  >
                    <Input
                      id="dz-name"
                      value={dzName}
                      onChange={(e) => setDzName(e.target.value)}
                      placeholder="我的 Deezer"
                    />
                  </FormField>
                </div>
              ),
            } satisfies WizardStep,
          ]),
  ];

  const qobuzSteps: WizardStep[] = [
    {
      key: 'qb-mode',
      shortTitle: '选择模式',
      title: '选择 Qobuz 鉴权方式',
      subtitle:
        '支持 Qobuz API v0.2 Hi-Res 无损歌单读写、ISRC 匹配与下架曲目检测。推荐左侧直接抓 Token。',
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title="User Auth Token 模式"
            tag="安全推荐"
            selected={qbMode === 'token'}
            onClick={() => setQbMode('token')}
            bullets={[
              { label: '适用', text: '直接从 Qobuz Web Player 抓取 X-App-Id 与 X-User-Auth-Token' },
              { label: '优势', text: '全程不输入账号密码，即连即用且支持完整读写' },
              { label: '有效期', text: '与网页端登录态同步，失效后按步骤重新复制即可' },
            ]}
          />
          <ModeCard
            title="邮箱密码换取 Token"
            tag="快捷登录"
            selected={qbMode === 'login'}
            onClick={() => setQbMode('login')}
            bullets={[
              { label: '适用', text: '只需抓取 X-App-Id，用邮箱密码向官方登录接口换取令牌' },
              { label: '安全', text: '密码仅在本次提交时一次性换取 Token，本地数据库绝不保存密码' },
              { label: '优势', text: '无需在请求头中查找长 Token，适合快速绑定' },
            ]}
          />
        </div>
      ),
    },
    {
      key: 'qb-guide',
      shortTitle: '抓取请求头',
      title:
        qbMode === 'token'
          ? '从 play.qobuz.com 复制 X-App-Id 与 X-User-Auth-Token'
          : '从 play.qobuz.com 复制 X-App-Id',
      subtitle:
        '登录 Qobuz 网页播放器后按 F12 打开 Network，点击任意个人歌单，筛选 api.json/0.2 并在 Request Headers 中复制高亮字段。',
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://play.qobuz.com"
              target="_blank"
              rel="noreferrer"
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
            >
              打开 play.qobuz.com ↗
            </a>
            <span>· 筛选：</span>
            <CopyChip value="api.json/0.2" />
          </div>
          <DevToolsMockup
            siteUrl="https://play.qobuz.com/user/library/playlists"
            filterKeyword="api.json/0.2"
            requestName="playlist/getUserPlaylists"
            headers={
              qbMode === 'token'
                ? [
                    {
                      name: 'X-App-Id',
                      preview: '798273057（纯数字应用 ID）',
                    },
                    {
                      name: 'X-User-Auth-Token',
                      preview: 'abcDEF123456...（当前登录用户的会话令牌）',
                    },
                  ]
                : [
                    {
                      name: 'X-App-Id',
                      preview: '798273057（纯数字应用 ID）',
                    },
                  ]
            }
          />
        </div>
      ),
    },
    {
      key: 'qb-finish',
      shortTitle: '填写并校验',
      title: qbMode === 'token' ? '填写 App ID 与 Token 并校验' : '填写 App ID 并登录换取 Token',
      subtitle:
        qbMode === 'token'
          ? '系统将调用 Qobuz 歌单接口校验会话有效性，并加密保存在本地。'
          : '密码仅本次用于向 Qobuz 登录接口换取 User Auth Token，绝不落盘存储。',
      body: (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField
              label="Qobuz App ID"
              htmlFor="qb-app-id"
              help="从上一步请求头 X-App-Id 复制的纯数字。"
            >
              <Input
                id="qb-app-id"
                mono
                value={qbAppId}
                onChange={(e) => setQbAppId(e.target.value)}
                placeholder="例如 798273057"
                required
              />
            </FormField>
            <FormField
              label="账号备注名（可选）"
              htmlFor="qb-name"
              help="留空将自动填充 Qobuz 账号名称"
            >
              <Input
                id="qb-name"
                value={qbName}
                onChange={(e) => setQbName(e.target.value)}
                placeholder="我的 Qobuz"
              />
            </FormField>
          </div>

          {qbMode === 'token' ? (
            <FormField
              label="User Auth Token"
              htmlFor="qb-user-token"
              help="从 Qobuz Web Player 请求头 X-User-Auth-Token 复制。"
            >
              <Input
                id="qb-user-token"
                type="password"
                mono
                value={qbUserAuthToken}
                onChange={(e) => setQbUserAuthToken(e.target.value)}
                placeholder="粘贴 X-User-Auth-Token"
                required
              />
            </FormField>
          ) : (
            <div className="space-y-3">
              <AlertBanner
                tone="warning"
                title="密码仅一次性用于换取 Token，绝不保存"
                description="Tunesync 仅在本次提交时向 Qobuz 登录接口换取 User Auth Token，本地数据库不会存储你的登录密码。"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Qobuz 注册邮箱" htmlFor="qb-email">
                  <Input
                    id="qb-email"
                    type="email"
                    value={qbEmail}
                    onChange={(e) => setQbEmail(e.target.value)}
                    placeholder="name@example.com"
                    required
                  />
                </FormField>
                <FormField label="Qobuz 密码" htmlFor="qb-password">
                  <Input
                    id="qb-password"
                    type="password"
                    value={qbPassword}
                    onChange={(e) => setQbPassword(e.target.value)}
                    placeholder="输入登录密码（仅换取 Token）"
                    required
                  />
                </FormField>
              </div>
            </div>
          )}
        </div>
      ),
    },
  ];

  // Modal steps for existing Spotify account Web Search Pathfinder cURL
  const modalSteps: WizardStep[] = [
    {
      key: 'modal-guide',
      shortTitle: '复制 cURL',
      title: '从 open.spotify.com 复制任意 query 请求（Copy as cURL）',
      subtitle:
        '登录 Spotify 网页版后在 F12 Network 面板筛选 pathfinder，右键任意一条 query 请求（包括 accountAttributes）选 Copy as cURL 即可，系统会自动装配最新搜歌哈希。',
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://open.spotify.com/search"
              target="_blank"
              rel="noreferrer"
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
            >
              打开 open.spotify.com/search ↗
            </a>
            <span>· 筛选：</span>
            <CopyChip value="pathfinder" />
          </div>
          <SpotifyCurlMockup />
        </div>
      ),
    },
    {
      key: 'modal-paste',
      shortTitle: '粘贴校验',
      title: '粘贴整段 Copy as cURL 并在线实测',
      subtitle:
        '系统会自动解析 Authorization、client-token 和查询哈希并跑一次真实搜歌校验（0 Dev Mode 消耗）；写入歌单仍用你的官方 OAuth。',
      body: (
        <FormField label="Spotify Pathfinder 搜歌 cURL" htmlFor="modal-sp-web-token">
          <Textarea
            id="modal-sp-web-token"
            mono
            rows={4}
            value={modalWebToken}
            onChange={(e) => setModalWebToken(e.target.value)}
            placeholder="curl 'https://api-partner.spotify.com/pathfinder/v2/query' -H 'authorization: Bearer ...' -H 'client-token: ...' --data-raw '{...}'"
          />
        </FormField>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="账号授权"
        description="按步骤连接音乐平台账号。所有凭证均采用本地 AES-256-GCM 加密保存在 SQLite 中。"
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Clean Step-by-Step Wizard */}
        <Card className="lg:col-span-7">
          <CardHeader
            title="连接新账号"
            description="先选择要接入的音乐平台，再按向导完成授权。"
            action={<PlatformBadge platform={activePlatform} />}
          />

          <CardBody className="space-y-5">
            {/* Scalable Platform Selector Grid (Online Streaming + Local Media Libraries) */}
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    在线流媒体平台
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500">
                    共支持 {TOTAL_PLATFORM_COUNT} 个平台
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-2.5">
                  {ONLINE_PLATFORM_CATALOG.map((item) => {
                    const selected = activePlatform === item.id;
                    const connectedForPlatform = accounts.filter((a) => a.platform === item.id);
                    const connectedCount = connectedForPlatform.length;
                    const hasExpired = connectedForPlatform.some((a) => a.healthStatus !== 'ACTIVE');

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => switchPlatform(item.id)}
                        className={cn(
                          'rounded-xl border p-3 text-left transition-all cursor-pointer flex flex-col gap-2.5',
                          selected
                            ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/25 ring-1 ring-blue-500/20'
                            : 'border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-950 hover:border-slate-300 dark:hover:border-zinc-700 hover:bg-white dark:hover:bg-zinc-900/80',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="size-8 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-700/80 grid place-items-center shrink-0 shadow-2xs">
                            <PlatformLogo platform={item.id} className="size-5" />
                          </span>
                          {connectedCount > 0 ? (
                            <span
                              className={cn(
                                'text-[10px] font-mono px-1.5 py-0.5 rounded-full leading-none shrink-0',
                                hasExpired
                                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300'
                                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
                              )}
                            >
                              已连 {connectedCount}
                            </span>
                          ) : selected ? (
                            <span
                              className="size-2 rounded-full bg-blue-500 mt-1 shrink-0"
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>

                        <div className="min-w-0 space-y-0.5">
                          <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 truncate">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                            {item.authSummary}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400">
                    <HardDrive className="size-3.5 text-blue-600 dark:text-blue-400" />
                    本地媒体库 / 自建曲库
                  </span>
                  <Pill tone="info">NAS · 无损自托管</Pill>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {LOCAL_PLATFORM_CATALOG.map((item) => {
                    const selected = activePlatform === item.id;
                    const connectedForPlatform = accounts.filter((a) => a.platform === item.id);
                    const connectedCount = connectedForPlatform.length;
                    const hasExpired = connectedForPlatform.some((a) => a.healthStatus !== 'ACTIVE');

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => switchPlatform(item.id)}
                        className={cn(
                          'rounded-xl border p-3 text-left transition-all cursor-pointer flex flex-col gap-2.5',
                          selected
                            ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/25 ring-1 ring-blue-500/20'
                            : 'border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-950 hover:border-slate-300 dark:hover:border-zinc-700 hover:bg-white dark:hover:bg-zinc-900/80',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="size-8 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-700/80 grid place-items-center shrink-0 shadow-2xs">
                            <PlatformLogo platform={item.id} className="size-5" />
                          </span>
                          {connectedCount > 0 ? (
                            <span
                              className={cn(
                                'text-[10px] font-mono px-1.5 py-0.5 rounded-full leading-none shrink-0',
                                hasExpired
                                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300'
                                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
                              )}
                            >
                              已连 {connectedCount}
                            </span>
                          ) : selected ? (
                            <span
                              className="size-2 rounded-full bg-blue-500 mt-1 shrink-0"
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>

                        <div className="min-w-0 space-y-0.5">
                          <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 truncate">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                            {item.authSummary}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200/80 dark:border-zinc-800 pt-5">
            {activePlatform === 'spotify' && (
              <StepWizard
                steps={spotifySteps}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={!spClientId.trim()}
                    onClick={handleAddSpotify}
                  >
                    {!submitting && <ExternalLink className="size-3.5" />}
                    {submitting ? '生成授权链接...' : '保存并前往 Spotify 授权'}
                  </Button>
                }
              />
            )}

            {activePlatform === 'qqmusic' && (
              <StepWizard
                steps={qqSteps}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={qqMode === 'cookie' && !qqCookie.trim()}
                    onClick={handleAddQQ}
                  >
                    {submitting ? '校验中...' : '保存并校验 QQ 音乐'}
                  </Button>
                }
              />
            )}

            {activePlatform === 'netease' && (
              <StepWizard
                steps={neteaseSteps}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={neMode === 'cookie' && !neCookie.trim()}
                    onClick={handleAddNetEase}
                  >
                    {submitting ? '校验中...' : '保存并校验网易云音乐'}
                  </Button>
                }
              />
            )}

            {activePlatform === 'apple_music' && (
              <StepWizard
                steps={appleSteps}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={!amDevToken.trim() || !amUserToken.trim()}
                    onClick={handleAddAM}
                  >
                    {submitting ? '校验中...' : '导入并校验 Apple Music'}
                  </Button>
                }
              />
            )}

            {activePlatform === 'youtube_music' && (
              <StepWizard
                steps={youtubeMusicSteps}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={ytmMode === 'cookie' && !ytmCookieOrCurl.trim()}
                    onClick={handleAddYouTubeMusic}
                  >
                    {submitting ? '校验中...' : '保存并校验 YouTube Music'}
                  </Button>
                }
              />
            )}

            {activePlatform === 'tidal' && (
              <StepWizard
                steps={tidalSteps}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={
                      tdMode === 'token' ? !tdAccessToken.trim() : !tdClientId.trim()
                    }
                    onClick={handleAddTidal}
                  >
                    {tdMode === 'oauth' && !submitting && <ExternalLink className="size-3.5" />}
                    {submitting
                      ? tdMode === 'oauth'
                        ? '生成授权链接...'
                        : '校验中...'
                      : tdMode === 'oauth'
                        ? '保存并前往 Tidal 授权'
                        : '保存并校验 Tidal'}
                  </Button>
                }
              />
            )}

            {activePlatform === 'deezer' && (
              <StepWizard
                steps={deezerSteps}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={
                      (dzMode === 'arl' && !dzArl.trim()) ||
                      (dzMode === 'token' && !dzAccessToken.trim())
                    }
                    onClick={handleAddDeezer}
                  >
                    {submitting ? '校验中...' : '保存并校验 Deezer'}
                  </Button>
                }
              />
            )}

            {activePlatform === 'qobuz' && (
              <StepWizard
                steps={qobuzSteps}
                currentStep={stepIndex}
                onStepChange={setStepIndex}
                finalAction={
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={
                      !qbAppId.trim() ||
                      (qbMode === 'token'
                        ? !qbUserAuthToken.trim()
                        : !qbEmail.trim() || !qbPassword)
                    }
                    onClick={handleAddQobuz}
                  >
                    {submitting ? '校验中...' : '保存并校验 Qobuz'}
                  </Button>
                }
              />
            )}

            {activePlatform === 'navidrome' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddNavidrome();
                }}
                className="space-y-4"
              >
                <AlertBanner
                  tone="info"
                  icon={<Server className="size-4" />}
                  title="兼容 Navidrome / Gonic / Airsonic / Subsonic"
                  description="基于标准 OpenSubsonic API 直连内网或公网自建曲库，零 API 速率限制，支持完整歌单读写与一键触发曲库扫描。"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="服务器地址 (Server URL)"
                    htmlFor="nd-server-url"
                    help="需包含协议与端口，例如 http://192.168.1.10:4533 或 https://music.example.com"
                  >
                    <Input
                      id="nd-server-url"
                      mono
                      value={ndServerUrl}
                      onChange={(e) => setNdServerUrl(e.target.value)}
                      placeholder="http://192.168.1.x:4533"
                      required
                    />
                  </FormField>

                  <FormField
                    label="账号备注名（可选）"
                    htmlFor="nd-name"
                    help="留空将自动按服务器地址生成名称"
                  >
                    <Input
                      id="nd-name"
                      value={ndName}
                      onChange={(e) => setNdName(e.target.value)}
                      placeholder="我的 Navidrome"
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="用户名" htmlFor="nd-username">
                    <Input
                      id="nd-username"
                      value={ndUsername}
                      onChange={(e) => setNdUsername(e.target.value)}
                      placeholder="admin"
                      required
                    />
                  </FormField>

                  <FormField
                    label="密码"
                    htmlFor="nd-password"
                    help="默认采用 MD5 随机盐令牌鉴权，密码本地 AES-256-GCM 加密保存。"
                  >
                    <Input
                      id="nd-password"
                      type="password"
                      value={ndPassword}
                      onChange={(e) => setNdPassword(e.target.value)}
                      placeholder="输入登录密码"
                      required
                    />
                  </FormField>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                      使用旧版明文鉴权（仅极老 Subsonic 服务器需要）
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                      现代 Navidrome / Gonic 均支持 MD5 Token 鉴权，通常保持关闭即可。
                    </div>
                  </div>
                  <Switch
                    checked={ndLegacyAuth}
                    onChange={setNdLegacyAuth}
                    ariaLabel="使用旧版明文鉴权"
                  />
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={!ndServerUrl.trim() || !ndUsername.trim() || !ndPassword}
                  >
                    {submitting ? '连通性校验中...' : '保存并校验 Navidrome'}
                  </Button>
                </div>
              </form>
            )}

            {activePlatform === 'jellyfin' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddJellyfin();
                }}
                className="space-y-4"
              >
                <AlertBanner
                  tone="info"
                  icon={<Server className="size-4" />}
                  title="兼容 Jellyfin 与 Emby 本地媒体服务器"
                  description="支持通过控制台 API Key（推荐，永不过期）或账号密码登录，零限流检索曲库、同步歌单并支持自动触发媒体库刷新。"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="服务器地址 (Server URL)"
                    htmlFor="jf-server-url"
                    help="需包含协议与端口，例如 http://192.168.1.10:8096"
                  >
                    <Input
                      id="jf-server-url"
                      mono
                      value={jfServerUrl}
                      onChange={(e) => setJfServerUrl(e.target.value)}
                      placeholder="http://192.168.1.x:8096"
                      required
                    />
                  </FormField>

                  <FormField
                    label="账号备注名（可选）"
                    htmlFor="jf-name"
                    help="留空将自动按服务器名称填充"
                  >
                    <Input
                      id="jf-name"
                      value={jfName}
                      onChange={(e) => setJfName(e.target.value)}
                      placeholder="我的 Jellyfin"
                    />
                  </FormField>
                </div>

                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    鉴权方式
                  </span>
                  <SegmentedControl
                    value={jfAuthMode}
                    onChange={setJfAuthMode}
                    options={[
                      { value: 'api_key', label: 'API Key 推荐' },
                      { value: 'password', label: '账号密码登录' },
                    ]}
                  />
                </div>

                {jfAuthMode === 'api_key' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField
                      label="API Key"
                      htmlFor="jf-apikey"
                      help="在 Jellyfin 控制台 -> API 密钥 中新建并复制。"
                    >
                      <Input
                        id="jf-apikey"
                        type="password"
                        mono
                        value={jfApiKey}
                        onChange={(e) => setJfApiKey(e.target.value)}
                        placeholder="粘贴 32 位 API Key"
                        required
                      />
                    </FormField>

                    <FormField
                      label="User ID（可选）"
                      htmlFor="jf-userid"
                      help="留空将自动识别服务器首个有效用户。"
                    >
                      <Input
                        id="jf-userid"
                        mono
                        value={jfUserId}
                        onChange={(e) => setJfUserId(e.target.value)}
                        placeholder="留空自动识别"
                      />
                    </FormField>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField label="用户名" htmlFor="jf-username">
                      <Input
                        id="jf-username"
                        value={jfUsername}
                        onChange={(e) => setJfUsername(e.target.value)}
                        placeholder="Jellyfin 用户名"
                        required
                      />
                    </FormField>

                    <FormField label="密码" htmlFor="jf-password">
                      <Input
                        id="jf-password"
                        type="password"
                        value={jfPassword}
                        onChange={(e) => setJfPassword(e.target.value)}
                        placeholder="输入登录密码"
                        required
                      />
                    </FormField>
                  </div>
                )}

                <div className="flex justify-end pt-1">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={
                      !jfServerUrl.trim() ||
                      (jfAuthMode === 'api_key'
                        ? !jfApiKey.trim()
                        : !jfUsername.trim() || !jfPassword)
                    }
                  >
                    {submitting ? '连通性校验中...' : '保存并校验 Jellyfin'}
                  </Button>
                </div>
              </form>
            )}

            {activePlatform === 'plex' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddPlex();
                }}
                className="space-y-4"
              >
                <AlertBanner
                  tone="info"
                  icon={<Server className="size-4" />}
                  title="连接 Plex Media Server 本地音乐库"
                  description="使用 X-Plex-Token 直连本地或远程 Plex 服务器，自动发现音乐库分区，零限流同步歌单并支持一键刷新音乐库。"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="服务器地址 (Server URL)"
                    htmlFor="px-server-url"
                    help="需包含协议与端口，例如 http://192.168.1.10:32400"
                  >
                    <Input
                      id="px-server-url"
                      mono
                      value={pxServerUrl}
                      onChange={(e) => setPxServerUrl(e.target.value)}
                      placeholder="http://192.168.1.x:32400"
                      required
                    />
                  </FormField>

                  <FormField
                    label="账号备注名（可选）"
                    htmlFor="px-name"
                    help="留空将自动使用 Plex 服务器名称"
                  >
                    <Input
                      id="px-name"
                      value={pxName}
                      onChange={(e) => setPxName(e.target.value)}
                      placeholder="我的 Plex"
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="X-Plex-Token"
                    htmlFor="px-token"
                    help="获取方式：在 Plex 网页端打开任意曲目 -> 获取信息 -> 查看 XML，复制地址栏末尾的 X-Plex-Token 值。"
                  >
                    <Input
                      id="px-token"
                      type="password"
                      mono
                      value={pxToken}
                      onChange={(e) => setPxToken(e.target.value)}
                      placeholder="输入 X-Plex-Token"
                      required
                    />
                  </FormField>

                  <FormField
                    label="音乐库分区 ID（可选）"
                    htmlFor="px-section-id"
                    help="留空将自动发现第一个 Music 类型分区（Section Key）。"
                  >
                    <Input
                      id="px-section-id"
                      mono
                      value={pxMusicSectionId}
                      onChange={(e) => setPxMusicSectionId(e.target.value)}
                      placeholder="留空自动识别"
                    />
                  </FormField>
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    disabled={!pxServerUrl.trim() || !pxToken.trim()}
                  >
                    {submitting ? '连通性校验中...' : '保存并校验 Plex'}
                  </Button>
                </div>
              </form>
            )}
            </div>
          </CardBody>
        </Card>

        {/* Right: Connected Accounts */}
        <Card className="lg:col-span-5">
          <CardHeader
            title="已绑定账号"
            description={`共 ${accounts.length} 个平台账号，可随时校验连接或配置加速 Token。`}
          />

          {accounts.length === 0 ? (
            <EmptyState
              compact
              icon={<Users className="size-4" />}
              title="暂无已连接账号"
              description="按左侧向导完成第一步账号授权。"
            />
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-zinc-800">
              {accounts.map((acc) => {
                const platformLabel = PLATFORM_LABELS[acc.platform] ?? acc.platform;

                return (
                  <div key={acc.id} className="px-4 py-4 sm:px-5 space-y-3">
                    {/* Top Row: Real Platform Logo + Name/Subtitle + Health */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="size-9 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex items-center justify-center shrink-0 mt-0.5">
                          <PlatformLogo platform={acc.platform} className="size-6" />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                              {acc.displayName}
                            </span>
                            <span className="text-[11px] text-slate-400 dark:text-zinc-500 shrink-0">
                              {platformLabel}
                              {acc.storefront ? ` · ${acc.storefront.toUpperCase()}` : ''}
                            </span>
                          </div>
                          {acc.serverUrl && (
                            <p
                              className="text-[11px] font-mono text-slate-400 dark:text-zinc-500 truncate"
                              title={acc.serverUrl}
                            >
                              {acc.serverUrl}
                            </p>
                          )}
                          {acc.healthMessage && (
                            <p
                              className="text-xs text-slate-500 dark:text-zinc-400 leading-snug truncate"
                              title={acc.healthMessage}
                            >
                              {acc.healthMessage}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 pt-0.5">
                        <HealthBadge status={acc.healthStatus} />
                      </div>
                    </div>

                    {/* Spotify Search Strategy Compact Bar */}
                    {acc.platform === 'spotify' && (
                      <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 px-3 py-2 flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-slate-500 dark:text-zinc-400 shrink-0">
                            搜歌模式
                          </span>
                          <span className="font-medium text-slate-900 dark:text-zinc-100 truncate">
                            {acc.hasWebSearchToken ? '网页加速已开启' : '省配额预匹配'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setWebTokenModalAcc(acc);
                            setModalWebToken('');
                            setModalStep(0);
                          }}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                        >
                          {acc.hasWebSearchToken ? '更新 Token' : '配置加速 →'}
                        </button>
                      </div>
                    )}

                    {/* Uniform Quiet Action Bar */}
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1 flex-wrap">
                        <Button
                          variant="ghost"
                          size="xs"
                          loading={checkingId === acc.id}
                          onClick={() => handleCheck(acc.id)}
                        >
                          {checkingId !== acc.id && <RefreshCw className="size-3" />}
                          校验连接
                        </Button>

                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => openEditModal(acc)}
                          className={
                            acc.healthStatus !== 'ACTIVE' && acc.platform !== 'spotify'
                              ? 'bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950/80'
                              : undefined
                          }
                        >
                          {acc.platform === 'spotify' ? (
                            <Pencil className="size-3" />
                          ) : (
                            <KeyRound className="size-3" />
                          )}
                          {acc.platform === 'spotify' ? '编辑备注' : '更新凭证'}
                        </Button>

                        {isLocalMediaPlatform(acc.platform) && (
                          <Button
                            variant="ghost"
                            size="xs"
                            loading={retryingAccountId === acc.id}
                            onClick={() => handleRetryAccountNotFound(acc)}
                            className="text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50"
                            title="触发本地曲库扫描，并立即回补指向此服务器的全部缺失曲目"
                          >
                            {retryingAccountId !== acc.id && <RotateCcw className="size-3" />}
                            {retryingAccountId === acc.id ? '扫库回补中...' : '扫库并回补缺曲'}
                          </Button>
                        )}

                        {acc.platform === 'spotify' && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => handleReauthSpotify(acc.id)}
                            className={
                              acc.healthStatus !== 'ACTIVE'
                                ? 'bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950/80'
                                : undefined
                            }
                          >
                            <KeyRound className="size-3" />
                            重授 OAuth
                          </Button>
                        )}

                        {acc.platform === 'tidal' && acc.authMode === 'oauth' && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => handleReauthTidal(acc.id)}
                            className={
                              acc.healthStatus !== 'ACTIVE'
                                ? 'bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950/80'
                                : undefined
                            }
                          >
                            <KeyRound className="size-3" />
                            重授 OAuth
                          </Button>
                        )}
                      </div>

                      <Button
                        variant="ghost"
                        size="xs"
                        loading={deletingId === acc.id}
                        onClick={() => handleDelete(acc.id, acc.displayName)}
                        className="text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                      >
                        {deletingId !== acc.id && <Trash2 className="size-3" />}
                        删除
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Modal: In-Place Credential & Metadata Update */}
      <Modal
        open={Boolean(editModalAcc)}
        onClose={() => setEditModalAcc(null)}
        title={`更新账号凭证 · ${editModalAcc?.displayName ?? ''}`}
        description="原位更新凭证不会删除任何已绑定的同步规则与曲目映射记录。"
        size="lg"
      >
        {editModalAcc && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveAccountEdit();
            }}
            className="space-y-4"
          >
            <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-zinc-400">
              <span>若仅修改备注或地区，下方凭证框留空即可保持现有凭证不变。</span>
              <PlatformBadge platform={editModalAcc.platform} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="账号备注名" htmlFor="edit-acc-name">
                <Input
                  id="edit-acc-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
              </FormField>

              {(editModalAcc.platform === 'qqmusic' ||
                editModalAcc.platform === 'netease' ||
                editModalAcc.platform === 'youtube_music') && (
                <FormField label="接入模式" htmlFor="edit-acc-mode">
                  <Select
                    id="edit-acc-mode"
                    value={editMode}
                    onChange={(e) => setEditMode(e.target.value as 'public_only' | 'cookie')}
                  >
                    <option value="cookie">Cookie 完整读写模式</option>
                    <option value="public_only">公开歌单只读模式</option>
                  </Select>
                </FormField>
              )}

              {editModalAcc.platform === 'apple_music' && (
                <FormField label="账号区域 (Storefront)" htmlFor="edit-am-storefront">
                  <Select
                    id="edit-am-storefront"
                    value={editRegion}
                    onChange={(e) => setEditRegion(e.target.value)}
                  >
                    <option value="cn">cn (中国大陆)</option>
                    <option value="us">us (美国)</option>
                    <option value="hk">hk (香港)</option>
                    <option value="tw">tw (台湾)</option>
                    <option value="jp">jp (日本)</option>
                    <option value="gb">gb (英国)</option>
                  </Select>
                </FormField>
              )}

              {editModalAcc.platform === 'spotify' && (
                <FormField
                  label="Spotify Client ID（可选更新）"
                  htmlFor="edit-sp-client"
                  help="留空保持当前 Client ID"
                >
                  <Input
                    id="edit-sp-client"
                    mono
                    value={editClientId}
                    onChange={(e) => setEditClientId(e.target.value)}
                    placeholder="留空不修改"
                  />
                </FormField>
              )}
            </div>

            {editModalAcc.platform === 'qqmusic' && editMode === 'cookie' && (
              <>
                <FormField
                  label="新 QQ 音乐 Cookie（留空保留旧凭证）"
                  htmlFor="edit-qq-cookie"
                  help="需包含 uin 与 qm_keyst 字段；从 y.qq.com 登录后 F12 复制。"
                >
                  <Textarea
                    id="edit-qq-cookie"
                    mono
                    rows={3}
                    value={editCookie}
                    onChange={(e) => setEditCookie(e.target.value)}
                    placeholder="留空不修改，或粘贴最新完整 Cookie..."
                  />
                </FormField>
                <FormField label="QQ 号 / uin（可选）" htmlFor="edit-qq-uin">
                  <Input
                    id="edit-qq-uin"
                    mono
                    value={editExtraId}
                    onChange={(e) => setEditExtraId(e.target.value)}
                    placeholder="留空自动从 Cookie 解析"
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'netease' && editMode === 'cookie' && (
              <>
                <FormField
                  label="新网易云音乐 Cookie（留空保留旧凭证）"
                  htmlFor="edit-ne-cookie"
                  help="需包含 MUSIC_U（建议连同 __csrf 一起复制）。"
                >
                  <Textarea
                    id="edit-ne-cookie"
                    mono
                    rows={3}
                    value={editCookie}
                    onChange={(e) => setEditCookie(e.target.value)}
                    placeholder="留空不修改，或粘贴最新 MUSIC_U=... Cookie..."
                  />
                </FormField>
                <FormField label="用户 UID（可选）" htmlFor="edit-ne-uid">
                  <Input
                    id="edit-ne-uid"
                    mono
                    value={editExtraId}
                    onChange={(e) => setEditExtraId(e.target.value)}
                    placeholder="留空自动从登录态解析"
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'youtube_music' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="曲库地区（gl）" htmlFor="edit-ytm-region">
                    <Select
                      id="edit-ytm-region"
                      value={editRegion}
                      onChange={(e) => setEditRegion(e.target.value)}
                    >
                      <option value="US">美国 (US)</option>
                      <option value="HK">香港 (HK)</option>
                      <option value="TW">台湾 (TW)</option>
                      <option value="JP">日本 (JP)</option>
                      <option value="SG">新加坡 (SG)</option>
                      <option value="GB">英国 (GB)</option>
                      <option value="KR">韩国 (KR)</option>
                    </Select>
                  </FormField>
                  {editMode === 'cookie' && (
                    <FormField label="Google 账号索引（X-Goog-AuthUser）" htmlFor="edit-ytm-authuser">
                      <Input
                        id="edit-ytm-authuser"
                        mono
                        value={editExtraId}
                        onChange={(e) => setEditExtraId(e.target.value)}
                        placeholder="0"
                      />
                    </FormField>
                  )}
                </div>
                {editMode === 'cookie' && (
                  <FormField
                    label="新 Copy as cURL 或 Cookie（留空保留旧凭证）"
                    htmlFor="edit-ytm-cookie"
                    help="需包含 SAPISID 字段；推荐直接从 music.youtube.com Network 面板 Copy as cURL。"
                  >
                    <Textarea
                      id="edit-ytm-cookie"
                      mono
                      rows={3}
                      value={editCookie}
                      onChange={(e) => setEditCookie(e.target.value)}
                      placeholder="留空不修改，或粘贴最新 cURL / Cookie..."
                    />
                  </FormField>
                )}
              </>
            )}

            {editModalAcc.platform === 'apple_music' && (
              <>
                <FormField label="优先语言 (l 参数)" htmlFor="edit-am-locale">
                  <Select
                    id="edit-am-locale"
                    value={editLocale}
                    onChange={(e) => setEditLocale(e.target.value)}
                  >
                    <option value="zh-Hans-CN">zh-Hans-CN (简中)</option>
                    <option value="zh-Hant-TW">zh-Hant-TW (繁中)</option>
                    <option value="en-US">en-US (英文)</option>
                    <option value="ja-JP">ja-JP (日文)</option>
                  </Select>
                </FormField>
                <FormField
                  label="新 Authorization Bearer Token（留空保留旧值）"
                  htmlFor="edit-am-dev"
                >
                  <Textarea
                    id="edit-am-dev"
                    mono
                    rows={2}
                    value={editDevToken}
                    onChange={(e) => setEditDevToken(e.target.value)}
                    placeholder="留空不修改，或粘贴 Bearer eyJhbGci..."
                  />
                </FormField>
                <FormField
                  label="新 Media-User-Token（留空保留旧值）"
                  htmlFor="edit-am-user"
                >
                  <Textarea
                    id="edit-am-user"
                    mono
                    rows={2}
                    value={editUserToken}
                    onChange={(e) => setEditUserToken(e.target.value)}
                    placeholder="留空不修改，或粘贴最新 Media-User-Token..."
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'navidrome' && (
              <>
                <FormField
                  label="服务器地址（留空保留旧地址）"
                  htmlFor="edit-nd-url"
                >
                  <Input
                    id="edit-nd-url"
                    mono
                    value={editServerUrl}
                    onChange={(e) => setEditServerUrl(e.target.value)}
                    placeholder="http://192.168.1.x:4533"
                  />
                </FormField>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="新用户名（留空保持不变）" htmlFor="edit-nd-user">
                    <Input
                      id="edit-nd-user"
                      value={editUsername}
                      onChange={(e) => setEditUsername(e.target.value)}
                      placeholder="留空不修改"
                    />
                  </FormField>
                  <FormField label="新密码（留空保持不变）" htmlFor="edit-nd-pwd">
                    <Input
                      id="edit-nd-pwd"
                      type="password"
                      value={editPassword}
                      onChange={(e) => setEditPassword(e.target.value)}
                      placeholder="留空不修改"
                    />
                  </FormField>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-700 dark:text-zinc-300">
                    使用旧版明文鉴权（仅极老 Subsonic 服务器需要）
                  </span>
                  <Switch
                    checked={editUseLegacyAuth}
                    onChange={(next) => {
                      setEditUseLegacyAuth(next);
                      setEditUseLegacyAuthDirty(true);
                    }}
                    ariaLabel="使用旧版明文鉴权"
                  />
                </div>
              </>
            )}

            {editModalAcc.platform === 'jellyfin' && (
              <>
                <FormField
                  label="服务器地址（留空保留旧地址）"
                  htmlFor="edit-jf-url"
                >
                  <Input
                    id="edit-jf-url"
                    mono
                    value={editServerUrl}
                    onChange={(e) => setEditServerUrl(e.target.value)}
                    placeholder="http://192.168.1.x:8096"
                  />
                </FormField>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    鉴权方式
                  </span>
                  <SegmentedControl
                    value={editJellyfinAuthMode}
                    onChange={setEditJellyfinAuthMode}
                    options={[
                      { value: 'api_key', label: 'API Key 推荐' },
                      { value: 'password', label: '账号密码登录' },
                    ]}
                  />
                </div>
                {editJellyfinAuthMode === 'api_key' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField label="新 API Key（留空保持不变）" htmlFor="edit-jf-apikey">
                      <Input
                        id="edit-jf-apikey"
                        type="password"
                        mono
                        value={editApiKey}
                        onChange={(e) => setEditApiKey(e.target.value)}
                        placeholder="留空不修改"
                      />
                    </FormField>
                    <FormField label="新 User ID（可选，留空不变）" htmlFor="edit-jf-userid">
                      <Input
                        id="edit-jf-userid"
                        mono
                        value={editExtraId}
                        onChange={(e) => setEditExtraId(e.target.value)}
                        placeholder="留空不修改"
                      />
                    </FormField>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField label="新用户名（留空保持不变）" htmlFor="edit-jf-user">
                      <Input
                        id="edit-jf-user"
                        value={editUsername}
                        onChange={(e) => setEditUsername(e.target.value)}
                        placeholder="留空不修改"
                      />
                    </FormField>
                    <FormField label="新密码（留空保持不变）" htmlFor="edit-jf-pwd">
                      <Input
                        id="edit-jf-pwd"
                        type="password"
                        value={editPassword}
                        onChange={(e) => setEditPassword(e.target.value)}
                        placeholder="留空不修改"
                      />
                    </FormField>
                  </div>
                )}
              </>
            )}

            {editModalAcc.platform === 'plex' && (
              <>
                <FormField
                  label="服务器地址（留空保留旧地址）"
                  htmlFor="edit-px-url"
                >
                  <Input
                    id="edit-px-url"
                    mono
                    value={editServerUrl}
                    onChange={(e) => setEditServerUrl(e.target.value)}
                    placeholder="http://192.168.1.x:32400"
                  />
                </FormField>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="新 X-Plex-Token（留空保持不变）" htmlFor="edit-px-token">
                    <Input
                      id="edit-px-token"
                      type="password"
                      mono
                      value={editToken}
                      onChange={(e) => setEditToken(e.target.value)}
                      placeholder="留空不修改"
                    />
                  </FormField>
                  <FormField
                    label="音乐库分区 ID（可选，留空不变）"
                    htmlFor="edit-px-section"
                  >
                    <Input
                      id="edit-px-section"
                      mono
                      value={editMusicSectionId}
                      onChange={(e) => setEditMusicSectionId(e.target.value)}
                      placeholder="留空不修改"
                    />
                  </FormField>
                </div>
              </>
            )}

            {editModalAcc.platform === 'tidal' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="曲库区域 (Country Code)" htmlFor="edit-td-country">
                    <Select
                      id="edit-td-country"
                      value={editCountryCode}
                      onChange={(e) => setEditCountryCode(e.target.value)}
                    >
                      {TIDAL_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <FormField
                    label="新 Client ID（可选，留空不变）"
                    htmlFor="edit-td-client"
                  >
                    <Input
                      id="edit-td-client"
                      mono
                      value={editClientId}
                      onChange={(e) => setEditClientId(e.target.value)}
                      placeholder="留空不修改"
                    />
                  </FormField>
                </div>
                <FormField
                  label="新 Tidal Access Token（留空保留旧凭证）"
                  htmlFor="edit-td-access"
                >
                  <Textarea
                    id="edit-td-access"
                    mono
                    rows={3}
                    value={editAccessToken}
                    onChange={(e) => setEditAccessToken(e.target.value)}
                    placeholder="留空不修改，或粘贴最新 Access Token..."
                  />
                </FormField>
                <FormField
                  label="新 Refresh Token（可选，留空保留旧值）"
                  htmlFor="edit-td-refresh"
                >
                  <Input
                    id="edit-td-refresh"
                    type="password"
                    mono
                    value={editRefreshToken}
                    onChange={(e) => setEditRefreshToken(e.target.value)}
                    placeholder="留空不修改"
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'deezer' && (
              <>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    接入模式
                  </span>
                  <SegmentedControl
                    value={editDeezerMode}
                    onChange={setEditDeezerMode}
                    options={[
                      { value: 'arl', label: 'ARL Cookie（推荐）' },
                      { value: 'public_only', label: '公开歌单只读' },
                      { value: 'token', label: '旧版 Token' },
                    ]}
                  />
                </div>
                {editDeezerMode === 'arl' && (
                  <FormField
                    label="新 Deezer arl Cookie（留空保留旧凭证）"
                    htmlFor="edit-dz-arl"
                  >
                    <Textarea
                      id="edit-dz-arl"
                      mono
                      rows={3}
                      value={editArl}
                      onChange={(e) => setEditArl(e.target.value)}
                      placeholder="留空不修改，或粘贴最新 arl Value"
                    />
                  </FormField>
                )}
                {editDeezerMode === 'token' && (
                  <FormField
                    label="新 Deezer Access Token（留空保留旧凭证）"
                    htmlFor="edit-dz-token"
                  >
                    <Input
                      id="edit-dz-token"
                      type="password"
                      mono
                      value={editAccessToken}
                      onChange={(e) => setEditAccessToken(e.target.value)}
                      placeholder="留空不修改，或粘贴最新 Access Token"
                    />
                  </FormField>
                )}
              </>
            )}

            {editModalAcc.platform === 'qobuz' && (
              <>
                <FormField
                  label="新 Qobuz App ID（留空保持不变）"
                  htmlFor="edit-qb-appid"
                >
                  <Input
                    id="edit-qb-appid"
                    mono
                    value={editAppId}
                    onChange={(e) => setEditAppId(e.target.value)}
                    placeholder="留空不修改"
                  />
                </FormField>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    凭证更新方式
                  </span>
                  <SegmentedControl
                    value={editQobuzMode}
                    onChange={setEditQobuzMode}
                    options={[
                      { value: 'token', label: '直接更新 User Auth Token' },
                      { value: 'login', label: '邮箱密码重新换取 Token' },
                    ]}
                  />
                </div>
                {editQobuzMode === 'token' ? (
                  <FormField
                    label="新 User Auth Token（留空保持不变）"
                    htmlFor="edit-qb-token"
                  >
                    <Input
                      id="edit-qb-token"
                      type="password"
                      mono
                      value={editUserAuthToken}
                      onChange={(e) => setEditUserAuthToken(e.target.value)}
                      placeholder="留空不修改"
                    />
                  </FormField>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      密码仅用于一次性向 Qobuz 换取新的 User Auth Token，不会保存在本地数据库。
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField label="Qobuz 邮箱" htmlFor="edit-qb-email">
                        <Input
                          id="edit-qb-email"
                          type="email"
                          value={editEmail}
                          onChange={(e) => setEditEmail(e.target.value)}
                          placeholder="name@example.com"
                        />
                      </FormField>
                      <FormField label="Qobuz 密码" htmlFor="edit-qb-pwd">
                        <Input
                          id="edit-qb-pwd"
                          type="password"
                          value={editPassword}
                          onChange={(e) => setEditPassword(e.target.value)}
                          placeholder="输入密码以换取新 Token"
                        />
                      </FormField>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={savingEdit}
                onClick={() => setEditModalAcc(null)}
              >
                取消
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={savingEdit}>
                {savingEdit ? '校验并保存中...' : '保存并重新校验'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: 2-Step Wizard for Existing Spotify Account Web Search Token */}
      <Modal
        open={Boolean(webTokenModalAcc)}
        onClose={() => setWebTokenModalAcc(null)}
        title={`Spotify 网页搜索加速 · ${webTokenModalAcc?.displayName ?? ''}`}
        description="适合首次迁移大歌单；过期后自动回退至 Deezer/iTunes 免费预匹配模式。"
        size="lg"
      >
        <div className="space-y-4">
          <StepWizard
            steps={modalSteps}
            currentStep={modalStep}
            onStepChange={setModalStep}
            finalAction={
              <div className="flex items-center gap-2">
                {webTokenModalAcc?.hasWebSearchToken && (
                  <Button
                    type="button"
                    variant="danger-soft"
                    size="sm"
                    loading={savingWebToken}
                    onClick={() => handleSaveModalWebToken('')}
                  >
                    清除加速 Token
                  </Button>
                )}
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  loading={savingWebToken}
                  disabled={!modalWebToken.trim()}
                  onClick={() => handleSaveModalWebToken(modalWebToken)}
                >
                  校验并保存
                </Button>
              </div>
            }
          />
        </div>
      </Modal>
    </div>
  );
}
