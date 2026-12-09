import { useEffect, useState } from 'react';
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
import { getPlatformLabel, HealthBadge, PlatformBadge } from '../components/Badges';
import { PlatformLogo } from '../components/PlatformLogos';
import { localizeHealthMessage, useI18n } from '../lib/i18n';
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
  { value: 'US', zh: 'US (美国)', en: 'US (United States)' },
  { value: 'GB', zh: 'GB (英国)', en: 'GB (United Kingdom)' },
  { value: 'JP', zh: 'JP (日本)', en: 'JP (Japan)' },
  { value: 'HK', zh: 'HK (香港)', en: 'HK (Hong Kong)' },
  { value: 'TW', zh: 'TW (台湾)', en: 'TW (Taiwan)' },
  { value: 'DE', zh: 'DE (德国)', en: 'DE (Germany)' },
  { value: 'FR', zh: 'FR (法国)', en: 'FR (France)' },
  { value: 'CA', zh: 'CA (加拿大)', en: 'CA (Canada)' },
  { value: 'AU', zh: 'AU (澳大利亚)', en: 'AU (Australia)' },
  { value: 'SG', zh: 'SG (新加坡)', en: 'SG (Singapore)' },
];

const APPLE_STOREFRONT_OPTIONS = [
  { value: 'cn', zh: 'cn (中国大陆)', en: 'cn (China Mainland)' },
  { value: 'us', zh: 'us (美国)', en: 'us (United States)' },
  { value: 'hk', zh: 'hk (香港)', en: 'hk (Hong Kong)' },
  { value: 'tw', zh: 'tw (台湾)', en: 'tw (Taiwan)' },
  { value: 'jp', zh: 'jp (日本)', en: 'jp (Japan)' },
  { value: 'gb', zh: 'gb (英国)', en: 'gb (United Kingdom)' },
];

const APPLE_LOCALE_OPTIONS = [
  { value: 'zh-Hans-CN', zh: 'zh-Hans-CN (简中)', en: 'zh-Hans-CN (Simplified Chinese)' },
  { value: 'zh-Hant-TW', zh: 'zh-Hant-TW (繁中)', en: 'zh-Hant-TW (Traditional Chinese)' },
  { value: 'en-US', zh: 'en-US (英文)', en: 'en-US (English)' },
  { value: 'ja-JP', zh: 'ja-JP (日文)', en: 'ja-JP (Japanese)' },
];

const YTM_REGION_OPTIONS = [
  { value: 'US', zh: '美国 (US)', en: 'United States (US)' },
  { value: 'HK', zh: '香港 (HK)', en: 'Hong Kong (HK)' },
  { value: 'TW', zh: '台湾 (TW)', en: 'Taiwan (TW)' },
  { value: 'JP', zh: '日本 (JP)', en: 'Japan (JP)' },
  { value: 'SG', zh: '新加坡 (SG)', en: 'Singapore (SG)' },
  { value: 'GB', zh: '英国 (GB)', en: 'United Kingdom (GB)' },
  { value: 'KR', zh: '韩国 (KR)', en: 'South Korea (KR)' },
];

const ONLINE_PLATFORM_CATALOG: Array<{
  id: Platform;
  labelZh: string;
  labelEn: string;
  authSummaryZh: string;
  authSummaryEn: string;
}> = [
  {
    id: 'spotify',
    labelZh: 'Spotify',
    labelEn: 'Spotify',
    authSummaryZh: 'OAuth 授权',
    authSummaryEn: 'OAuth',
  },
  {
    id: 'qqmusic',
    labelZh: 'QQ 音乐',
    labelEn: 'QQ Music',
    authSummaryZh: '公开 · Cookie',
    authSummaryEn: 'Public · Cookie',
  },
  {
    id: 'netease',
    labelZh: '网易云音乐',
    labelEn: 'NetEase Music',
    authSummaryZh: '公开 · Cookie',
    authSummaryEn: 'Public · Cookie',
  },
  {
    id: 'apple_music',
    labelZh: 'Apple Music',
    labelEn: 'Apple Music',
    authSummaryZh: 'Web Token',
    authSummaryEn: 'Web Token',
  },
  {
    id: 'youtube_music',
    labelZh: 'YouTube Music',
    labelEn: 'YouTube Music',
    authSummaryZh: '公开 · Cookie / cURL',
    authSummaryEn: 'Public · Cookie / cURL',
  },
  {
    id: 'tidal',
    labelZh: 'Tidal',
    labelEn: 'Tidal',
    authSummaryZh: 'Token · OAuth 2.0',
    authSummaryEn: 'Token · OAuth 2.0',
  },
  {
    id: 'deezer',
    labelZh: 'Deezer',
    labelEn: 'Deezer',
    authSummaryZh: 'ARL · 公开只读',
    authSummaryEn: 'ARL · Public Read',
  },
  {
    id: 'qobuz',
    labelZh: 'Qobuz',
    labelEn: 'Qobuz',
    authSummaryZh: 'Token · 邮箱登录',
    authSummaryEn: 'Token · Email Login',
  },
];

const LOCAL_PLATFORM_CATALOG: Array<{
  id: Platform;
  labelZh: string;
  labelEn: string;
  authSummaryZh: string;
  authSummaryEn: string;
}> = [
  {
    id: 'navidrome',
    labelZh: 'Navidrome',
    labelEn: 'Navidrome',
    authSummaryZh: 'OpenSubsonic · 零限流',
    authSummaryEn: 'OpenSubsonic · No Limits',
  },
  {
    id: 'jellyfin',
    labelZh: 'Jellyfin / Emby',
    labelEn: 'Jellyfin / Emby',
    authSummaryZh: 'API Key · 账号密码',
    authSummaryEn: 'API Key · Password',
  },
  {
    id: 'plex',
    labelZh: 'Plex',
    labelEn: 'Plex',
    authSummaryZh: 'X-Plex-Token · 零限流',
    authSummaryEn: 'X-Plex-Token · No Limits',
  },
];

const TOTAL_PLATFORM_COUNT = ONLINE_PLATFORM_CATALOG.length + LOCAL_PLATFORM_CATALOG.length;

export function AccountsPage({ accounts, onRefresh, onNotify }: Props) {
  const { t, isEn } = useI18n();
  const [activePlatform, setActivePlatform] = useState<Platform>('spotify');
  const [stepIndex, setStepIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [retryingAccountId, setRetryingAccountId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // QQ Music form
  const [qqName, setQqName] = useState(() => (isEn ? 'My QQ Music' : '我的 QQ 音乐'));
  const [qqMode, setQqMode] = useState<'public_only' | 'cookie'>('public_only');
  const [qqCookie, setQqCookie] = useState('');
  const [qqUin, setQqUin] = useState('');

  // NetEase Cloud Music form
  const [neName, setNeName] = useState(() => (isEn ? 'My NetEase Music' : '我的网易云音乐'));
  const [neMode, setNeMode] = useState<'public_only' | 'cookie'>('public_only');
  const [neCookie, setNeCookie] = useState('');
  const [neUserId, setNeUserId] = useState('');

  // Apple Music Web Token form
  const [amName, setAmName] = useState(() => (isEn ? 'My Apple Music' : '我的 Apple Music'));
  const [amDevToken, setAmDevToken] = useState('');
  const [amUserToken, setAmUserToken] = useState('');
  const [amStorefront, setAmStorefront] = useState('us');
  const [amLocale, setAmLocale] = useState('zh-Hans-CN');

  // YouTube Music form
  const [ytmName, setYtmName] = useState(() => (isEn ? 'My YouTube Music' : '我的 YouTube Music'));
  const [ytmMode, setYtmMode] = useState<'public_only' | 'cookie'>('cookie');
  const [ytmCookieOrCurl, setYtmCookieOrCurl] = useState('');
  const [ytmAuthUser, setYtmAuthUser] = useState('0');
  const [ytmRegion, setYtmRegion] = useState('US');

  // Spotify form
  const [spName, setSpName] = useState(() => (isEn ? 'My Spotify' : '我的 Spotify'));
  const [spClientId, setSpClientId] = useState('');
  const [spEnableWebAccel, setSpEnableWebAccel] = useState(false);
  const [spWebSearchToken, setSpWebSearchToken] = useState('');

  // Tidal form
  const [tdName, setTdName] = useState(() => (isEn ? 'My Tidal' : '我的 Tidal'));
  const [tdMode, setTdMode] = useState<'token' | 'oauth'>('token');
  const [tdAccessToken, setTdAccessToken] = useState('');
  const [tdRefreshToken, setTdRefreshToken] = useState('');
  const [tdClientId, setTdClientId] = useState('');
  const [tdCountryCode, setTdCountryCode] = useState('US');

  // Deezer form
  const [dzName, setDzName] = useState(() => (isEn ? 'My Deezer' : '我的 Deezer'));
  const [dzMode, setDzMode] = useState<'arl' | 'public_only' | 'token'>('arl');
  const [dzArl, setDzArl] = useState('');
  const [dzAccessToken, setDzAccessToken] = useState('');

  // Qobuz form
  const [qbName, setQbName] = useState(() => (isEn ? 'My Qobuz' : '我的 Qobuz'));
  const [qbMode, setQbMode] = useState<'token' | 'login'>('token');
  const [qbAppId, setQbAppId] = useState('');
  const [qbUserAuthToken, setQbUserAuthToken] = useState('');
  const [qbEmail, setQbEmail] = useState('');
  const [qbPassword, setQbPassword] = useState('');

  // Navidrome / OpenSubsonic form
  const [ndName, setNdName] = useState(() => (isEn ? 'My Navidrome' : '我的 Navidrome'));
  const [ndServerUrl, setNdServerUrl] = useState('');
  const [ndUsername, setNdUsername] = useState('');
  const [ndPassword, setNdPassword] = useState('');
  const [ndLegacyAuth, setNdLegacyAuth] = useState(false);

  // Jellyfin / Emby form
  const [jfName, setJfName] = useState(() => (isEn ? 'My Jellyfin' : '我的 Jellyfin'));
  const [jfServerUrl, setJfServerUrl] = useState('');
  const [jfAuthMode, setJfAuthMode] = useState<'api_key' | 'password'>('api_key');
  const [jfApiKey, setJfApiKey] = useState('');
  const [jfUserId, setJfUserId] = useState('');
  const [jfUsername, setJfUsername] = useState('');
  const [jfPassword, setJfPassword] = useState('');

  // Plex form
  const [pxName, setPxName] = useState(() => (isEn ? 'My Plex' : '我的 Plex'));
  const [pxServerUrl, setPxServerUrl] = useState('');
  const [pxToken, setPxToken] = useState('');
  const [pxMusicSectionId, setPxMusicSectionId] = useState('');

  useEffect(() => {
    setQqName((prev) => (prev === '我的 QQ 音乐' || prev === 'My QQ Music' ? (isEn ? 'My QQ Music' : '我的 QQ 音乐') : prev));
    setNeName((prev) => (prev === '我的网易云音乐' || prev === 'My NetEase Music' ? (isEn ? 'My NetEase Music' : '我的网易云音乐') : prev));
    setAmName((prev) => (prev === '我的 Apple Music' || prev === 'My Apple Music' ? (isEn ? 'My Apple Music' : '我的 Apple Music') : prev));
    setYtmName((prev) => (prev === '我的 YouTube Music' || prev === 'My YouTube Music' ? (isEn ? 'My YouTube Music' : '我的 YouTube Music') : prev));
    setSpName((prev) => (prev === '我的 Spotify' || prev === 'My Spotify' ? (isEn ? 'My Spotify' : '我的 Spotify') : prev));
    setTdName((prev) => (prev === '我的 Tidal' || prev === 'My Tidal' ? (isEn ? 'My Tidal' : '我的 Tidal') : prev));
    setDzName((prev) => (prev === '我的 Deezer' || prev === 'My Deezer' ? (isEn ? 'My Deezer' : '我的 Deezer') : prev));
    setQbName((prev) => (prev === '我的 Qobuz' || prev === 'My Qobuz' ? (isEn ? 'My Qobuz' : '我的 Qobuz') : prev));
    setNdName((prev) => (prev === '我的 Navidrome' || prev === 'My Navidrome' ? (isEn ? 'My Navidrome' : '我的 Navidrome') : prev));
    setJfName((prev) => (prev === '我的 Jellyfin' || prev === 'My Jellyfin' ? (isEn ? 'My Jellyfin' : '我的 Jellyfin') : prev));
    setPxName((prev) => (prev === '我的 Plex' || prev === 'My Plex' ? (isEn ? 'My Plex' : '我的 Plex') : prev));
  }, [isEn]);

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
        t(
          `已更新「${updated.displayName}」：${updated.healthMessage ?? updated.healthStatus}`,
          `Updated "${updated.displayName}": ${localizeHealthMessage(updated.healthMessage, true) || updated.healthStatus}`,
        ),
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
        displayName: qqName.trim() || t('accounts.myQqMusic'),
        mode: qqMode,
        cookie: qqMode === 'cookie' ? qqCookie : undefined,
        uin: qqMode === 'cookie' ? qqUin : undefined,
      });
      setQqCookie('');
      setStepIndex(0);
      await onRefresh();
      onNotify(t('accounts.qqMusicAccountAdded'));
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
        displayName: neName.trim() || t('accounts.myNeteaseMusic'),
        mode: neMode,
        cookie: neMode === 'cookie' ? neCookie : undefined,
        userId: neMode === 'cookie' ? neUserId : undefined,
      });
      setNeCookie('');
      setStepIndex(0);
      await onRefresh();
      onNotify(t('accounts.neteaseMusicAccountAdded'));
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
        displayName: amName.trim() || t('accounts.myAppleMusic'),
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
      onNotify(
        t('accounts.appleMusicAccountAdded'),
      );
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
        displayName: ytmName.trim() || t('accounts.myYoutubeMusic'),
        mode: ytmMode,
        cookieOrCurl: ytmMode === 'cookie' ? ytmCookieOrCurl : undefined,
        authUser: ytmMode === 'cookie' ? ytmAuthUser.trim() || '0' : undefined,
        region: ytmRegion,
        language: 'zh-CN',
      });
      setYtmCookieOrCurl('');
      setStepIndex(0);
      await onRefresh();
      onNotify(
        t('accounts.youtubeMusicAccountAdded'),
      );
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
        displayName: spName.trim() || t('accounts.mySpotify'),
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
        t(
          `Navidrome「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
          `Connected Navidrome "${created.displayName}": ${localizeHealthMessage(created.healthMessage, true) || created.healthStatus}`,
        ),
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
        t(
          `Jellyfin「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
          `Connected Jellyfin "${created.displayName}": ${localizeHealthMessage(created.healthMessage, true) || created.healthStatus}`,
        ),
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
        t(
          `Plex「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
          `Connected Plex "${created.displayName}": ${localizeHealthMessage(created.healthMessage, true) || created.healthStatus}`,
        ),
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
        t(
          `Tidal「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
          `Connected Tidal "${created.displayName}": ${localizeHealthMessage(created.healthMessage, true) || created.healthStatus}`,
        ),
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
        t(
          `Deezer「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
          `Connected Deezer "${created.displayName}": ${localizeHealthMessage(created.healthMessage, true) || created.healthStatus}`,
        ),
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
        t(
          `Qobuz「${created.displayName}」连接成功：${created.healthMessage ?? created.healthStatus}`,
          `Connected Qobuz "${created.displayName}": ${localizeHealthMessage(created.healthMessage, true) || created.healthStatus}`,
        ),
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
      onNotify(
        t(
          `${updated.displayName}：${updated.healthMessage ?? updated.healthStatus}`,
          `${updated.displayName}: ${localizeHealthMessage(updated.healthMessage, true) || updated.healthStatus}`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCheckingId(null);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (
      !confirm(
        t('accounts.deleteAccountAndAll', { name }),
      )
    )
      return;
    setDeletingId(id);
    try {
      await api.deleteAccount(id);
      await onRefresh();
      onNotify(t('accounts.deletedAccount', { name }));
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
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseSpotifySearchStrategy'),
      subtitle: t('accounts.playlistWritesAlwaysUse'),
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title={t('accounts.standardQuotaSaver')}
            tag={t('accounts.recommended')}
            selected={!spEnableWebAccel}
            onClick={() => setSpEnableWebAccel(false)}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.dailyIncrementalSyncA'),
              },
              {
                label: t('accounts.how'),
                text: t('accounts.freeDeezerItunesPre'),
              },
              {
                label: t('accounts.upkeep'),
                text: t('accounts.autoRefreshingOauthZero'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.webSearchAcceleration')}
            tag={t('accounts.bulkMigration')}
            selected={spEnableWebAccel}
            onClick={() => setSpEnableWebAccel(true)}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.initialBulkMigrationOf'),
              },
              {
                label: t('accounts.how'),
                text: t('accounts.searchesViaWebQuota'),
              },
              {
                label: t('accounts.expiry'),
                text: t('accounts.valid1HourAuto'),
              },
            ]}
          />
        </div>
      ),
    },
    {
      key: 'sp-dashboard',
      shortTitle: t('accounts.createApp'),
      title: t('accounts.createAPersonalApp'),
      subtitle: t('accounts.openTheDeveloperDashboard'),
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://developer.spotify.com/dashboard"
              target="_blank"
              rel="noreferrer"
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
            >
              {t('accounts.openSpotifyDashboard')}
            </a>
            <span>{t('accounts.redirectUri')}</span>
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
            shortTitle: t('accounts.searchCurl'),
            title: t('accounts.copyAnyQueryRequest'),
            subtitle: t('accounts.signInAtOpen'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://open.spotify.com/search"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    {t('accounts.openOpenSpotifyCom')}
                  </a>
                  <span>{t('accounts.filter')}</span>
                  <CopyChip value="pathfinder" />
                </div>
                <SpotifyCurlMockup />
                <FormField
                  label={t('accounts.pasteFullCopyAs')}
                  htmlFor="sp-web-token"
                  help={t('accounts.automaticallyExtractsAuthorizationClient')}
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
      shortTitle: t('accounts.authorize'),
      title: t('accounts.enterClientIdAnd'),
      subtitle: t('accounts.onlyThe32Char'),
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label={t('accounts.accountLabel')} htmlFor="sp-name">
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
              placeholder={t('accounts.paste32CharClient')}
            />
          </FormField>
        </div>
      ),
    },
  ];

  const qqSteps: WizardStep[] = [
    {
      key: 'qq-mode',
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseQqMusicConnection'),
      subtitle: t('accounts.choosePublicModeOn'),
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title={t('accounts.publicPlaylistsMode')}
            tag={t('accounts.noLogin')}
            selected={qqMode === 'public_only'}
            onClick={() => setQqMode('public_only')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.readingPublicQqPlaylists'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.noLoginRequiredNever'),
              },
              {
                label: t('accounts.limits'),
                text: t('accounts.publicPlaylistsOnlyRead'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.cookieLoginMode')}
            tag={t('accounts.readWrite')}
            selected={qqMode === 'cookie'}
            onClick={() => setQqMode('cookie')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.privatePlaylistsLikedSongs'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.automaticallyListsAllPersonal'),
              },
              {
                label: t('accounts.expiry'),
                text: t('accounts.validForWeeksPaste'),
              },
            ]}
          />
        </div>
      ),
    },
    ...(qqMode === 'public_only'
      ? [
          {
            key: 'qq-pub-finish',
            shortTitle: t('accounts.saveAccount'),
            title: t('accounts.savePublicPlaylistAccount'),
            subtitle: t('accounts.afterSavingGoTo'),
            body: (
              <div className="space-y-4">
                <QQPlaylistMockup />
                <FormField label={t('accounts.accountLabel')} htmlFor="qq-name-pub">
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
            shortTitle: t('accounts.getCookie'),
            title: t('accounts.copyCookieFromQq'),
            subtitle: t('accounts.signInAtY'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://y.qq.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    {t('accounts.openYQqCom')}
                  </a>
                  <span>{t('accounts.filter')}</span>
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
            shortTitle: t('accounts.pasteVerify'),
            title: t('accounts.pasteCookieAndVerify'),
            subtitle: t('accounts.automaticallyExtractsUinAnd'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="qq-name">
                    <Input
                      id="qq-name"
                      value={qqName}
                      onChange={(e) => setQqName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label={t('accounts.qqIdUinOptional')} htmlFor="qq-uin">
                    <Input
                      id="qq-uin"
                      mono
                      value={qqUin}
                      onChange={(e) => setQqUin(e.target.value)}
                      placeholder={t('accounts.leaveBlankToAuto')}
                    />
                  </FormField>
                </div>
                <FormField label={t('accounts.fullCookie')} htmlFor="qq-cookie">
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
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseNeteaseMusicConnection'),
      subtitle: t('accounts.choosePublicModeOn2'),
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title={t('accounts.publicPlaylistsMode')}
            tag={t('accounts.noLogin')}
            selected={neMode === 'public_only'}
            onClick={() => setNeMode('public_only')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.readingPublicNeteasePlaylists'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.noLoginRequiredNever2'),
              },
              {
                label: t('accounts.limits'),
                text: t('accounts.publicPlaylistsOnlyRead'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.cookieLoginMode')}
            tag={t('accounts.readWrite')}
            selected={neMode === 'cookie'}
            onClick={() => setNeMode('cookie')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.privatePlaylistsLikedMusic'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.listsAllCreatedSaved'),
              },
              {
                label: t('accounts.expiry'),
                text: t('accounts.musicUStaysValid'),
              },
            ]}
          />
        </div>
      ),
    },
    ...(neMode === 'public_only'
      ? [
          {
            key: 'ne-pub-finish',
            shortTitle: t('accounts.saveAccount'),
            title: t('accounts.savePublicNeteaseAccount'),
            subtitle: t('accounts.afterSavingGoTo2'),
            body: (
              <div className="space-y-4">
                <NetEasePlaylistMockup />
                <FormField label={t('accounts.accountLabel')} htmlFor="ne-name-pub">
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
            shortTitle: t('accounts.getCookie'),
            title: t('accounts.copyCookieFromNetease'),
            subtitle: t('accounts.signInAtMusic'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://music.163.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    {t('accounts.openMusic163Com')}
                  </a>
                  <span>{t('accounts.filter')}</span>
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
            shortTitle: t('accounts.pasteVerify'),
            title: t('accounts.pasteCookieAndVerify'),
            subtitle: t('accounts.automaticallyDetectsUidAnd'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="ne-name">
                    <Input
                      id="ne-name"
                      value={neName}
                      onChange={(e) => setNeName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label={t('accounts.userUidOptional')} htmlFor="ne-uid">
                    <Input
                      id="ne-uid"
                      mono
                      value={neUserId}
                      onChange={(e) => setNeUserId(e.target.value)}
                      placeholder={t('accounts.leaveBlankToAuto2')}
                    />
                  </FormField>
                </div>
                <FormField
                  label={t('accounts.fullCookieMustInclude')}
                  htmlFor="ne-cookie"
                  help={t('accounts.includeCsrfForReliable')}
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
      shortTitle: t('accounts.overview'),
      title: t('accounts.appleMusicBrowserWeb'),
      subtitle: t('accounts.no99AppleDeveloper'),
      body: (
        <ModeCard
          title={t('accounts.browserWebTokenWorks')}
          tag={t('accounts.recommended2')}
          selected
          bullets={[
            {
              label: t('accounts.bestFor'),
              text: t('accounts.readingAndSyncingPlaylists'),
            },
            {
              label: t('accounts.pros'),
              text: t('accounts.supports25TrackBatch'),
            },
            {
              label: t('accounts.expiry'),
              text: t('accounts.tokensUsuallyLastWeeks'),
            },
          ]}
        />
      ),
    },
    {
      key: 'am-guide',
      shortTitle: t('accounts.grabTokens'),
      title: t('accounts.copyTwoRequestHeaders'),
      subtitle: t('accounts.signInOnApple'),
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://music.apple.com"
              target="_blank"
              rel="noreferrer"
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
            >
              {t('accounts.openMusicAppleCom')}
            </a>
            <span>{t('accounts.filter')}</span>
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
                preview: t('accounts.atzaIwebiaSomeBrowsers'),
              },
            ]}
          />
        </div>
      ),
    },
    {
      key: 'am-finish',
      shortTitle: t('accounts.pasteVerify'),
      title: t('accounts.selectStorefrontAndPaste'),
      subtitle: t('accounts.forOverseasStorefrontsWith'),
      body: (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label={t('accounts.accountLabel')} htmlFor="am-name">
              <Input
                id="am-name"
                value={amName}
                onChange={(e) => setAmName(e.target.value)}
                required
              />
            </FormField>
            <FormField label={t('accounts.storefrontRegion')} htmlFor="am-storefront">
              <Select
                id="am-storefront"
                value={amStorefront}
                onChange={(e) => setAmStorefront(e.target.value)}
              >
                {APPLE_STOREFRONT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.zh, opt.en)}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label={t('accounts.preferredLanguageLParam')} htmlFor="am-locale">
              <Select
                id="am-locale"
                value={amLocale}
                onChange={(e) => setAmLocale(e.target.value)}
              >
                {APPLE_LOCALE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.zh, opt.en)}
                  </option>
                ))}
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

  const youtubeMusicSteps: WizardStep[] = [
    {
      key: 'ytm-mode',
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseYoutubeMusicConnection'),
      subtitle: t('accounts.noGoogleCloudApi'),
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title={t('accounts.cookieCurlLoginMode')}
            tag={t('accounts.readWrite')}
            selected={ytmMode === 'cookie'}
            onClick={() => setYtmMode('cookie')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.personalPrivatePlaylistsLiked'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.autoComputesSapisidhashSignatures'),
              },
              {
                label: t('accounts.easy'),
                text: t('accounts.pasteCopyAsCurl'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.publicPlaylistsMode')}
            tag={t('accounts.noLoginReadOnly')}
            selected={ytmMode === 'public_only'}
            onClick={() => setYtmMode('public_only')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.readingAnyPublicYoutube'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.noLoginRequiredNever2'),
              },
              {
                label: t('accounts.limits'),
                text: t('accounts.publicPlaylistsOnlyCannot'),
              },
            ]}
          />
        </div>
      ),
    },
    ...(ytmMode === 'public_only'
      ? [
          {
            key: 'ytm-pub-finish',
            shortTitle: t('accounts.saveAccount'),
            title: t('accounts.savePublicYoutubeMusic'),
            subtitle: t('accounts.afterSavingGoTo3'),
            body: (
              <div className="space-y-4">
                <YouTubeMusicPlaylistMockup />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="ytm-name-pub">
                    <Input
                      id="ytm-name-pub"
                      value={ytmName}
                      onChange={(e) => setYtmName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label={t('accounts.catalogRegionGl')} htmlFor="ytm-region-pub">
                    <Select
                      id="ytm-region-pub"
                      value={ytmRegion}
                      onChange={(e) => setYtmRegion(e.target.value)}
                    >
                      {YTM_REGION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.zh, opt.en)}
                        </option>
                      ))}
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
            shortTitle: t('accounts.copyCurlCookie'),
            title: t('accounts.copyRequestCopyAs'),
            subtitle: t('accounts.signInAtMusic2'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://music.youtube.com/library/playlists"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    {t('accounts.openMusicYoutubeCom')}
                  </a>
                  <span>{t('accounts.filter')}</span>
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
            shortTitle: t('accounts.pasteVerify'),
            title: t('accounts.pasteCurlOrCookie'),
            subtitle: t('accounts.automaticallyExtractsSapisidX'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FormField label={t('accounts.accountLabel')} htmlFor="ytm-name">
                    <Input
                      id="ytm-name"
                      value={ytmName}
                      onChange={(e) => setYtmName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label={t('accounts.catalogRegionGl')} htmlFor="ytm-region">
                    <Select
                      id="ytm-region"
                      value={ytmRegion}
                      onChange={(e) => setYtmRegion(e.target.value)}
                    >
                      {YTM_REGION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.zh, opt.en)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <FormField
                    label={t('accounts.googleAuthuserIndex')}
                    htmlFor="ytm-authuser"
                    help={t('accounts.changeTo12')}
                  >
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
                  label={t('accounts.copyAsCurlOr')}
                  htmlFor="ytm-cookie"
                  help={t('accounts.pastingCopyAsCurl')}
                >
                  <Textarea
                    id="ytm-cookie"
                    mono
                    rows={4}
                    value={ytmCookieOrCurl}
                    onChange={(e) => setYtmCookieOrCurl(e.target.value)}
                    required
                    placeholder={t('accounts.curlHttpsMusicYoutube')}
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
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseTidalConnectionMode'),
      subtitle: t('accounts.supportsOpenapiV2Batch'),
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title={t('accounts.quickAccessToken')}
            tag={t('accounts.recommended3')}
            selected={tdMode === 'token'}
            onClick={() => setTdMode('token')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.skipDeveloperPortalSetup'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.connectIn10Seconds'),
              },
              {
                label: t('accounts.refresh'),
                text: t('accounts.optionallyAddARefresh'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.oauth20Pkce')}
            tag={t('accounts.autoRefresh')}
            selected={tdMode === 'oauth'}
            onClick={() => setTdMode('oauth')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.createAPersonalApp2'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.automaticallyRefreshesTokensFor'),
              },
              {
                label: t('accounts.note'),
                text: t('accounts.redirectUriAndRequired'),
              },
            ]}
          />
        </div>
      ),
    },
    ...(tdMode === 'token'
      ? [
          {
            key: 'td-token-guide',
            shortTitle: t('accounts.grabToken'),
            title: t('accounts.copyBearerAccessToken'),
            subtitle: t('accounts.signInAtListen'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://listen.tidal.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    {t('accounts.openListenTidalCom')}
                  </a>
                  <span>{t('accounts.filter')}</span>
                  <CopyChip value="tidal.com" />
                </div>
                <DevToolsMockup
                  siteUrl="https://listen.tidal.com/my-collection/playlists"
                  filterKeyword="tidal.com"
                  requestName="playlists?countryCode=US"
                  headers={[
                    {
                      name: 'Authorization',
                      preview: t('accounts.bearerEyjrawqioiCopyFull'),
                    },
                  ]}
                />
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'td-token-finish',
            shortTitle: t('accounts.pasteVerify'),
            title: t('accounts.pasteTidalAccessToken'),
            subtitle: t('accounts.selectTheCountryCode'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="td-name"
                    help={t('accounts.leaveBlankToUse')}
                  >
                    <Input
                      id="td-name"
                      value={tdName}
                      onChange={(e) => setTdName(e.target.value)}
                      placeholder={t('accounts.myTidal')}
                    />
                  </FormField>
                  <FormField
                    label={t('accounts.catalogRegionCountryCode')}
                    htmlFor="td-country"
                    help={t('accounts.mustMatchYourTidal')}
                  >
                    <Select
                      id="td-country"
                      value={tdCountryCode}
                      onChange={(e) => setTdCountryCode(e.target.value)}
                    >
                      {TIDAL_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.zh, opt.en)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>

                <FormField
                  label="Tidal Access Token"
                  htmlFor="td-access-token"
                  help={t('accounts.pasteTheAuthorizationValue')}
                >
                  <Textarea
                    id="td-access-token"
                    mono
                    rows={3}
                    value={tdAccessToken}
                    onChange={(e) => setTdAccessToken(e.target.value)}
                    placeholder={t('accounts.eyjrawqioiOrBearerEyjrawqioi')}
                    required
                  />
                </FormField>

                <FormField
                  label={t('accounts.refreshTokenOptional')}
                  htmlFor="td-refresh-token"
                  help={t('accounts.optionalEnablesAutomaticToken')}
                >
                  <Input
                    id="td-refresh-token"
                    type="password"
                    mono
                    value={tdRefreshToken}
                    onChange={(e) => setTdRefreshToken(e.target.value)}
                    placeholder={t('accounts.optionalForAutoRefresh')}
                  />
                </FormField>
              </div>
            ),
          } satisfies WizardStep,
        ]
      : [
          {
            key: 'td-oauth-guide',
            shortTitle: t('accounts.configureApp'),
            title: t('accounts.createAndConfigureAn'),
            subtitle: t('accounts.afterCreatingYourApp'),
            body: (
              <div className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                  <a
                    href="https://developer.tidal.com/dashboard"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    {t('accounts.openTidalDeveloperDashboard')}
                  </a>
                  <span>{t('accounts.redirectUri')}</span>
                  <CopyChip value={TIDAL_CALLBACK_URI} />
                </div>
                <TidalDashboardMockup redirectUri={TIDAL_CALLBACK_URI} />
                <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                  {t('accounts.tipIfAuthorizationShows')}
                </div>
              </div>
            ),
          } satisfies WizardStep,
          {
            key: 'td-oauth-finish',
            shortTitle: t('accounts.authorize'),
            title: t('accounts.enterClientIdAnd2'),
            subtitle: t('accounts.onlyClientIdIs'),
            body: (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="td-name-oauth"
                    help={t('accounts.leaveBlankToUse')}
                  >
                    <Input
                      id="td-name-oauth"
                      value={tdName}
                      onChange={(e) => setTdName(e.target.value)}
                      placeholder={t('accounts.myTidal')}
                    />
                  </FormField>
                  <FormField
                    label={t('accounts.catalogRegionCountryCode')}
                    htmlFor="td-country-oauth"
                    help={t('accounts.mustMatchYourTidal')}
                  >
                    <Select
                      id="td-country-oauth"
                      value={tdCountryCode}
                      onChange={(e) => setTdCountryCode(e.target.value)}
                    >
                      {TIDAL_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.zh, opt.en)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>

                <FormField
                  label="Tidal App Client ID"
                  htmlFor="td-client-id"
                  help={t('accounts.copyTheClientId')}
                >
                  <Input
                    id="td-client-id"
                    mono
                    value={tdClientId}
                    onChange={(e) => setTdClientId(e.target.value)}
                    placeholder={t('accounts.pasteTidalClientId')}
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
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseDeezerConnectionMode'),
      subtitle: t('accounts.deezerHasPausedNew'),
      body: (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ModeCard
              title={t('accounts.arlCookieMode')}
              tag={t('accounts.recommendedRW')}
              selected={dzMode === 'arl'}
              onClick={() => setDzMode('arl')}
              bullets={[
                {
                  label: t('accounts.bestFor'),
                  text: t('accounts.readingPrivatePlaylistsCreating'),
                },
                {
                  label: t('accounts.pros'),
                  text: t('accounts.noDeveloperAppOr'),
                },
                {
                  label: t('accounts.search'),
                  text: t('accounts.combinesFreeDeezerIsrc'),
                },
              ]}
            />
            <ModeCard
              title={t('accounts.publicPlaylistsMode')}
              tag={t('accounts.noLoginReadOnly')}
              selected={dzMode === 'public_only'}
              onClick={() => setDzMode('public_only')}
              bullets={[
                {
                  label: t('accounts.bestFor'),
                  text: t('accounts.readingAnyPublicDeezer'),
                },
                {
                  label: t('accounts.pros'),
                  text: t('accounts.noLoginRequiredNever3'),
                },
                {
                  label: t('accounts.limits'),
                  text: t('accounts.publicPlaylistsOnlyDoes'),
                },
              ]}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-slate-500 dark:text-zinc-400 px-0.5">
            <span>{t('accounts.haveALegacyDeezer')}</span>
            <button
              type="button"
              onClick={() => setDzMode(dzMode === 'token' ? 'arl' : 'token')}
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
            >
              {dzMode === 'token'
                ? t('accounts.backToArlCookie')
                : t('accounts.switchToLegacyAccess')}
            </button>
          </div>
        </div>
      ),
    },
    ...(dzMode === 'public_only'
      ? [
          {
            key: 'dz-pub-finish',
            shortTitle: t('accounts.saveAccount'),
            title: t('accounts.savePublicDeezerAccount'),
            subtitle: t('accounts.afterSavingGoTo4'),
            body: (
              <div className="space-y-4">
                <DeezerPlaylistMockup />
                <FormField
                  label={t('accounts.accountLabelOptional')}
                  htmlFor="dz-name-pub"
                  help={t('accounts.leaveBlankToDefault')}
                >
                  <Input
                    id="dz-name-pub"
                    value={dzName}
                    onChange={(e) => setDzName(e.target.value)}
                    placeholder={t('accounts.myDeezerPublicRead')}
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
              shortTitle: t('accounts.copyArl'),
              title: t('accounts.copyTheArlCookie'),
              subtitle: t('accounts.signInAtDeezer'),
              body: (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                    <a
                      href="https://www.deezer.com"
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                    >
                      {t('accounts.openDeezerCom')}
                    </a>
                    <span>{t('accounts.cookieName')}</span>
                    <CopyChip value="arl" />
                  </div>
                  <DeezerArlCookieMockup />
                </div>
              ),
            } satisfies WizardStep,
            {
              key: 'dz-arl-finish',
              shortTitle: t('accounts.pasteVerify'),
              title: t('accounts.pasteDeezerArlCookie'),
              subtitle: t('accounts.pasteThe192Char'),
              body: (
                <div className="space-y-3">
                  <FormField
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="dz-name-arl"
                    help={t('accounts.leaveBlankToDefault2')}
                  >
                    <Input
                      id="dz-name-arl"
                      value={dzName}
                      onChange={(e) => setDzName(e.target.value)}
                      placeholder={t('accounts.myDeezer')}
                    />
                  </FormField>
                  <FormField
                    label="Deezer arl Cookie"
                    htmlFor="dz-arl-input"
                    help={t('accounts.storedLocallyWithAes')}
                  >
                    <Textarea
                      id="dz-arl-input"
                      mono
                      rows={3}
                      value={dzArl}
                      onChange={(e) => setDzArl(e.target.value)}
                      placeholder={t('accounts.pasteArlValue192')}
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
              shortTitle: t('accounts.legacyToken'),
              title: t('accounts.useAnExistingDeezer'),
              subtitle: t('accounts.noteDeezerHasPaused'),
              body: (
                <div className="space-y-3">
                  <DeezerTokenGuideMockup />
                </div>
              ),
            } satisfies WizardStep,
            {
              key: 'dz-token-finish',
              shortTitle: t('accounts.pasteVerify'),
              title: t('accounts.pasteDeezerAccessToken'),
              subtitle: t('accounts.verifiesYourProfileVia'),
              body: (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="Deezer Access Token"
                    htmlFor="dz-access-token"
                    help={t('accounts.requiresManageLibraryAnd')}
                  >
                    <Input
                      id="dz-access-token"
                      type="password"
                      mono
                      value={dzAccessToken}
                      onChange={(e) => setDzAccessToken(e.target.value)}
                      placeholder={t('accounts.pasteDeezerAccessToken2')}
                      required
                    />
                  </FormField>
                  <FormField
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="dz-name"
                    help={t('accounts.leaveBlankToUse2')}
                  >
                    <Input
                      id="dz-name"
                      value={dzName}
                      onChange={(e) => setDzName(e.target.value)}
                      placeholder={t('accounts.myDeezer')}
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
      shortTitle: t('accounts.selectMode'),
      title: t('accounts.chooseQobuzAuthenticationMethod'),
      subtitle: t('accounts.supportsQobuzApiV0'),
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModeCard
            title={t('accounts.userAuthTokenMode')}
            tag={t('common.recommended')}
            selected={qbMode === 'token'}
            onClick={() => setQbMode('token')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.grabXAppId'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.noPasswordRequiredInstant'),
              },
              {
                label: t('accounts.expiry'),
                text: t('accounts.tiedToYourWeb'),
              },
            ]}
          />
          <ModeCard
            title={t('accounts.emailPasswordLogin')}
            tag={t('accounts.quickLogin')}
            selected={qbMode === 'login'}
            onClick={() => setQbMode('login')}
            bullets={[
              {
                label: t('accounts.bestFor'),
                text: t('accounts.onlyGrabXApp'),
              },
              {
                label: t('accounts.security'),
                text: t('accounts.passwordIsUsedOnce'),
              },
              {
                label: t('accounts.pros'),
                text: t('accounts.skipCopyingLongAuth'),
              },
            ]}
          />
        </div>
      ),
    },
    {
      key: 'qb-guide',
      shortTitle: t('accounts.grabHeaders'),
      title:
        qbMode === 'token'
          ? t('accounts.copyXAppId')
          : t('accounts.copyXAppId2'),
      subtitle: t('accounts.signInAtQobuz'),
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://play.qobuz.com"
              target="_blank"
              rel="noreferrer"
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
            >
              {t('accounts.openPlayQobuzCom')}
            </a>
            <span>{t('accounts.filter')}</span>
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
                      preview: t('accounts.n798273057NumericAppId'),
                    },
                    {
                      name: 'X-User-Auth-Token',
                      preview: t('accounts.abcdef123456ActiveUserSession'),
                    },
                  ]
                : [
                    {
                      name: 'X-App-Id',
                      preview: t('accounts.n798273057NumericAppId'),
                    },
                  ]
            }
          />
        </div>
      ),
    },
    {
      key: 'qb-finish',
      shortTitle: t('accounts.enterVerify'),
      title:
        qbMode === 'token'
          ? t('accounts.enterAppIdAnd')
          : t('accounts.enterAppIdAnd2'),
      subtitle:
        qbMode === 'token'
          ? t('accounts.verifiesYourSessionVia')
          : t('accounts.yourPasswordIsOnly'),
      body: (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField
              label="Qobuz App ID"
              htmlFor="qb-app-id"
              help={t('accounts.numericIdCopiedFrom')}
            >
              <Input
                id="qb-app-id"
                mono
                value={qbAppId}
                onChange={(e) => setQbAppId(e.target.value)}
                placeholder={t('accounts.eG798273057')}
                required
              />
            </FormField>
            <FormField
              label={t('accounts.accountLabelOptional')}
              htmlFor="qb-name"
              help={t('accounts.leaveBlankToUse3')}
            >
              <Input
                id="qb-name"
                value={qbName}
                onChange={(e) => setQbName(e.target.value)}
                placeholder={t('accounts.myQobuz')}
              />
            </FormField>
          </div>

          {qbMode === 'token' ? (
            <FormField
              label="User Auth Token"
              htmlFor="qb-user-token"
              help={t('accounts.copiedFromTheX')}
            >
              <Input
                id="qb-user-token"
                type="password"
                mono
                value={qbUserAuthToken}
                onChange={(e) => setQbUserAuthToken(e.target.value)}
                placeholder={t('accounts.pasteXUserAuth')}
                required
              />
            </FormField>
          ) : (
            <div className="space-y-3">
              <AlertBanner
                tone="warning"
                title={t('accounts.passwordIsUsedOnce2')}
                description={t('accounts.tunesyncOnlyUsesYour')}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label={t('accounts.qobuzEmail')} htmlFor="qb-email">
                  <Input
                    id="qb-email"
                    type="email"
                    value={qbEmail}
                    onChange={(e) => setQbEmail(e.target.value)}
                    placeholder="name@example.com"
                    required
                  />
                </FormField>
                <FormField label={t('accounts.qobuzPassword')} htmlFor="qb-password">
                  <Input
                    id="qb-password"
                    type="password"
                    value={qbPassword}
                    onChange={(e) => setQbPassword(e.target.value)}
                    placeholder={t('accounts.enterPasswordOneTime')}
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
      shortTitle: t('accounts.copyCurl'),
      title: t('accounts.copyAnyQueryRequest2'),
      subtitle: t('accounts.signInOnSpotify'),
      body: (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
            <a
              href="https://open.spotify.com/search"
              target="_blank"
              rel="noreferrer"
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
            >
              {t('accounts.openOpenSpotifyCom')}
            </a>
            <span>{t('accounts.filter')}</span>
            <CopyChip value="pathfinder" />
          </div>
          <SpotifyCurlMockup />
        </div>
      ),
    },
    {
      key: 'modal-paste',
      shortTitle: t('accounts.pasteVerify2'),
      title: t('accounts.pasteFullCopyAs2'),
      subtitle: t('accounts.automaticallyExtractsAuthorizationClient2'),
      body: (
        <FormField label={t('accounts.spotifyPathfinderSearchCurl')} htmlFor="modal-sp-web-token">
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
        title={t('common.accounts')}
        description={t('accounts.connectYourMusicPlatforms')}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Clean Step-by-Step Wizard */}
        <Card className="lg:col-span-7">
          <CardHeader
            title={t('accounts.connectAccount')}
            description={t('accounts.chooseAMusicPlatform')}
            action={<PlatformBadge platform={activePlatform} />}
          />

          <CardBody className="space-y-5">
            {/* Scalable Platform Selector Grid (Online Streaming + Local Media Libraries) */}
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    {t('accounts.onlineStreamingPlatforms')}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500">
                    {t('accounts.platformsSupported', { TOTAL_PLATFORM_COUNT })}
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
                              {t('accounts.linked', { connectedCount })}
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
                            {t(item.labelZh, item.labelEn)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                            {t(item.authSummaryZh, item.authSummaryEn)}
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
                    {t('accounts.localMediaLibrariesSelf')}
                  </span>
                  <Pill tone="info">{t('accounts.nasLosslessSelfHosted')}</Pill>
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
                              {t('accounts.linked', { connectedCount })}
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
                            {t(item.labelZh, item.labelEn)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                            {t(item.authSummaryZh, item.authSummaryEn)}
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
                    {submitting
                      ? t('accounts.creatingAuthUrl')
                      : t('accounts.saveAuthorizeSpotify')}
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
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.saveVerifyQqMusic')}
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
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.saveVerifyNeteaseMusic')}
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
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.importVerifyAppleMusic')}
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
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.saveVerifyYoutubeMusic')}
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
                        ? t('accounts.creatingAuthUrl')
                        : t('accounts.verifying')
                      : tdMode === 'oauth'
                        ? t('accounts.saveAuthorizeTidal')
                        : t('accounts.saveVerifyTidal')}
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
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.saveVerifyDeezer')}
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
                    {submitting
                      ? t('accounts.verifying')
                      : t('accounts.saveVerifyQobuz')}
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
                  title={t('accounts.compatibleWithNavidromeGonic')}
                  description={t('accounts.connectsDirectlyToYour')}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.serverUrl')}
                    htmlFor="nd-server-url"
                    help={t('accounts.includeProtocolAndPort')}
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
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="nd-name"
                    help={t('accounts.leaveBlankToGenerate')}
                  >
                    <Input
                      id="nd-name"
                      value={ndName}
                      onChange={(e) => setNdName(e.target.value)}
                      placeholder={t('accounts.myNavidrome')}
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('common.username')} htmlFor="nd-username">
                    <Input
                      id="nd-username"
                      value={ndUsername}
                      onChange={(e) => setNdUsername(e.target.value)}
                      placeholder="admin"
                      required
                    />
                  </FormField>

                  <FormField
                    label={t('accounts.password')}
                    htmlFor="nd-password"
                    help={t('accounts.usesSaltedMd5Token')}
                  >
                    <Input
                      id="nd-password"
                      type="password"
                      value={ndPassword}
                      onChange={(e) => setNdPassword(e.target.value)}
                      placeholder={t('accounts.enterPassword')}
                      required
                    />
                  </FormField>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                      {t('accounts.useLegacyPlaintextAuth')}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                      {t('accounts.modernNavidromeAndGonic')}
                    </div>
                  </div>
                  <Switch
                    checked={ndLegacyAuth}
                    onChange={setNdLegacyAuth}
                    ariaLabel={t('accounts.useLegacyPlaintextAuth2')}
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
                    {submitting
                      ? t('accounts.testingConnection')
                      : t('accounts.saveVerifyNavidrome')}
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
                  title={t('accounts.compatibleWithJellyfinAnd')}
                  description={t('accounts.signInViaDashboard')}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.serverUrl')}
                    htmlFor="jf-server-url"
                    help={t('accounts.includeProtocolAndPort2')}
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
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="jf-name"
                    help={t('accounts.leaveBlankToUse4')}
                  >
                    <Input
                      id="jf-name"
                      value={jfName}
                      onChange={(e) => setJfName(e.target.value)}
                      placeholder={t('accounts.myJellyfin')}
                    />
                  </FormField>
                </div>

                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    {t('accounts.authMethod')}
                  </span>
                  <SegmentedControl
                    value={jfAuthMode}
                    onChange={setJfAuthMode}
                    options={[
                      { value: 'api_key', label: t('accounts.apiKeyRecommended') },
                      { value: 'password', label: t('accounts.usernamePassword') },
                    ]}
                  />
                </div>

                {jfAuthMode === 'api_key' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField
                      label="API Key"
                      htmlFor="jf-apikey"
                      help={t('accounts.createAndCopyFrom')}
                    >
                      <Input
                        id="jf-apikey"
                        type="password"
                        mono
                        value={jfApiKey}
                        onChange={(e) => setJfApiKey(e.target.value)}
                        placeholder={t('accounts.paste32CharApi')}
                        required
                      />
                    </FormField>

                    <FormField
                      label={t('accounts.userIdOptional')}
                      htmlFor="jf-userid"
                      help={t('accounts.leaveBlankToAuto3')}
                    >
                      <Input
                        id="jf-userid"
                        mono
                        value={jfUserId}
                        onChange={(e) => setJfUserId(e.target.value)}
                        placeholder={t('accounts.autoDetectIfBlank')}
                      />
                    </FormField>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField label={t('common.username')} htmlFor="jf-username">
                      <Input
                        id="jf-username"
                        value={jfUsername}
                        onChange={(e) => setJfUsername(e.target.value)}
                        placeholder={t('accounts.jellyfinUsername')}
                        required
                      />
                    </FormField>

                    <FormField label={t('accounts.password')} htmlFor="jf-password">
                      <Input
                        id="jf-password"
                        type="password"
                        value={jfPassword}
                        onChange={(e) => setJfPassword(e.target.value)}
                        placeholder={t('accounts.enterPassword')}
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
                    {submitting
                      ? t('accounts.testingConnection')
                      : t('accounts.saveVerifyJellyfin')}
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
                  title={t('accounts.connectPlexMediaServer')}
                  description={t('accounts.connectsDirectlyToYour2')}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label={t('accounts.serverUrl')}
                    htmlFor="px-server-url"
                    help={t('accounts.includeProtocolAndPort3')}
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
                    label={t('accounts.accountLabelOptional')}
                    htmlFor="px-name"
                    help={t('accounts.leaveBlankToUse5')}
                  >
                    <Input
                      id="px-name"
                      value={pxName}
                      onChange={(e) => setPxName(e.target.value)}
                      placeholder={t('accounts.myPlex')}
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="X-Plex-Token"
                    htmlFor="px-token"
                    help={t('accounts.howToFindOpen')}
                  >
                    <Input
                      id="px-token"
                      type="password"
                      mono
                      value={pxToken}
                      onChange={(e) => setPxToken(e.target.value)}
                      placeholder={t('accounts.enterXPlexToken')}
                      required
                    />
                  </FormField>

                  <FormField
                    label={t('accounts.musicSectionIdOptional')}
                    htmlFor="px-section-id"
                    help={t('accounts.leaveBlankToAuto4')}
                  >
                    <Input
                      id="px-section-id"
                      mono
                      value={pxMusicSectionId}
                      onChange={(e) => setPxMusicSectionId(e.target.value)}
                      placeholder={t('accounts.autoDetectIfBlank')}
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
                    {submitting
                      ? t('accounts.testingConnection')
                      : t('accounts.saveVerifyPlex')}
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
            title={t('accounts.connectedAccounts')}
            description={t(
              `共 ${accounts.length} 个平台账号，可随时校验连接或配置加速 Token。`,
              `${accounts.length} ${accounts.length === 1 ? 'account' : 'accounts'} connected. Verify health or manage credentials anytime.`,
            )}
          />

          {accounts.length === 0 ? (
            <EmptyState
              compact
              icon={<Users className="size-4" />}
              title={t('accounts.noConnectedAccounts')}
              description={t('accounts.followTheSetupWizard')}
            />
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-zinc-800">
              {accounts.map((acc) => {
                const platformLabel = getPlatformLabel(acc.platform, isEn);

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
                              title={localizeHealthMessage(acc.healthMessage, isEn)}
                            >
                              {localizeHealthMessage(acc.healthMessage, isEn)}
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
                            {t('accounts.searchMode')}
                          </span>
                          <span className="font-medium text-slate-900 dark:text-zinc-100 truncate">
                            {acc.hasWebSearchToken
                              ? t('accounts.webAccelerationActive')
                              : t('accounts.quotaSaverPreMatch')}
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
                          {acc.hasWebSearchToken
                            ? t('accounts.updateToken')
                            : t('accounts.enableBoost')}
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
                          {t('accounts.check')}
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
                          {acc.platform === 'spotify'
                            ? t('accounts.editLabel')
                            : t('accounts.credentials')}
                        </Button>

                        {isLocalMediaPlatform(acc.platform) && (
                          <Button
                            variant="ghost"
                            size="xs"
                            loading={retryingAccountId === acc.id}
                            onClick={() => handleRetryAccountNotFound(acc)}
                            className="text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50"
                            title={t('accounts.triggerALocalLibrary')}
                          >
                            {retryingAccountId !== acc.id && <RotateCcw className="size-3" />}
                            {retryingAccountId === acc.id
                              ? t('accounts.scanningRetrying')
                              : t('accounts.scanRetryMissing')}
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
                            {t('accounts.reAuthOauth')}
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
                            {t('accounts.reAuthOauth')}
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
                        {t('common.delete')}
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
        title={t('accounts.updateCredentials', { editModalAccDisplayName: editModalAcc?.displayName ?? '' })}
        description={t('accounts.updatingCredentialsInPlace')}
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
              <span>
                {t('accounts.leaveCredentialFieldsBlank')}
              </span>
              <PlatformBadge platform={editModalAcc.platform} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label={t('accounts.accountLabel')} htmlFor="edit-acc-name">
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
                <FormField label={t('accounts.connectionMode')} htmlFor="edit-acc-mode">
                  <Select
                    id="edit-acc-mode"
                    value={editMode}
                    onChange={(e) => setEditMode(e.target.value as 'public_only' | 'cookie')}
                  >
                    <option value="cookie">
                      {t('accounts.cookieReadWriteMode')}
                    </option>
                    <option value="public_only">
                      {t('accounts.publicPlaylistsReadOnly')}
                    </option>
                  </Select>
                </FormField>
              )}

              {editModalAcc.platform === 'apple_music' && (
                <FormField label={t('accounts.storefrontRegion')} htmlFor="edit-am-storefront">
                  <Select
                    id="edit-am-storefront"
                    value={editRegion}
                    onChange={(e) => setEditRegion(e.target.value)}
                  >
                    {APPLE_STOREFRONT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {t(opt.zh, opt.en)}
                      </option>
                    ))}
                  </Select>
                </FormField>
              )}

              {editModalAcc.platform === 'spotify' && (
                <FormField
                  label={t('accounts.spotifyClientIdOptional')}
                  htmlFor="edit-sp-client"
                  help={t('accounts.leaveBlankToKeep')}
                >
                  <Input
                    id="edit-sp-client"
                    mono
                    value={editClientId}
                    onChange={(e) => setEditClientId(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep2')}
                  />
                </FormField>
              )}
            </div>

            {editModalAcc.platform === 'qqmusic' && editMode === 'cookie' && (
              <>
                <FormField
                  label={t('accounts.newQqMusicCookie')}
                  htmlFor="edit-qq-cookie"
                  help={t('accounts.mustIncludeUinAnd')}
                >
                  <Textarea
                    id="edit-qq-cookie"
                    mono
                    rows={3}
                    value={editCookie}
                    onChange={(e) => setEditCookie(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep3')}
                  />
                </FormField>
                <FormField label={t('accounts.qqIdUinOptional')} htmlFor="edit-qq-uin">
                  <Input
                    id="edit-qq-uin"
                    mono
                    value={editExtraId}
                    onChange={(e) => setEditExtraId(e.target.value)}
                    placeholder={t('accounts.leaveBlankToAuto')}
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'netease' && editMode === 'cookie' && (
              <>
                <FormField
                  label={t('accounts.newNeteaseCookieBlank')}
                  htmlFor="edit-ne-cookie"
                  help={t('accounts.mustIncludeMusicU')}
                >
                  <Textarea
                    id="edit-ne-cookie"
                    mono
                    rows={3}
                    value={editCookie}
                    onChange={(e) => setEditCookie(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep4')}
                  />
                </FormField>
                <FormField label={t('accounts.userUidOptional')} htmlFor="edit-ne-uid">
                  <Input
                    id="edit-ne-uid"
                    mono
                    value={editExtraId}
                    onChange={(e) => setEditExtraId(e.target.value)}
                    placeholder={t('accounts.leaveBlankToAuto2')}
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'youtube_music' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.catalogRegionGl')} htmlFor="edit-ytm-region">
                    <Select
                      id="edit-ytm-region"
                      value={editRegion}
                      onChange={(e) => setEditRegion(e.target.value)}
                    >
                      {YTM_REGION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.zh, opt.en)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  {editMode === 'cookie' && (
                    <FormField
                      label={t('accounts.googleAuthuserIndexX')}
                      htmlFor="edit-ytm-authuser"
                    >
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
                    label={t('accounts.newCopyAsCurl')}
                    htmlFor="edit-ytm-cookie"
                    help={t('accounts.mustIncludeSapisidCopy')}
                  >
                    <Textarea
                      id="edit-ytm-cookie"
                      mono
                      rows={3}
                      value={editCookie}
                      onChange={(e) => setEditCookie(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep5')}
                    />
                  </FormField>
                )}
              </>
            )}

            {editModalAcc.platform === 'apple_music' && (
              <>
                <FormField label={t('accounts.preferredLanguageLParam')} htmlFor="edit-am-locale">
                  <Select
                    id="edit-am-locale"
                    value={editLocale}
                    onChange={(e) => setEditLocale(e.target.value)}
                  >
                    {APPLE_LOCALE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {t(opt.zh, opt.en)}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField
                  label={t('accounts.newAuthorizationBearerToken')}
                  htmlFor="edit-am-dev"
                >
                  <Textarea
                    id="edit-am-dev"
                    mono
                    rows={2}
                    value={editDevToken}
                    onChange={(e) => setEditDevToken(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep6')}
                  />
                </FormField>
                <FormField
                  label={t('accounts.newMediaUserToken')}
                  htmlFor="edit-am-user"
                >
                  <Textarea
                    id="edit-am-user"
                    mono
                    rows={2}
                    value={editUserToken}
                    onChange={(e) => setEditUserToken(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep7')}
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'navidrome' && (
              <>
                <FormField
                  label={t('accounts.serverUrlBlankTo')}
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
                  <FormField
                    label={t('accounts.newUsernameBlankTo')}
                    htmlFor="edit-nd-user"
                  >
                    <Input
                      id="edit-nd-user"
                      value={editUsername}
                      onChange={(e) => setEditUsername(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                  <FormField
                    label={t('accounts.newPasswordBlankTo')}
                    htmlFor="edit-nd-pwd"
                  >
                    <Input
                      id="edit-nd-pwd"
                      type="password"
                      value={editPassword}
                      onChange={(e) => setEditPassword(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-700 dark:text-zinc-300">
                    {t('accounts.useLegacyPlaintextAuth')}
                  </span>
                  <Switch
                    checked={editUseLegacyAuth}
                    onChange={(next) => {
                      setEditUseLegacyAuth(next);
                      setEditUseLegacyAuthDirty(true);
                    }}
                    ariaLabel={t('accounts.useLegacyPlaintextAuth2')}
                  />
                </div>
              </>
            )}

            {editModalAcc.platform === 'jellyfin' && (
              <>
                <FormField
                  label={t('accounts.serverUrlBlankTo')}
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
                    {t('accounts.authMethod')}
                  </span>
                  <SegmentedControl
                    value={editJellyfinAuthMode}
                    onChange={setEditJellyfinAuthMode}
                    options={[
                      { value: 'api_key', label: t('accounts.apiKeyRecommended') },
                      { value: 'password', label: t('accounts.usernamePassword') },
                    ]}
                  />
                </div>
                {editJellyfinAuthMode === 'api_key' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField
                      label={t('accounts.newApiKeyBlank')}
                      htmlFor="edit-jf-apikey"
                    >
                      <Input
                        id="edit-jf-apikey"
                        type="password"
                        mono
                        value={editApiKey}
                        onChange={(e) => setEditApiKey(e.target.value)}
                        placeholder={t('accounts.leaveBlankToKeep8')}
                      />
                    </FormField>
                    <FormField
                      label={t('accounts.newUserIdOptional')}
                      htmlFor="edit-jf-userid"
                    >
                      <Input
                        id="edit-jf-userid"
                        mono
                        value={editExtraId}
                        onChange={(e) => setEditExtraId(e.target.value)}
                        placeholder={t('accounts.leaveBlankToKeep8')}
                      />
                    </FormField>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField
                      label={t('accounts.newUsernameBlankTo')}
                      htmlFor="edit-jf-user"
                    >
                      <Input
                        id="edit-jf-user"
                        value={editUsername}
                        onChange={(e) => setEditUsername(e.target.value)}
                        placeholder={t('accounts.leaveBlankToKeep8')}
                      />
                    </FormField>
                    <FormField
                      label={t('accounts.newPasswordBlankTo')}
                      htmlFor="edit-jf-pwd"
                    >
                      <Input
                        id="edit-jf-pwd"
                        type="password"
                        value={editPassword}
                        onChange={(e) => setEditPassword(e.target.value)}
                        placeholder={t('accounts.leaveBlankToKeep8')}
                      />
                    </FormField>
                  </div>
                )}
              </>
            )}

            {editModalAcc.platform === 'plex' && (
              <>
                <FormField
                  label={t('accounts.serverUrlBlankTo')}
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
                  <FormField
                    label={t('accounts.newXPlexToken')}
                    htmlFor="edit-px-token"
                  >
                    <Input
                      id="edit-px-token"
                      type="password"
                      mono
                      value={editToken}
                      onChange={(e) => setEditToken(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                  <FormField
                    label={t('accounts.musicSectionIdOptional2')}
                    htmlFor="edit-px-section"
                  >
                    <Input
                      id="edit-px-section"
                      mono
                      value={editMusicSectionId}
                      onChange={(e) => setEditMusicSectionId(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                </div>
              </>
            )}

            {editModalAcc.platform === 'tidal' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={t('accounts.catalogRegionCountryCode')} htmlFor="edit-td-country">
                    <Select
                      id="edit-td-country"
                      value={editCountryCode}
                      onChange={(e) => setEditCountryCode(e.target.value)}
                    >
                      {TIDAL_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.zh, opt.en)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                  <FormField
                    label={t('accounts.newClientIdOptional')}
                    htmlFor="edit-td-client"
                  >
                    <Input
                      id="edit-td-client"
                      mono
                      value={editClientId}
                      onChange={(e) => setEditClientId(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                </div>
                <FormField
                  label={t('accounts.newTidalAccessToken')}
                  htmlFor="edit-td-access"
                >
                  <Textarea
                    id="edit-td-access"
                    mono
                    rows={3}
                    value={editAccessToken}
                    onChange={(e) => setEditAccessToken(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep9')}
                  />
                </FormField>
                <FormField
                  label={t('accounts.newRefreshTokenOptional')}
                  htmlFor="edit-td-refresh"
                >
                  <Input
                    id="edit-td-refresh"
                    type="password"
                    mono
                    value={editRefreshToken}
                    onChange={(e) => setEditRefreshToken(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep8')}
                  />
                </FormField>
              </>
            )}

            {editModalAcc.platform === 'deezer' && (
              <>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    {t('accounts.connectionMode')}
                  </span>
                  <SegmentedControl
                    value={editDeezerMode}
                    onChange={setEditDeezerMode}
                    options={[
                      { value: 'arl', label: t('accounts.arlCookieRecommended') },
                      { value: 'public_only', label: t('accounts.publicReadOnly') },
                      { value: 'token', label: t('accounts.legacyToken') },
                    ]}
                  />
                </div>
                {editDeezerMode === 'arl' && (
                  <FormField
                    label={t('accounts.newDeezerArlCookie')}
                    htmlFor="edit-dz-arl"
                  >
                    <Textarea
                      id="edit-dz-arl"
                      mono
                      rows={3}
                      value={editArl}
                      onChange={(e) => setEditArl(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep10')}
                    />
                  </FormField>
                )}
                {editDeezerMode === 'token' && (
                  <FormField
                    label={t('accounts.newDeezerAccessToken')}
                    htmlFor="edit-dz-token"
                  >
                    <Input
                      id="edit-dz-token"
                      type="password"
                      mono
                      value={editAccessToken}
                      onChange={(e) => setEditAccessToken(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep11')}
                    />
                  </FormField>
                )}
              </>
            )}

            {editModalAcc.platform === 'qobuz' && (
              <>
                <FormField
                  label={t('accounts.newQobuzAppId')}
                  htmlFor="edit-qb-appid"
                >
                  <Input
                    id="edit-qb-appid"
                    mono
                    value={editAppId}
                    onChange={(e) => setEditAppId(e.target.value)}
                    placeholder={t('accounts.leaveBlankToKeep8')}
                  />
                </FormField>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    {t('accounts.credentialUpdateMethod')}
                  </span>
                  <SegmentedControl
                    value={editQobuzMode}
                    onChange={setEditQobuzMode}
                    options={[
                      { value: 'token', label: t('accounts.updateUserAuthToken') },
                      { value: 'login', label: t('accounts.signInWithEmail') },
                    ]}
                  />
                </div>
                {editQobuzMode === 'token' ? (
                  <FormField
                    label={t('accounts.newUserAuthToken')}
                    htmlFor="edit-qb-token"
                  >
                    <Input
                      id="edit-qb-token"
                      type="password"
                      mono
                      value={editUserAuthToken}
                      onChange={(e) => setEditUserAuthToken(e.target.value)}
                      placeholder={t('accounts.leaveBlankToKeep8')}
                    />
                  </FormField>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      {t('accounts.passwordIsOnlySent')}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField label={t('accounts.qobuzEmail2')} htmlFor="edit-qb-email">
                        <Input
                          id="edit-qb-email"
                          type="email"
                          value={editEmail}
                          onChange={(e) => setEditEmail(e.target.value)}
                          placeholder="name@example.com"
                        />
                      </FormField>
                      <FormField label={t('accounts.qobuzPassword')} htmlFor="edit-qb-pwd">
                        <Input
                          id="edit-qb-pwd"
                          type="password"
                          value={editPassword}
                          onChange={(e) => setEditPassword(e.target.value)}
                          placeholder={t('accounts.enterPasswordToExchange')}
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
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={savingEdit}>
                {savingEdit ? t('accounts.verifyingSaving') : t('accounts.saveReVerify')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: 2-Step Wizard for Existing Spotify Account Web Search Token */}
      <Modal
        open={Boolean(webTokenModalAcc)}
        onClose={() => setWebTokenModalAcc(null)}
        title={t('accounts.spotifyWebSearchAcceleration', { webTokenModalAccDisplayName: webTokenModalAcc?.displayName ?? '' })}
        description={t('accounts.idealForInitialLarge')}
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
                    {t('accounts.clearBoostToken')}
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
                  {t('accounts.verifySave')}
                </Button>
              </div>
            }
          />
        </div>
      </Modal>
    </div>
  );
}
