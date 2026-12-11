import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProfileIcon } from '../../../components/ProfileIcon';
import { useAppAlert } from '../../../context/AlertContext';
import { useAuth } from '../../../context/AuthContext';
import { useAppTheme } from '../../../context/ThemeContext';
import { useAchievementToast } from '../../../context/ToastContext';
import { socialApi } from '../../../services/api';
import { COLORS, FONTS, GRADIENTS, RADIUS, SHADOWS, SPACING } from '../../../theme/tokens';
import { FriendUserSummary } from '../../../types/api';

interface FriendInvitePreview {
  user: FriendUserSummary;
  relationshipStatus: 'self' | 'none' | 'pending' | 'accepted';
}

export default function FriendInviteAcceptScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { code } = useLocalSearchParams<{ code: string }>();
  const inviteCode = String(code || '').trim();
  const { user, loading: authLoading, refreshMe } = useAuth();
  const theme = useAppTheme();
  const { showAlert } = useAppAlert();
  const { showAchievements } = useAchievementToast();

  const [preview, setPreview] = useState<FriendInvitePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    if (authLoading || !user || !inviteCode) return;
    setLoading(true);
    socialApi
      .getFriendInvite(inviteCode)
      .then((res) => {
        setPreview(res);
        setErrorMsg(null);
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Invitación no válida.');
      })
      .finally(() => setLoading(false));
  }, [authLoading, inviteCode, user]);

  if (!authLoading && !user) {
    return <Redirect href="/auth/login" />;
  }

  const handleAccept = async () => {
    if (!inviteCode || accepting) return;
    setAccepting(true);
    try {
      const res = await socialApi.acceptFriendInvite(inviteCode);
      if (res.newlyUnlocked?.length) {
        showAchievements(res.newlyUnlocked);
      }
      await refreshMe({ force: true });
      showAlert('¡Nuevo amigo!', 'La conexión de amistad se ha añadido correctamente.');
      router.replace('/(tabs)/friends');
    } catch (err) {
      showAlert('Aviso', err instanceof Error ? err.message : 'No se pudo aceptar la invitación.');
    } finally {
      setAccepting(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, 16) + 12 }]}>
      <Pressable onPress={() => router.replace('/menu')} style={styles.backBtn}>
        <Ionicons name="arrow-back" size={19} color={theme.bright} />
        <Text style={[styles.backText, { color: theme.bright }]}>Inicio</Text>
      </Pressable>

      <View style={styles.center}>
        {loading ? (
          <ActivityIndicator size="large" color={theme.primary} />
        ) : errorMsg || !preview ? (
          <LinearGradient colors={GRADIENTS.card} style={[styles.card, SHADOWS.card]}>
            <Ionicons name="alert-circle" size={44} color={COLORS.danger} />
            <Text style={styles.title}>Invitación no disponible</Text>
            <Text style={styles.subtitle}>{errorMsg || 'Este código ya no es válido.'}</Text>
            <Pressable onPress={() => router.replace('/(tabs)/friends')} style={styles.secondaryBtn}>
              <Text style={styles.secondaryText}>Ir a Amigos</Text>
            </Pressable>
          </LinearGradient>
        ) : (
          <LinearGradient
            colors={GRADIENTS.hero}
            style={[styles.card, { borderColor: theme.border }, SHADOWS.card]}
          >
            <ProfileIcon
              imageUrl={preview.user.equippedIcon.imageUrl}
              size={84}
              highlight
              frameCode={preview.user.equippedFrame?.code}
              frameMetadata={preview.user.equippedFrame?.metadata}
            />
            <Text style={styles.title}>{preview.user.username}</Text>
            <Text style={[styles.badgeText, { color: theme.bright }]}>
              {preview.user.equippedTitle.name}
            </Text>
            <Text style={styles.subtitle}>
              {preview.user.beersCount}/{preview.user.beersTotal ?? 675} cervezas en su BeerDex
            </Text>

            {preview.relationshipStatus === 'self' ? (
              <Text style={styles.statusNotice}>Este es tu propio enlace de amistad.</Text>
            ) : preview.relationshipStatus === 'accepted' ? (
              <Pressable onPress={() => router.replace('/(tabs)/friends')} style={{ width: '100%' }}>
                <LinearGradient colors={theme.gradientBtn} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>Ya sois amigos · Ver lista</Text>
                </LinearGradient>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => void handleAccept()}
                disabled={accepting}
                style={{ width: '100%' }}
              >
                <LinearGradient colors={theme.gradientBtn} style={styles.primaryBtn}>
                  {accepting ? (
                    <ActivityIndicator size="small" color={COLORS.bg} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Aceptar invitación de amistad</Text>
                  )}
                </LinearGradient>
              </Pressable>
            )}
          </LinearGradient>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.screenBg,
    paddingHorizontal: SPACING.lg,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  backText: {
    fontSize: 14,
    fontWeight: '800',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: RADIUS.xl + 2,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    padding: SPACING.xl,
    alignItems: 'center',
    gap: SPACING.md,
  },
  title: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 22,
    fontWeight: '900',
    textAlign: 'center',
  },
  badgeText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
  statusNotice: {
    color: COLORS.amberBright,
    fontSize: 13.5,
    fontWeight: '700',
  },
  primaryBtn: {
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: COLORS.bg,
    fontSize: 15,
    fontWeight: '900',
  },
  secondaryBtn: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    paddingHorizontal: 20,
  },
  secondaryText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
});
