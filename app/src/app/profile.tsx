import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChapaCoinIcon } from '../components/ChapaCoinIcon';
import { MedievalCardOrnament } from '../components/MedievalCardOrnament';
import { PasswordInput } from '../components/PasswordInput';
import { ProfileIcon } from '../components/ProfileIcon';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { RelicIcon } from '../components/RelicIcon';
import { useAppAlert } from '../context/AlertContext';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';
import { useAchievementToast } from '../context/ToastContext';
import { meApi, socialApi } from '../services/api';
import {
  DevicePushStatus,
  disableDeviceWebPush,
  enableDeviceWebPush,
  getDevicePushStatus,
} from '../services/pushClient';
import {
  COLORS,
  FONTS,
  FORMAT_LABELS,
  GRADIENTS,
  RADIUS,
  SHADOWS,
  SPACING,
  WEB_GLASS,
} from '../theme/tokens';
import {
  BeerFormat,
  CollectorStatsResponse,
  CosmeticItem,
  IconItem,
  TitleItem,
} from '../types/api';
import { formatDateDDMMYYYY } from '../utils/dateFormat';

type ProfileTab =
  | 'perfil'
  | 'iconos'
  | 'titulos'
  | 'marcos'
  | 'cartas'
  | 'vitrina'
  | 'colores';

const PROFILE_TABS: Array<{ key: ProfileTab; label: string }> = [
  { key: 'perfil', label: 'Perfil' },
  { key: 'iconos', label: 'Iconos' },
  { key: 'titulos', label: 'Títulos' },
  { key: 'marcos', label: 'Marcos' },
  { key: 'cartas', label: 'Cartas 3D' },
  { key: 'vitrina', label: 'Vitrina' },
  { key: 'colores', label: 'Colores' },
];

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, meProfile, loading, refreshMe, applyMeProfile, logout } = useAuth();
  const userId = user?.id ?? null;
  const { showAlert, showConfirm } = useAppAlert();
  const { showAchievements } = useAchievementToast();
  const theme = useAppTheme();

  const [tab, setTab] = useState<ProfileTab>('perfil');
  const [saving, setSaving] = useState(false);

  // Vitrina slot modal
  const [editingSlot, setEditingSlot] = useState<1 | 2 | 3 | null>(null);
  const [relicPickTarget, setRelicPickTarget] = useState<CosmeticItem | null>(null);

  // Verificación de correo
  const [showVerifyForm, setShowVerifyForm] = useState(false);
  const [verifyStep, setVerifyStep] = useState<'email' | 'code'>('email');
  const [verifyEmailInput, setVerifyEmailInput] = useState('');
  const [verifyCodeInput, setVerifyCodeInput] = useState('');
  const [verifyId, setVerifyId] = useState<string | undefined>(undefined);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyCooldownSec, setVerifyCooldownSec] = useState(0);
  const [verifyInfoMsg, setVerifyInfoMsg] = useState<string | null>(null);

  // Cambio de contraseña
  const [showPwForm, setShowPwForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  useEffect(() => {
    if (verifyCooldownSec <= 0) return undefined;
    const timer = setTimeout(() => setVerifyCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [verifyCooldownSec]);

  // Borrado de cuenta
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Fase 4: Estadísticas, QR amistad y Web Push
  const [collectorStats, setCollectorStats] = useState<CollectorStatsResponse | null>(null);
  const [regenInviteLoading, setRegenInviteLoading] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [devicePushStatus, setDevicePushStatus] = useState<DevicePushStatus | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (userId) {
        refreshMe({ force: false });
        meApi
          .getStats()
          .then(setCollectorStats)
          .catch(() => {});
        getDevicePushStatus()
          .then(setDevicePushStatus)
          .catch(() => {});
      }
    }, [userId, refreshMe])
  );

  if (!loading && !user) {
    return <Redirect href="/auth/login" />;
  }

  const promptLockedOrigin = (
    name: string,
    unlockAchName: string | null,
    source?: string,
    priceChapas?: number | null
  ) => {
    if (source === 'shop') {
      showConfirm(
        `${name} · La Bodega`,
        `Este artículo se compra en La Bodega por ${(priceChapas ?? 0).toLocaleString('es-ES')} Chapas. ¿Quieres ir a La Bodega?`,
        () => router.push('/(tabs)/shop'),
        { confirmText: 'Ir a La Bodega' }
      );
      return;
    }
    showAlert(
      'Artículo bloqueado',
      `Se desbloquea al completar el logro: ${unlockAchName || 'un logro especial'}`
    );
  };

  const runEquip = async (payload: Parameters<typeof meApi.equip>[0]) => {
    if (saving) return;
    setSaving(true);
    try {
      const updated = await meApi.equip(payload);
      applyMeProfile(updated);
      if (updated.newlyUnlocked?.length) {
        showAchievements(updated.newlyUnlocked);
      }
      setEditingSlot(null);
      setRelicPickTarget(null);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo equipar.');
    } finally {
      setSaving(false);
    }
  };

  const handleTitlePress = (item: TitleItem) => {
    if (!item.unlocked) {
      promptLockedOrigin(
        item.name,
        item.unlockAchievementName,
        item.source,
        item.priceChapas
      );
      return;
    }
    if (item.equipped) return;
    runEquip({ equippedTitleId: item.id });
  };

  const handleIconPress = (item: IconItem) => {
    if (!item.unlocked) {
      promptLockedOrigin(
        item.name,
        item.unlockAchievementName,
        item.source,
        item.priceChapas
      );
      return;
    }
    if (item.equipped) return;
    runEquip({ equippedIconId: item.id });
  };

  const handleCosmeticPress = (item: CosmeticItem) => {
    if (!item.unlocked) {
      promptLockedOrigin(
        item.name,
        item.unlockAchievementName,
        item.source,
        item.priceChapas
      );
      return;
    }
    if (item.type === 'relic') {
      setRelicPickTarget(item);
      return;
    }
    if (item.equipped) return;
    if (item.type === 'frame') runEquip({ equippedFrameId: item.id });
    else if (item.type === 'card_style') runEquip({ equippedCardStyleId: item.id });
    else if (item.type === 'color_theme') runEquip({ equippedColorThemeId: item.id });
  };

  const assignRelicToSlot = (slot: 1 | 2 | 3, relicId: number | null) => {
    if (slot === 1) runEquip({ showcaseSlot1Id: relicId });
    else if (slot === 2) runEquip({ showcaseSlot2Id: relicId });
    else runEquip({ showcaseSlot3Id: relicId });
  };

  const handleOpenVerifyForm = () => {
    setShowVerifyForm((v) => {
      const next = !v;
      if (next) {
        setVerifyStep('email');
        setVerifyEmailInput(meProfile?.user.email ?? user?.email ?? '');
        setVerifyCodeInput('');
        setVerifyId(undefined);
        setVerifyInfoMsg(null);
      }
      return next;
    });
  };

  const handleRequestAccountVerifyCode = async () => {
    const cleanEmail = verifyEmailInput.trim().toLowerCase();
    if (!cleanEmail) {
      showAlert('Falta el correo', 'Introduce el correo electrónico al que enviar el código.');
      return;
    }
    setVerifyBusy(true);
    try {
      const res = await meApi.requestEmailVerification(cleanEmail);
      setVerifyId(res.verificationId);
      setVerifyCodeInput('');
      setVerifyStep('code');
      setVerifyCooldownSec(45);
      setVerifyInfoMsg(
        res.devCode
          ? `${res.message} (Código dev: ${res.devCode})`
          : res.message
      );
    } catch (err) {
      showAlert(
        'Error al enviar código',
        err instanceof Error ? err.message : 'No se pudo enviar el código de verificación.'
      );
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleConfirmAccountVerifyCode = async () => {
    const cleanEmail = verifyEmailInput.trim().toLowerCase();
    const cleanCode = verifyCodeInput.replace(/\D/g, '').slice(0, 4);
    if (cleanCode.length !== 4) {
      showAlert('Código inválido', 'Introduce el código numérico de 4 cifras.');
      return;
    }
    setVerifyBusy(true);
    try {
      const res = await meApi.confirmEmailVerification({
        email: cleanEmail,
        code: cleanCode,
        verificationId: verifyId,
      });
      applyMeProfile(res);
      setShowVerifyForm(false);
      setVerifyCodeInput('');
      setVerifyInfoMsg(null);
      showAlert('Cuenta verificada', res.message || 'Tu correo ha sido verificado correctamente.');
    } catch (err) {
      showAlert(
        'No se pudo verificar',
        err instanceof Error ? err.message : 'El código es incorrecto o ha caducado.'
      );
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleChangePassword = async () => {
    if (!currentPassword || !newPassword) {
      showAlert('Campos incompletos', 'Introduce tu contraseña actual y la nueva.');
      return;
    }
    setPwSaving(true);
    try {
      const res = await meApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setShowPwForm(false);
      showAlert('Contraseña actualizada', res.message);
    } catch (err) {
      showAlert(
        'No se pudo cambiar',
        err instanceof Error ? err.message : 'Error al cambiar la contraseña.'
      );
    } finally {
      setPwSaving(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!deletePassword) {
      showAlert('Contraseña requerida', 'Introduce tu contraseña para confirmar.');
      return;
    }
    setDeletingAccount(true);
    try {
      await meApi.deleteAccount(deletePassword);
      setDeleteModalVisible(false);
      await logout();
    } catch (err) {
      showAlert(
        'Error al eliminar cuenta',
        err instanceof Error ? err.message : 'No se pudo eliminar la cuenta.'
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleLogout = () => {
    showConfirm(
      'Cerrar sesión',
      '¿Seguro que quieres salir de tu cuenta en BeerDex?',
      () => {
        void logout();
      },
      { confirmText: 'Cerrar sesión', destructive: true }
    );
  };

  const friendInviteCode = meProfile?.user.friendInviteCode || user?.friendInviteCode || '';
  const originUrl =
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? window.location.origin
      : 'https://beerdex-app-sigma.vercel.app';
  const friendInviteUrl = friendInviteCode
    ? `${originUrl}/invite/friend/${friendInviteCode}`
    : '';

  const handleShareFriendInvite = async () => {
    if (!friendInviteUrl) return;
    if (Platform.OS === 'web') {
      try {
        const nav = globalThis.navigator as Navigator | undefined;
        if (nav?.clipboard?.writeText) {
          await nav.clipboard.writeText(friendInviteUrl);
          showAlert('Enlace copiado', `Comparte este enlace para añadir amigos:\n${friendInviteUrl}`);
          return;
        }
      } catch {
        // continuar al Share nativo o alerta
      }
    }
    try {
      await Share.share({
        message: `¡Agrégate a mis amigos en BeerDex! ${friendInviteUrl}`,
        url: friendInviteUrl,
      });
    } catch {
      showAlert('Tu enlace de amistad', friendInviteUrl);
    }
  };

  const handleRegenFriendInvite = async () => {
    if (regenInviteLoading) return;
    setRegenInviteLoading(true);
    try {
      await socialApi.regenerateFriendInviteCode();
      await refreshMe({ force: true });
      showAlert(
        'Código regenerado',
        'Tu nuevo código y QR de amistad ya están activos. El enlace anterior ha quedado anulado.'
      );
    } catch (err) {
      showAlert(
        'No se pudo regenerar',
        err instanceof Error ? err.message : 'Inténtalo de nuevo.'
      );
    } finally {
      setRegenInviteLoading(false);
    }
  };

  const handleTogglePush = async (enable: boolean) => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      if (!enable) {
        await disableDeviceWebPush();
        await refreshMe({ force: true });
        setDevicePushStatus(await getDevicePushStatus());
        showAlert('Push desactivado', 'Has silenciado las notificaciones push en este perfil.');
        return;
      }

      const result = await enableDeviceWebPush();
      if (!result.ok) {
        showAlert(result.title, result.message);
        return;
      }

      await refreshMe({ force: true });
      setDevicePushStatus(await getDevicePushStatus());
      showAlert(
        '¡Push activado!',
        'Recibirás avisos al móvil cuando un amigo registre una cerveza, te envíe solicitudes, brinde por tus logros o haya hitos en tu Taberna.'
      );
    } catch (err) {
      showAlert(
        'Error al configurar Push',
        err instanceof Error ? err.message : 'No se pudo activar Web Push.'
      );
    } finally {
      setPushBusy(false);
    }
  };

  const profile = meProfile;
  const showcaseSlots = profile?.user.showcaseRelics ?? [null, null, null];
  const unlockedRelics = (profile?.cosmetics.relics ?? []).filter((r) => r.unlocked);

  const renderUnlockBadge = (
    item: { unlocked: boolean; equipped: boolean; source?: string; priceChapas?: number | null }
  ) => {
    if (item.equipped) {
      return (
        <View
          style={[
            styles.equippedPill,
            { backgroundColor: theme.tintBg, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.equippedTag, { color: theme.bright }]}>EQUIPADO</Text>
        </View>
      );
    }
    if (!item.unlocked) {
      return (
        <Text style={styles.lockedTag}>
          {item.source === 'shop' ? `${item.priceChapas ?? 0} CHAPAS` : 'LOGRO'}
        </Text>
      );
    }
    return (
      <View style={styles.equipPill}>
        <Text style={styles.equipActionTag}>Equipar</Text>
      </View>
    );
  };

  return (
    <View style={styles.root}>
      {/* Cabecera superior */}
      <View style={[styles.topHeaderOuter, { paddingTop: Math.max(insets.top, 8) + 8 }]}>
        <View style={styles.topHeader}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/menu'))}
            style={styles.backBtn}
          >
            <Ionicons name="arrow-back" size={20} color={theme.bright} />
            <Text style={[styles.backText, { color: theme.bright }]}>Volver</Text>
          </Pressable>
          <Text style={styles.headerTitle}>Mi Perfil</Text>
          <View
            style={[
              styles.headerChapasPill,
              { backgroundColor: theme.tintBg, borderColor: theme.border },
            ]}
          >
            <ChapaCoinIcon size={14} />
            <Text style={[styles.headerChapasText, { color: theme.bright }]}>
              {(profile?.user.chapas ?? user?.chapas ?? 0).toLocaleString('es-ES')}
            </Text>
          </View>
        </View>
      </View>

      {/* Selector horizontal de pestañas */}
      <View style={styles.navbarWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.navbarScroll}
        >
          {PROFILE_TABS.map((item) => {
            const active = tab === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setTab(item.key)}
                style={[
                  styles.navTab,
                  active && {
                    backgroundColor: COLORS.elevated,
                    borderColor: theme.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.navText,
                    active && { color: theme.bright, fontWeight: '800' },
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {!profile ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {tab === 'perfil' ? (
            <View style={styles.profileWrap}>
              <LinearGradient
                colors={GRADIENTS.hero}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.identityCard, { borderColor: theme.border }, SHADOWS.card]}
              >
                <ProfileIcon
                  imageUrl={profile.user.equippedIcon.imageUrl}
                  size={82}
                  highlight
                  frameCode={profile.user.equippedFrame?.code}
                  frameMetadata={profile.user.equippedFrame?.metadata}
                />
                <Text style={styles.username}>{profile.user.username}</Text>
                <View style={styles.heroBadgesRow}>
                  <View
                    style={[
                      styles.equippedTitlePill,
                      { backgroundColor: theme.tintBg, borderColor: theme.border },
                    ]}
                  >
                    <Ionicons name="ribbon" size={13} color={theme.bright} />
                    <Text style={[styles.equippedTitleText, { color: theme.bright }]}>
                      {profile.user.equippedTitle.name}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.equippedTitlePill,
                      { backgroundColor: theme.tintBg, borderColor: theme.border },
                    ]}
                  >
                    <ChapaCoinIcon size={14} />
                    <Text style={[styles.equippedTitleText, { color: theme.bright }]}>
                      {profile.user.chapas.toLocaleString('es-ES')} Chapas
                    </Text>
                  </View>
                </View>

                <View style={styles.heroStatsStrip}>
                  <View style={styles.heroStatItem}>
                    <Text style={[styles.heroStatVal, { color: theme.bright }]}>
                      {profile.stats.beersRegistered} / {profile.stats.beersTotal}
                    </Text>
                    <Text style={styles.heroStatLabel}>Cervezas BeerDex</Text>
                  </View>
                  <View style={styles.heroStatDivider} />
                  <View style={styles.heroStatItem}>
                    <Text style={[styles.heroStatVal, { color: theme.bright }]}>
                      {profile.stats.achievementsUnlocked} / {profile.stats.achievementsTotal}
                    </Text>
                    <Text style={styles.heroStatLabel}>Logros completados</Text>
                  </View>
                </View>
              </LinearGradient>

              {/* Vitrina de Reliquias (3 cajas cuadradas simétricas) */}
              <LinearGradient
                colors={GRADIENTS.card}
                style={[styles.infoCard, SHADOWS.card]}
              >
                <View style={styles.vitrinaHeader}>
                  <View style={styles.vitrinaTopActionsRow}>
                    <Pressable
                      onPress={() => setTab('vitrina')}
                      style={[
                        styles.vitrinaLinkBtn,
                        { backgroundColor: theme.tintBg, borderColor: theme.border },
                      ]}
                    >
                      <Text style={[styles.vitrinaLink, { color: theme.bright }]}>Ver todas</Text>
                      <Ionicons name="chevron-forward" size={13} color={theme.bright} />
                    </Pressable>
                    <Pressable
                      onPress={() => router.push('/treasury')}
                      style={[
                        styles.vitrinaLinkBtn,
                        { backgroundColor: 'rgba(12, 9, 8, 0.7)', borderColor: theme.border },
                      ]}
                    >
                      <Ionicons name="diamond-outline" size={13} color={theme.bright} />
                      <Text style={[styles.vitrinaLink, { color: theme.bright }]}>Tesorería</Text>
                    </Pressable>
                  </View>
                  <View style={styles.vitrinaTitleBlock}>
                    <Text style={styles.vitrinaTitle}>Vitrina de Reliquias</Text>
                    <Text style={styles.vitrinaSub}>
                      Toca cualquier hueco para exponer tus reliquias activas ({profile.activeRelicsSummary?.activeCount ?? 0}/3)
                    </Text>
                  </View>
                </View>

                <View style={styles.vitrinaRow}>
                  {([0, 1, 2] as const).map((idx) => {
                    const relic = showcaseSlots[idx] ?? null;
                    const slotNum = (idx + 1) as 1 | 2 | 3;
                    const relicLvl = relic?.relicPower?.level ?? 1;
                    return (
                      <Pressable
                        key={idx}
                        onPress={() => setEditingSlot(slotNum)}
                        style={[
                          styles.vitrinaSlot,
                          relic && { borderColor: theme.border },
                        ]}
                      >
                        <LinearGradient
                          colors={
                            relic
                              ? ['#2A1F14', '#140F0B', '#090706']
                              : ['#17120E', '#0D0A08']
                          }
                          start={{ x: 0.5, y: 0 }}
                          end={{ x: 0.5, y: 1 }}
                          style={styles.vitrinaSlotGrad}
                        >
                          {relic ? (
                            <>
                              <View style={styles.vitrinaSlotTopBar}>
                                <View style={styles.vitrinaLightBar} />
                                <View style={[styles.vitrinaLvBadge, { borderColor: theme.border }]}>
                                  <Text style={[styles.vitrinaLvText, { color: theme.bright }]}>
                                    Nv.{relicLvl}
                                  </Text>
                                </View>
                              </View>
                              <RelicIcon
                                previewKey={relic.previewKey}
                                size={56}
                                pedestal
                                level={relicLvl}
                              />
                              <View style={styles.vitrinaPlaque}>
                                <Text style={styles.vitrinaSlotName} numberOfLines={1}>
                                  {relic.name}
                                </Text>
                                {relic.relicPower?.shortTag ? (
                                  <Text
                                    style={[styles.vitrinaSlotPower, { color: theme.bright }]}
                                    numberOfLines={1}
                                  >
                                    {relic.relicPower.shortTag}
                                  </Text>
                                ) : null}
                              </View>
                            </>
                          ) : (
                            <View style={styles.vitrinaEmptyInner}>
                              <Ionicons name="add-circle-outline" size={24} color={COLORS.textMuted} />
                              <Text style={styles.vitrinaEmptyText}>Hueco {slotNum}</Text>
                            </View>
                          )}
                        </LinearGradient>
                      </Pressable>
                    );
                  })}
                </View>
              </LinearGradient>

              {/* Resumen de personalización activa */}
              <LinearGradient
                colors={GRADIENTS.card}
                style={[styles.infoCard, SHADOWS.card]}
              >
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Marco equipado</Text>
                  <Text style={styles.infoVal}>
                    {profile.user.equippedFrame?.name || 'Marco Estándar'}
                  </Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Carta 3D</Text>
                  <Text style={styles.infoVal}>
                    {profile.user.equippedCardStyle?.name || 'Carta Clásica Ámbar'}
                  </Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Tema de color</Text>
                  <Text style={styles.infoVal}>
                    {profile.user.equippedColorTheme?.name || 'Ámbar Clásico'}
                  </Text>
                </View>
                <View style={styles.divider} />
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Correo electrónico</Text>
                  <View style={styles.emailValWrap}>
                    <Text style={styles.infoVal} numberOfLines={1}>
                      {profile.user.email}
                    </Text>
                    <View
                      style={[
                        styles.emailBadge,
                        profile.user.isVerificada
                          ? { backgroundColor: COLORS.successBg, borderColor: COLORS.success }
                          : { backgroundColor: COLORS.amberBg, borderColor: COLORS.amber },
                      ]}
                    >
                      <Text
                        style={[
                          styles.emailBadgeText,
                          {
                            color: profile.user.isVerificada
                              ? COLORS.success
                              : COLORS.amberBright,
                          },
                        ]}
                      >
                        {profile.user.isVerificada ? 'Verificado' : 'Sin verificar'}
                      </Text>
                    </View>
                  </View>
                </View>
                <View style={styles.divider} />
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Fecha de registro</Text>
                  <Text style={styles.infoVal}>
                    {formatDateDDMMYYYY(profile.user.createdAt)}
                  </Text>
                </View>
              </LinearGradient>

              {/* Resumen del Coleccionista (Bloque 1) */}
              {collectorStats ? (
                <LinearGradient
                  colors={GRADIENTS.card}
                  style={[styles.infoCard, SHADOWS.card]}
                >
                  <View style={styles.statsSectionHeader}>
                    <Ionicons name="analytics-outline" size={18} color={theme.bright} />
                    <Text style={styles.statsSectionTitle}>Resumen del Coleccionista</Text>
                  </View>

                  <View style={styles.kpiRow}>
                    <View style={styles.kpiBox}>
                      <Text style={[styles.kpiVal, { color: theme.bright }]}>
                        {collectorStats.averageRating !== null
                          ? `${collectorStats.averageRating.toFixed(1)}★`
                          : '—'}
                      </Text>
                      <Text style={styles.kpiLabel}>Nota media</Text>
                    </View>
                    <View style={styles.kpiBox}>
                      <Text style={[styles.kpiVal, { color: theme.bright }]}>
                        {collectorStats.averageAbv !== null
                          ? `${collectorStats.averageAbv.toFixed(1)}%`
                          : '—'}
                      </Text>
                      <Text style={styles.kpiLabel}>ABV medio</Text>
                    </View>
                    <View style={styles.kpiBox}>
                      <Text style={[styles.kpiVal, { color: theme.bright }]}>
                        {collectorStats.currentStreakDays}d / {collectorStats.maxStreakDays}d
                      </Text>
                      <Text style={styles.kpiLabel}>Racha actual/máx</Text>
                    </View>
                  </View>

                  <View style={styles.favGrid}>
                    <View style={styles.favRow}>
                      <Text style={styles.favLabel}>Estilo favorito</Text>
                      <Text style={styles.favValue} numberOfLines={1}>
                        {collectorStats.favoriteStyle
                          ? `${collectorStats.favoriteStyle.name} (${collectorStats.favoriteStyle.count})`
                          : 'Sin registros'}
                      </Text>
                    </View>
                    <View style={styles.favRow}>
                      <Text style={styles.favLabel}>País favorito</Text>
                      <Text style={styles.favValue} numberOfLines={1}>
                        {collectorStats.favoriteCountry
                          ? `${collectorStats.favoriteCountry.name} (${collectorStats.favoriteCountry.count})`
                          : 'Sin registros'}
                      </Text>
                    </View>
                    <View style={styles.favRow}>
                      <Text style={styles.favLabel}>Casa predilecta</Text>
                      <Text style={styles.favValue} numberOfLines={1}>
                        {collectorStats.favoriteBrand
                          ? `${collectorStats.favoriteBrand.name} (${collectorStats.favoriteBrand.count}/${collectorStats.favoriteBrand.total})`
                          : 'Sin registros'}
                      </Text>
                    </View>
                    <View style={styles.favRow}>
                      <Text style={styles.favLabel}>Formato dominante</Text>
                      <Text style={styles.favValue}>
                        {collectorStats.dominantFormat
                          ? `${FORMAT_LABELS[collectorStats.dominantFormat.format]} (${collectorStats.dominantFormat.count})`
                          : 'Sin registros'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.formatBarsWrap}>
                    {collectorStats.formatBreakdown.map((fmt) => {
                      const pct = fmt.total > 0 ? Math.round((fmt.count / fmt.total) * 100) : 0;
                      return (
                        <View key={fmt.format} style={styles.formatBarItem}>
                          <View style={styles.formatBarHead}>
                            <Text style={styles.formatBarName}>
                              {FORMAT_LABELS[fmt.format as BeerFormat] ?? fmt.format}
                            </Text>
                            <Text style={styles.formatBarCount}>
                              {fmt.count}/{fmt.total}
                            </Text>
                          </View>
                          <View style={styles.formatBarTrack}>
                            <View
                              style={[
                                styles.formatBarFill,
                                { width: `${pct}%`, backgroundColor: theme.primary },
                              ]}
                            />
                          </View>
                        </View>
                      );
                    })}
                  </View>

                  {collectorStats.monthlyActivity.length > 0 ? (
                    <View style={styles.monthlyWrap}>
                      <Text style={styles.monthlyTitle}>Actividad últimos 6 meses</Text>
                      <View style={styles.monthlyBarsRow}>
                        {(() => {
                          const maxVal = Math.max(
                            1,
                            ...collectorStats.monthlyActivity.map((m) => m.count)
                          );
                          return collectorStats.monthlyActivity.map((m) => {
                            const h = m.count > 0 ? Math.max(8, Math.round((m.count / maxVal) * 44)) : 4;
                            return (
                              <View key={m.month} style={styles.monthlyCol}>
                                <Text style={styles.monthlyCount}>{m.count}</Text>
                                <View style={styles.monthlyBarBg}>
                                  <View
                                    style={[
                                      styles.monthlyBarFill,
                                      {
                                        height: h,
                                        backgroundColor:
                                          m.count > 0 ? theme.primary : COLORS.border,
                                      },
                                    ]}
                                  />
                                </View>
                                <Text style={styles.monthlyLabel}>{m.label}</Text>
                              </View>
                            );
                          });
                        })()}
                      </View>
                    </View>
                  ) : null}
                </LinearGradient>
              ) : null}

              {/* Invitación rápida por QR y enlace (Bloque 2) */}
              {friendInviteUrl ? (
                <LinearGradient
                  colors={GRADIENTS.card}
                  style={[styles.infoCard, SHADOWS.card]}
                >
                  <View style={styles.statsSectionHeader}>
                    <Ionicons name="qr-code-outline" size={18} color={theme.bright} />
                    <Text style={styles.statsSectionTitle}>Tu QR de Amistad</Text>
                  </View>
                  <Text style={styles.pushHint}>
                    Cualquier amigo que escanee este código o abra tu enlace se conectará contigo al instante.
                  </Text>
                  <QrCodeSvg value={friendInviteUrl} size={146} />
                  <Text style={styles.inviteCodeBadge}>Código: {friendInviteCode}</Text>
                  <View style={styles.inviteBtnRow}>
                    <Pressable
                      onPress={() => void handleShareFriendInvite()}
                      style={[
                        styles.inviteActionBtn,
                        { backgroundColor: theme.tintBg, borderColor: theme.border },
                      ]}
                    >
                      <Ionicons name="share-social-outline" size={16} color={theme.bright} />
                      <Text style={[styles.inviteActionText, { color: theme.bright }]}>
                        Copiar / Compartir
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void handleRegenFriendInvite()}
                      disabled={regenInviteLoading}
                      style={styles.inviteSecondaryBtn}
                    >
                      {regenInviteLoading ? (
                        <ActivityIndicator size="small" color={COLORS.textSecondary} />
                      ) : (
                        <>
                          <Ionicons name="refresh-outline" size={16} color={COLORS.textSecondary} />
                          <Text style={styles.inviteSecondaryText}>Regenerar</Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                </LinearGradient>
              ) : null}

              {/* Notificaciones Web Push (Bloque 2 + estado real por dispositivo) */}
              {(() => {
                const isActiveOnDevice = Boolean(
                  profile.user.pushEnabled && devicePushStatus?.hasActiveSubscription
                );
                const needsIosInstall = Boolean(devicePushStatus?.isIosBrowserNotStandalone);
                const enabledWithoutDeviceSub = Boolean(
                  profile.user.pushEnabled && !devicePushStatus?.hasActiveSubscription
                );
                const badgeLabel = isActiveOnDevice
                  ? 'ACTIVAS'
                  : needsIosInstall
                    ? 'INSTALAR PWA'
                    : enabledWithoutDeviceSub
                      ? 'SIN ACTIVAR AQUÍ'
                      : 'DESACTIVADAS';
                const badgeColors = isActiveOnDevice
                  ? {
                      bg: COLORS.successBg,
                      border: COLORS.success,
                      text: COLORS.success,
                    }
                  : needsIosInstall || enabledWithoutDeviceSub
                    ? {
                        bg: COLORS.amberBg,
                        border: COLORS.amber,
                        text: COLORS.amberBright,
                      }
                    : {
                        bg: COLORS.elevated,
                        border: COLORS.border,
                        text: COLORS.textMuted,
                      };
                return (
                  <LinearGradient
                    colors={GRADIENTS.card}
                    style={[styles.infoCard, SHADOWS.card]}
                  >
                    <View style={styles.statsSectionHeader}>
                      <Ionicons name="notifications-outline" size={18} color={theme.bright} />
                      <Text style={styles.statsSectionTitle}>Notificaciones Push (PWA)</Text>
                      <View
                        style={[
                          styles.pushStatusBadge,
                          { backgroundColor: badgeColors.bg, borderColor: badgeColors.border },
                        ]}
                      >
                        <Text style={[styles.pushStatusText, { color: badgeColors.text }]}>
                          {badgeLabel}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.pushHint}>
                      {needsIosInstall
                        ? 'En iPhone/Safari debes pulsar Compartir → Añadir a pantalla de inicio y abrir BeerDex desde el icono instalado para activar notificaciones push.'
                        : 'Recibe alertas en tu móvil cuando un amigo registre una nueva cerveza, te envíe solicitudes, brinde por tus logros o haya hitos en tus Tabernas.'}
                    </Text>
                    <Pressable
                      onPress={() => void handleTogglePush(!isActiveOnDevice)}
                      disabled={pushBusy}
                      style={[
                        styles.pushActionBtn,
                        isActiveOnDevice
                          ? styles.inviteSecondaryBtn
                          : { backgroundColor: theme.tintBg, borderColor: theme.border },
                      ]}
                    >
                      {pushBusy ? (
                        <ActivityIndicator size="small" color={theme.bright} />
                      ) : (
                        <>
                          <Ionicons
                            name={
                              isActiveOnDevice
                                ? 'notifications-off-outline'
                                : 'notifications'
                            }
                            size={17}
                            color={isActiveOnDevice ? COLORS.textSecondary : theme.bright}
                          />
                          <Text
                            style={[
                              styles.inviteActionText,
                              {
                                color: isActiveOnDevice
                                  ? COLORS.textSecondary
                                  : theme.bright,
                              },
                            ]}
                          >
                            {isActiveOnDevice
                              ? 'Desactivar avisos Push'
                              : 'Activar avisos Push en este dispositivo'}
                          </Text>
                        </>
                      )}
                    </Pressable>
                  </LinearGradient>
                );
              })()}

              {/* Verificar mi correo (encima de Cambiar contraseña) */}
              <LinearGradient
                colors={GRADIENTS.card}
                style={[
                  styles.securityCard,
                  SHADOWS.card,
                  !profile.user.isVerificada &&
                    profile.user.verificationExpired && {
                      borderColor: COLORS.danger,
                    },
                ]}
              >
                {profile.user.isVerificada ? (
                  <View style={styles.securityToggle}>
                    <View style={styles.securityLeft}>
                      <Ionicons
                        name="checkmark-circle"
                        size={20}
                        color={COLORS.success}
                      />
                      <View>
                        <Text style={styles.securityTitle}>Correo verificado</Text>
                        <Text style={styles.verifySubText}>{profile.user.email}</Text>
                      </View>
                    </View>
                    <View
                      style={[
                        styles.pushStatusBadge,
                        { backgroundColor: COLORS.successBg, borderColor: COLORS.success },
                      ]}
                    >
                      <Text style={[styles.pushStatusText, { color: COLORS.success }]}>
                        VERIFICADA
                      </Text>
                    </View>
                  </View>
                ) : (
                  <>
                    <Pressable
                      onPress={handleOpenVerifyForm}
                      style={styles.securityToggle}
                    >
                      <View style={styles.securityLeft}>
                        <Ionicons
                          name="mail-unread-outline"
                          size={20}
                          color={
                            profile.user.verificationExpired
                              ? COLORS.danger
                              : COLORS.amberBright
                          }
                        />
                        <Text style={styles.securityTitle}>Verificar mi correo</Text>
                      </View>
                      <View style={styles.verifyRightWrap}>
                        <View
                          style={[
                            styles.pushStatusBadge,
                            profile.user.verificationExpired
                              ? {
                                  backgroundColor: COLORS.dangerBg,
                                  borderColor: COLORS.danger,
                                }
                              : {
                                  backgroundColor: COLORS.amberBg,
                                  borderColor: COLORS.amber,
                                },
                          ]}
                        >
                          <Text
                            style={[
                              styles.pushStatusText,
                              {
                                color: profile.user.verificationExpired
                                  ? COLORS.danger
                                  : COLORS.amberBright,
                              },
                            ]}
                          >
                            {profile.user.verificationExpired
                              ? 'PLAZO VENCIDO'
                              : `PENDIENTE · ${profile.user.verificationDaysLeft ?? 30}d`}
                          </Text>
                        </View>
                        <Ionicons
                          name={showVerifyForm ? 'chevron-up' : 'chevron-down'}
                          size={20}
                          color={COLORS.textSecondary}
                        />
                      </View>
                    </Pressable>

                    {showVerifyForm ? (
                      <View style={styles.pwForm}>
                        {verifyStep === 'email' ? (
                          <>
                            <Text style={styles.verifyHintText}>
                              Puedes dejar tu correo actual o indicar otro. Te enviaremos un código de 4 cifras desde beerdexoficial@gmail.com.
                            </Text>
                            <TextInput
                              value={verifyEmailInput}
                              onChangeText={setVerifyEmailInput}
                              placeholder="tu@correo.com"
                              placeholderTextColor={COLORS.textMuted}
                              keyboardType="email-address"
                              autoCapitalize="none"
                              autoCorrect={false}
                              style={styles.input}
                            />
                            <Pressable
                              onPress={handleRequestAccountVerifyCode}
                              disabled={verifyBusy}
                            >
                              <LinearGradient
                                colors={theme.gradientBtn}
                                style={[styles.primaryBtn, verifyBusy && styles.btnDisabled]}
                              >
                                {verifyBusy ? (
                                  <ActivityIndicator color={COLORS.bg} />
                                ) : (
                                  <Text style={styles.primaryBtnText}>Enviar código</Text>
                                )}
                              </LinearGradient>
                            </Pressable>
                          </>
                        ) : (
                          <>
                            <Text style={styles.verifyHintText}>
                              {verifyInfoMsg ||
                                `Introduce el código de 4 cifras enviado desde beerdexoficial@gmail.com a ${verifyEmailInput.trim().toLowerCase()}.`}
                            </Text>
                            <TextInput
                              value={verifyCodeInput}
                              onChangeText={(txt) =>
                                setVerifyCodeInput(txt.replace(/\D/g, '').slice(0, 4))
                              }
                              placeholder="0000"
                              placeholderTextColor={COLORS.textMuted}
                              keyboardType="number-pad"
                              maxLength={4}
                              style={[styles.input, styles.verifyCodeInput]}
                            />
                            <Pressable
                              onPress={handleConfirmAccountVerifyCode}
                              disabled={verifyBusy}
                            >
                              <LinearGradient
                                colors={theme.gradientBtn}
                                style={[styles.primaryBtn, verifyBusy && styles.btnDisabled]}
                              >
                                {verifyBusy ? (
                                  <ActivityIndicator color={COLORS.bg} />
                                ) : (
                                  <Text style={styles.primaryBtnText}>Confirmar código</Text>
                                )}
                              </LinearGradient>
                            </Pressable>
                            <View style={styles.verifyAuxRow}>
                              <Pressable
                                onPress={handleRequestAccountVerifyCode}
                                disabled={verifyBusy || verifyCooldownSec > 0}
                                style={[
                                  styles.verifyAuxBtn,
                                  (verifyBusy || verifyCooldownSec > 0) && styles.btnDisabled,
                                ]}
                              >
                                <Text style={styles.verifyAuxText}>
                                  {verifyCooldownSec > 0
                                    ? `Reenviar (${verifyCooldownSec}s)`
                                    : 'Reenviar código'}
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() => {
                                  setVerifyStep('email');
                                  setVerifyInfoMsg(null);
                                }}
                                disabled={verifyBusy}
                                style={styles.verifyAuxBtn}
                              >
                                <Text style={styles.verifyAuxText}>Cambiar correo</Text>
                              </Pressable>
                            </View>
                          </>
                        )}
                      </View>
                    ) : null}
                  </>
                )}
              </LinearGradient>

              {/* Cambiar contraseña */}
              <LinearGradient
                colors={GRADIENTS.card}
                style={[styles.securityCard, SHADOWS.card]}
              >
                <Pressable
                  onPress={() => setShowPwForm((v) => !v)}
                  style={styles.securityToggle}
                >
                  <View style={styles.securityLeft}>
                    <Ionicons name="key-outline" size={20} color={theme.bright} />
                    <Text style={styles.securityTitle}>Cambiar contraseña</Text>
                  </View>
                  <Ionicons
                    name={showPwForm ? 'chevron-up' : 'chevron-down'}
                    size={20}
                    color={COLORS.textSecondary}
                  />
                </Pressable>

                {showPwForm ? (
                  <View style={styles.pwForm}>
                    <PasswordInput
                      value={currentPassword}
                      onChangeText={setCurrentPassword}
                      placeholder="Contraseña actual"
                      style={styles.input}
                    />
                    <PasswordInput
                      value={newPassword}
                      onChangeText={setNewPassword}
                      placeholder="Nueva contraseña (mín. 6 caracteres)"
                      style={styles.input}
                    />
                    <Pressable onPress={handleChangePassword} disabled={pwSaving}>
                      <LinearGradient
                        colors={theme.gradientBtn}
                        style={[styles.primaryBtn, pwSaving && styles.btnDisabled]}
                      >
                        {pwSaving ? (
                          <ActivityIndicator color={COLORS.bg} />
                        ) : (
                          <Text style={styles.primaryBtnText}>Guardar contraseña</Text>
                        )}
                      </LinearGradient>
                    </Pressable>
                  </View>
                ) : null}
              </LinearGradient>

              {/* Políticas de Privacidad, Términos (+18) y Seguridad */}
              <LinearGradient
                colors={GRADIENTS.card}
                style={[styles.securityCard, SHADOWS.card]}
              >
                <Pressable
                  onPress={() => router.push('/legal')}
                  style={styles.securityToggle}
                >
                  <View style={styles.securityLeft}>
                    <Ionicons name="shield-checkmark-outline" size={20} color={theme.bright} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.securityTitle}>
                        Políticas, Privacidad y Seguridad
                      </Text>
                      <Text style={styles.verifySubText}>
                        {profile.user.acceptedLegalVersion
                          ? `Aceptadas · ${profile.user.acceptedLegalVersion}${
                              profile.user.acceptedLegalAt
                                ? ` (${new Date(profile.user.acceptedLegalAt).toLocaleDateString('es-ES')})`
                                : ''
                            }`
                          : 'Consulta Privacidad, Términos (+18) y Seguridad'}
                      </Text>
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                </Pressable>
              </LinearGradient>

              <Pressable onPress={handleLogout} style={styles.logoutBtn}>
                <Ionicons name="log-out-outline" size={20} color="#FFB4B0" />
                <Text style={styles.logoutText}>Cerrar sesión</Text>
              </Pressable>

              <View style={styles.dangerZone}>
                <Text style={styles.dangerLabel}>Zona de peligro</Text>
                <Pressable
                  onPress={() => {
                    setDeletePassword('');
                    setDeleteModalVisible(true);
                  }}
                  style={styles.deleteAccountBtn}
                >
                  <Ionicons name="trash-outline" size={18} color={COLORS.danger} />
                  <Text style={styles.deleteAccountText}>Eliminar mi cuenta</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {tab === 'titulos' ? (
            <View style={styles.gridList}>
              {profile.titles.map((item) => (
                <Pressable key={item.id} onPress={() => handleTitlePress(item)}>
                  <LinearGradient
                    colors={
                      item.equipped
                        ? GRADIENTS.unlocked
                        : item.unlocked
                        ? GRADIENTS.card
                        : GRADIENTS.locked
                    }
                    style={[
                      styles.titleCard,
                      SHADOWS.card,
                      !item.unlocked && styles.lockedCard,
                      item.equipped && { borderColor: theme.border, borderWidth: 1.5 },
                    ]}
                  >
                    <View style={styles.titleRow}>
                      <View style={styles.titleLeft}>
                        <Ionicons
                          name={
                            !item.unlocked
                              ? 'lock-closed'
                              : item.equipped
                              ? 'checkmark-circle'
                              : 'ribbon-outline'
                          }
                          size={20}
                          color={
                            !item.unlocked
                              ? COLORS.lockedText
                              : item.equipped
                              ? theme.bright
                              : COLORS.textSecondary
                          }
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.titleName,
                              !item.unlocked && styles.lockedText,
                              item.equipped && { color: theme.bright },
                            ]}
                          >
                            {item.name}
                          </Text>
                          {!item.unlocked ? (
                            <Text style={styles.unlockHint}>
                              {item.source === 'shop'
                                ? `La Bodega · ${item.priceChapas} Chapas`
                                : `Logro: ${item.unlockAchievementName || 'Especial'}`}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      {renderUnlockBadge(item)}
                    </View>
                  </LinearGradient>
                </Pressable>
              ))}
            </View>
          ) : null}

          {tab === 'iconos' ? (
            <View style={styles.iconsGrid}>
              {profile.icons.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => handleIconPress(item)}
                  style={styles.iconSlot}
                >
                  <LinearGradient
                    colors={
                      item.equipped
                        ? GRADIENTS.unlocked
                        : item.unlocked
                        ? GRADIENTS.card
                        : GRADIENTS.locked
                    }
                    style={[
                      styles.iconCard,
                      SHADOWS.card,
                      !item.unlocked && styles.lockedCard,
                      item.equipped && { borderColor: theme.border, borderWidth: 1.5 },
                    ]}
                  >
                    <View style={styles.iconWrap}>
                      <ProfileIcon
                        imageUrl={item.imageUrl}
                        size={74}
                        locked={!item.unlocked}
                        highlight={item.equipped}
                      />
                      {!item.unlocked ? (
                        <View style={styles.padlockBadge}>
                          <Ionicons name="lock-closed" size={14} color={COLORS.text} />
                        </View>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.iconName,
                        !item.unlocked && styles.lockedText,
                        item.equipped && { color: theme.bright },
                      ]}
                      numberOfLines={2}
                    >
                      {item.name}
                    </Text>
                    {renderUnlockBadge(item)}
                  </LinearGradient>
                </Pressable>
              ))}
            </View>
          ) : null}

          {tab === 'marcos' ? (
            <View style={styles.iconsGrid}>
              {profile.cosmetics.frames.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => handleCosmeticPress(item)}
                  style={styles.iconSlot}
                >
                  <LinearGradient
                    colors={
                      item.equipped
                        ? GRADIENTS.unlocked
                        : item.unlocked
                        ? GRADIENTS.card
                        : GRADIENTS.locked
                    }
                    style={[
                      styles.iconCard,
                      SHADOWS.card,
                      !item.unlocked && styles.lockedCard,
                      item.equipped && { borderColor: theme.border, borderWidth: 1.5 },
                    ]}
                  >
                    <View style={styles.iconWrap}>
                      <ProfileIcon
                        imageUrl={profile.user.equippedIcon.imageUrl}
                        size={52}
                        locked={!item.unlocked}
                        frameCode={item.code}
                        frameMetadata={item.metadata}
                      />
                      {!item.unlocked ? (
                        <View style={styles.padlockBadge}>
                          <Ionicons name="lock-closed" size={14} color={COLORS.text} />
                        </View>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.iconName,
                        !item.unlocked && styles.lockedText,
                        item.equipped && { color: theme.bright },
                      ]}
                      numberOfLines={2}
                    >
                      {item.name}
                    </Text>
                    {renderUnlockBadge(item)}
                  </LinearGradient>
                </Pressable>
              ))}
            </View>
          ) : null}

          {tab === 'cartas' ? (
            <View style={styles.iconsGrid}>
              {profile.cosmetics.cardStyles.map((item) => {
                const frontColors =
                  Array.isArray(item.metadata?.frontColors) &&
                  item.metadata.frontColors.length >= 2
                    ? ([
                        String(item.metadata.frontColors[0]),
                        String(item.metadata.frontColors[1]),
                      ] as const)
                    : GRADIENTS.unlocked;
                const borderColor =
                  typeof item.metadata?.borderColor === 'string'
                    ? item.metadata.borderColor
                    : COLORS.borderGold;
                const accent =
                  typeof item.metadata?.accentColor === 'string'
                    ? item.metadata.accentColor
                    : COLORS.amberBright;

                return (
                  <Pressable
                    key={item.id}
                    onPress={() => handleCosmeticPress(item)}
                    style={styles.iconSlot}
                  >
                    <LinearGradient
                      colors={
                        item.equipped
                          ? GRADIENTS.unlocked
                          : item.unlocked
                          ? GRADIENTS.card
                          : GRADIENTS.locked
                      }
                      style={[
                        styles.iconCard,
                        SHADOWS.card,
                        !item.unlocked && styles.lockedCard,
                        item.equipped && { borderColor: theme.border, borderWidth: 1.5 },
                      ]}
                    >
                      <LinearGradient
                        colors={frontColors}
                        style={[
                          styles.cardPreviewBox,
                          { borderColor },
                          !item.unlocked && { opacity: 0.45 },
                        ]}
                      >
                        <MedievalCardOrnament compact borderColor={borderColor} accentColor={accent} />
                        <Ionicons name="beer" size={22} color={accent} />
                      </LinearGradient>
                      <Text
                        style={[
                          styles.iconName,
                          !item.unlocked && styles.lockedText,
                          item.equipped && { color: theme.bright },
                        ]}
                        numberOfLines={2}
                      >
                        {item.name}
                      </Text>
                      {renderUnlockBadge(item)}
                    </LinearGradient>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {tab === 'vitrina' ? (
            <View style={{ gap: SPACING.md }}>
              <Pressable
                onPress={() => router.push('/treasury')}
                style={[
                  styles.treasuryBanner,
                  { backgroundColor: theme.tintBg, borderColor: theme.border },
                ]}
              >
                <Ionicons name="diamond" size={18} color={theme.bright} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.treasuryBannerTitle, { color: theme.bright }]}>
                    Ir a Tesorería para mejorar niveles →
                  </Text>
                  <Text style={styles.treasuryBannerSub}>
                    Sube tus reliquias del Nv. 1 al Nv. 5 y potencia tus multiplicadores
                  </Text>
                </View>
              </Pressable>

              <View style={styles.iconsGrid}>
                {profile.cosmetics.relics.map((item) => {
                  const relicLvl = item.relicPower?.level ?? 1;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => handleCosmeticPress(item)}
                      style={styles.iconSlot}
                    >
                      <LinearGradient
                        colors={
                          item.equipped
                            ? GRADIENTS.unlocked
                            : item.unlocked
                            ? GRADIENTS.card
                            : GRADIENTS.locked
                        }
                        style={[
                          styles.iconCard,
                          SHADOWS.card,
                          !item.unlocked && styles.lockedCard,
                          item.equipped && { borderColor: theme.border, borderWidth: 1.5 },
                        ]}
                      >
                        <View style={styles.iconWrap}>
                          <RelicIcon
                            previewKey={item.previewKey}
                            size={76}
                            locked={!item.unlocked}
                            pedestal
                            level={item.unlocked ? relicLvl : undefined}
                          />
                          {!item.unlocked ? (
                            <View style={styles.padlockBadge}>
                              <Ionicons name="lock-closed" size={14} color={COLORS.text} />
                            </View>
                          ) : null}
                        </View>
                        <Text
                          style={[
                            styles.iconName,
                            !item.unlocked && styles.lockedText,
                            item.equipped && { color: theme.bright },
                          ]}
                          numberOfLines={2}
                        >
                          {item.name}
                        </Text>
                        {item.relicPower ? (
                          <Text
                            style={[
                              styles.relicMiniMeta,
                              { color: item.unlocked ? theme.bright : COLORS.textMuted },
                            ]}
                            numberOfLines={1}
                          >
                            {item.unlocked ? `Nv.${relicLvl} · ` : 'Nv.1 · '}
                            {item.relicPower.shortTag}
                          </Text>
                        ) : null}
                        {renderUnlockBadge(item)}
                      </LinearGradient>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {tab === 'colores' ? (
            <View style={styles.gridList}>
              {profile.cosmetics.colorThemes.map((item) => {
                const grad =
                  Array.isArray(item.metadata?.gradientBtn) &&
                  item.metadata.gradientBtn.length >= 3
                    ? ([
                        String(item.metadata.gradientBtn[0]),
                        String(item.metadata.gradientBtn[1]),
                        String(item.metadata.gradientBtn[2]),
                      ] as const)
                    : GRADIENTS.amberBtn;

                return (
                  <Pressable key={item.id} onPress={() => handleCosmeticPress(item)}>
                    <LinearGradient
                      colors={
                        item.equipped
                          ? GRADIENTS.unlocked
                          : item.unlocked
                          ? GRADIENTS.card
                          : GRADIENTS.locked
                      }
                      style={[
                        styles.titleCard,
                        SHADOWS.card,
                        !item.unlocked && styles.lockedCard,
                        item.equipped && { borderColor: theme.border, borderWidth: 1.5 },
                      ]}
                    >
                      <View style={styles.titleRow}>
                        <View style={styles.titleLeft}>
                          <LinearGradient
                            colors={grad}
                            style={[
                              styles.colorCircle,
                              !item.unlocked && { opacity: 0.45 },
                            ]}
                          />
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.titleName,
                                !item.unlocked && styles.lockedText,
                                item.equipped && { color: theme.bright },
                              ]}
                            >
                              {item.name}
                            </Text>
                            <Text style={styles.unlockHint}>
                              {item.unlocked
                                ? item.description
                                : item.source === 'shop'
                                ? `La Bodega · ${item.priceChapas} Chapas`
                                : `Logro: ${item.unlockAchievementName || 'Especial'}`}
                            </Text>
                          </View>
                        </View>
                        {renderUnlockBadge(item)}
                      </View>
                    </LinearGradient>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </ScrollView>
      )}

      {/* Modal elegir reliquia para un hueco de vitrina */}
      <Modal
        visible={editingSlot !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingSlot(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { borderColor: theme.border }, SHADOWS.card]}>
            <Text style={[styles.modalTitle, { color: theme.bright }]}>
              Hueco {editingSlot} de la Vitrina
            </Text>
            {unlockedRelics.length === 0 ? (
              <Text style={styles.modalBody}>
                Aún no tienes reliquias desbloqueadas. Consíguelas completando logros o comprándolas en La Bodega.
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 280, width: '100%' }} contentContainerStyle={{ gap: 8 }}>
                {unlockedRelics.map((relic) => (
                  <Pressable
                    key={relic.id}
                    onPress={() => editingSlot && assignRelicToSlot(editingSlot, relic.id)}
                    style={[
                      styles.relicPickRow,
                      { borderColor: COLORS.borderStrong },
                    ]}
                  >
                    <RelicIcon previewKey={relic.previewKey} size={40} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.relicPickName}>{relic.name}</Text>
                      <Text style={styles.relicPickDesc} numberOfLines={1}>
                        {relic.description}
                      </Text>
                    </View>
                    <Ionicons name="checkmark-circle-outline" size={20} color={theme.bright} />
                  </Pressable>
                ))}
              </ScrollView>
            )}
            <View style={styles.modalActions}>
              {editingSlot && showcaseSlots[editingSlot - 1] ? (
                <Pressable
                  onPress={() => assignRelicToSlot(editingSlot, null)}
                  style={styles.cancelBtn}
                >
                  <Text style={[styles.cancelBtnText, { color: COLORS.danger }]}>Vaciar hueco</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => setEditingSlot(null)} style={styles.cancelBtn}>
                <Text style={styles.cancelBtnText}>Cerrar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal elegir en qué hueco colocar una reliquia desde la pestaña Vitrina */}
      <Modal
        visible={Boolean(relicPickTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setRelicPickTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { borderColor: theme.border }, SHADOWS.card]}>
            <Text style={[styles.modalTitle, { color: theme.bright }]}>
              Colocar "{relicPickTarget?.name}"
            </Text>
            <View style={styles.slotsChoiceRow}>
              {([1, 2, 3] as const).map((slotNum) => {
                const current = showcaseSlots[slotNum - 1];
                return (
                  <Pressable
                    key={slotNum}
                    onPress={() =>
                      relicPickTarget && assignRelicToSlot(slotNum, relicPickTarget.id)
                    }
                    style={[
                      styles.slotChoiceBtn,
                      { borderColor: theme.border, backgroundColor: theme.tintBg },
                    ]}
                  >
                    <Text style={[styles.slotChoiceTitle, { color: theme.bright }]}>
                      Hueco {slotNum}
                    </Text>
                    <Text style={styles.slotChoiceSub} numberOfLines={1}>
                      {current ? current.name : 'Vacío'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              onPress={() => setRelicPickTarget(null)}
              style={[styles.cancelBtn, { width: '100%', flex: undefined }]}
            >
              <Text style={styles.cancelBtnText}>Cancelar</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Modal confirmar eliminación de cuenta */}
      <Modal
        visible={deleteModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, SHADOWS.card]}>
            <Text style={styles.modalTitle}>Eliminar cuenta definitivamente</Text>
            <Text style={styles.modalBody}>
              Esta acción borrará tu perfil, tus cervezas registradas, tus fotos personales, tus logros y tus amistades de forma irreversible. Introduce tu contraseña para confirmar:
            </Text>
            <PasswordInput
              value={deletePassword}
              onChangeText={setDeletePassword}
              placeholder="Tu contraseña actual"
              style={styles.input}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setDeleteModalVisible(false)}
                disabled={deletingAccount}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancelar</Text>
              </Pressable>
              <Pressable
                onPress={handleConfirmDeleteAccount}
                disabled={deletingAccount}
                style={styles.confirmDeleteBtn}
              >
                {deletingAccount ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.confirmDeleteText}>Eliminar</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.screenBg,
  },
  topHeaderOuter: {
    backgroundColor: COLORS.surfaceGlass,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    ...WEB_GLASS,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    maxWidth: 780,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.md,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 74,
  },
  backText: {
    fontSize: 14,
    fontWeight: '700',
  },
  headerTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: '800',
  },
  headerChapasPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    minWidth: 74,
    justifyContent: 'center',
  },
  headerChapasText: {
    fontFamily: FONTS.display,
    fontSize: 12.5,
    fontWeight: '900',
  },
  navbarWrap: {
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xs,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
  },
  navbarScroll: {
    paddingHorizontal: SPACING.lg,
    gap: 8,
  },
  navTab: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    alignItems: 'center',
    borderRadius: RADIUS.pill,
    backgroundColor: '#120E0C',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  navText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: SPACING.lg,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: SPACING.xxl,
  },
  profileWrap: {
    gap: SPACING.lg,
  },
  identityCard: {
    borderRadius: RADIUS.xl + 4,
    borderWidth: 1.5,
    padding: SPACING.xl,
    alignItems: 'center',
    gap: SPACING.sm + 2,
  },
  username: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 25,
    fontWeight: '900',
    marginTop: 4,
  },
  heroBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  equippedTitlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 5,
  },
  equippedTitleText: {
    fontSize: 13,
    fontWeight: '800',
  },
  heroStatsStrip: {
    flexDirection: 'row',
    width: '100%',
    marginTop: SPACING.sm,
    backgroundColor: 'rgba(12, 9, 8, 0.52)',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: SPACING.md,
    alignItems: 'center',
  },
  heroStatItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  heroStatDivider: {
    width: 1,
    height: 30,
    backgroundColor: COLORS.border,
  },
  heroStatVal: {
    fontFamily: FONTS.display,
    fontSize: 18,
    fontWeight: '900',
  },
  heroStatLabel: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  vitrinaHeader: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: SPACING.xs + 2,
    width: '100%',
  },
  vitrinaTopActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  vitrinaTitleBlock: {
    width: '100%',
    gap: 2,
  },
  vitrinaTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 16.5,
    fontWeight: '900',
  },
  vitrinaSub: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    lineHeight: 16,
    flexShrink: 1,
  },
  vitrinaLinkBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  vitrinaLink: {
    fontSize: 12,
    fontWeight: '800',
  },
  vitrinaRow: {
    flexDirection: 'row',
    gap: SPACING.sm + 2,
  },
  vitrinaSlot: {
    flex: 1,
    minHeight: 132,
    borderRadius: RADIUS.lg + 2,
    borderWidth: 1.25,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
  },
  vitrinaSlotGrad: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingTop: 7,
    paddingBottom: 8,
    gap: 4,
  },
  vitrinaSlotTopBar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  vitrinaLightBar: {
    flex: 1,
    height: 2,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 215, 130, 0.55)',
  },
  vitrinaLvBadge: {
    backgroundColor: 'rgba(12, 9, 8, 0.85)',
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  vitrinaLvText: {
    fontSize: 9,
    fontWeight: '900',
  },
  vitrinaPlaque: {
    width: '100%',
    backgroundColor: 'rgba(18, 13, 9, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255, 208, 102, 0.25)',
    borderRadius: 6,
    paddingHorizontal: 4,
    paddingVertical: 3,
    gap: 1,
  },
  vitrinaSlotName: {
    color: COLORS.text,
    fontSize: 10,
    fontWeight: '800',
    textAlign: 'center',
  },
  vitrinaSlotPower: {
    fontSize: 9,
    fontWeight: '800',
    textAlign: 'center',
  },
  treasuryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
    borderWidth: 1,
    borderRadius: RADIUS.xl,
    padding: SPACING.md,
  },
  treasuryBannerTitle: {
    fontFamily: FONTS.display,
    fontSize: 14,
    fontWeight: '900',
  },
  treasuryBannerSub: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
  },
  relicMiniMeta: {
    fontSize: 10.5,
    fontWeight: '800',
    textAlign: 'center',
  },
  vitrinaEmptyInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  vitrinaEmptyText: {
    color: COLORS.textMuted,
    fontSize: 10.5,
    fontWeight: '700',
  },
  infoCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.md,
  },
  infoLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  infoVal: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.border,
  },
  securityCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  securityToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  securityLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  securityTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 15.5,
    fontWeight: '800',
  },
  pwForm: {
    gap: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.md,
  },
  input: {
    backgroundColor: 'rgba(12, 9, 8, 0.72)',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    color: COLORS.text,
    fontSize: 14,
  },
  primaryBtn: {
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    color: COLORS.bg,
    fontSize: 14,
    fontWeight: '900',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    borderRadius: RADIUS.lg,
    paddingVertical: 14,
  },
  logoutText: {
    color: '#FFB4B0',
    fontSize: 15,
    fontWeight: '800',
  },
  dangerZone: {
    alignItems: 'center',
    paddingTop: SPACING.xs,
    gap: 4,
  },
  dangerLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  deleteAccountBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  deleteAccountText: {
    color: COLORS.danger,
    fontSize: 13,
    fontWeight: '700',
  },
  gridList: {
    gap: SPACING.sm + 2,
  },
  titleCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  titleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    flex: 1,
  },
  titleName: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '800',
  },
  unlockHint: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    marginTop: 2,
  },
  lockedCard: {
    borderColor: COLORS.lockedBorder,
    opacity: 0.78,
  },
  lockedText: {
    color: COLORS.lockedText,
  },
  equippedPill: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  equipPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  equippedTag: {
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  lockedTag: {
    color: COLORS.lockedText,
    fontSize: 10,
    fontWeight: '800',
  },
  equipActionTag: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  iconsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  iconSlot: {
    width: '48.5%',
    marginBottom: SPACING.md,
  },
  iconCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.md + 2,
    alignItems: 'center',
    gap: 10,
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    height: 88,
  },
  cardPreviewBox: {
    width: 72,
    height: 92,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  colorCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  padlockBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: COLORS.elevated,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconName: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 13.5,
    fontWeight: '800',
    textAlign: 'center',
    minHeight: 35,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 6, 4, 0.86)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
    ...WEB_GLASS,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl + 2,
    borderWidth: 1.5,
    borderColor: COLORS.dangerBorder,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  modalTitle: {
    color: '#FFB4B0',
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: '900',
  },
  modalBody: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  modalActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  cancelBtnText: {
    color: COLORS.textSecondary,
    fontWeight: '700',
    fontSize: 14,
  },
  confirmDeleteBtn: {
    flex: 1,
    backgroundColor: COLORS.danger,
    borderRadius: RADIUS.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  confirmDeleteText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 14,
  },
  relicPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
    backgroundColor: 'rgba(12, 9, 8, 0.5)',
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.sm + 2,
  },
  relicPickName: {
    color: COLORS.text,
    fontSize: 13.5,
    fontWeight: '800',
  },
  relicPickDesc: {
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  slotsChoiceRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    width: '100%',
  },
  slotChoiceBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.sm + 2,
    alignItems: 'center',
    gap: 4,
  },
  slotChoiceTitle: {
    fontFamily: FONTS.display,
    fontSize: 13.5,
    fontWeight: '900',
  },
  slotChoiceSub: {
    color: COLORS.textSecondary,
    fontSize: 10.5,
    textAlign: 'center',
  },
  statsSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statsSectionTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '900',
    flex: 1,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiBox: {
    flex: 1,
    backgroundColor: 'rgba(12, 9, 8, 0.55)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 2,
  },
  kpiVal: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '900',
  },
  kpiLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
  },
  favGrid: {
    gap: 6,
    backgroundColor: 'rgba(12, 9, 8, 0.45)',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
  },
  favRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  favLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  favValue: {
    color: COLORS.text,
    fontSize: 12.5,
    fontWeight: '800',
    flexShrink: 1,
    textAlign: 'right',
  },
  formatBarsWrap: {
    gap: 7,
  },
  formatBarItem: {
    gap: 3,
  },
  formatBarHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  formatBarName: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  formatBarCount: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    fontWeight: '700',
  },
  formatBarTrack: {
    height: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(12, 9, 8, 0.7)',
    overflow: 'hidden',
  },
  formatBarFill: {
    height: '100%',
    borderRadius: RADIUS.pill,
  },
  monthlyWrap: {
    gap: 6,
    marginTop: 2,
  },
  monthlyTitle: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  monthlyBarsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 76,
    backgroundColor: 'rgba(12, 9, 8, 0.45)',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  monthlyCol: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  monthlyCount: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '700',
  },
  monthlyBarBg: {
    height: 44,
    justifyContent: 'flex-end',
  },
  monthlyBarFill: {
    width: 16,
    borderRadius: 4,
  },
  monthlyLabel: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '700',
  },
  inviteCodeBadge: {
    color: COLORS.amberBright,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 1,
    textAlign: 'center',
  },
  inviteBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  inviteActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  inviteActionText: {
    fontSize: 13,
    fontWeight: '800',
  },
  inviteSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  inviteSecondaryText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  pushStatusBadge: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pushStatusText: {
    fontSize: 10,
    fontWeight: '900',
  },
  pushHint: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  pushActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  emailValWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
    justifyContent: 'flex-end',
  },
  emailBadge: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  emailBadgeText: {
    fontSize: 10,
    fontWeight: '900',
  },
  verifyRightWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  verifySubText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  verifyHintText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  verifyCodeInput: {
    textAlign: 'center',
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 8,
  },
  verifyAuxRow: {
    flexDirection: 'row',
    gap: 8,
  },
  verifyAuxBtn: {
    flex: 1,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingVertical: 9,
    alignItems: 'center',
  },
  verifyAuxText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '700',
  },
});
