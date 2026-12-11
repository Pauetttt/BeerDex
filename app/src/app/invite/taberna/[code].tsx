import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppAlert } from '../../../context/AlertContext';
import { useAuth } from '../../../context/AuthContext';
import { useAppTheme } from '../../../context/ThemeContext';
import { useAchievementToast } from '../../../context/ToastContext';
import { socialApi } from '../../../services/api';
import { COLORS, FONTS, GRADIENTS, RADIUS, SHADOWS, SPACING } from '../../../theme/tokens';
import { TabernaSummary } from '../../../types/api';

interface TabernaInvitePreview {
  taberna: TabernaSummary;
}

export default function TabernaInviteJoinScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { code } = useLocalSearchParams<{ code: string }>();
  const inviteCode = String(code || '').trim();
  const { user, loading: authLoading, refreshMe } = useAuth();
  const theme = useAppTheme();
  const { showAlert } = useAppAlert();
  const { showAchievements } = useAchievementToast();

  const [preview, setPreview] = useState<TabernaInvitePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (authLoading || !user || !inviteCode) return;
    setLoading(true);
    socialApi
      .getTabernaInvite(inviteCode)
      .then((res) => {
        setPreview(res);
        setErrorMsg(null);
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Enlace de Taberna no válido.');
      })
      .finally(() => setLoading(false));
  }, [authLoading, inviteCode, user]);

  if (!authLoading && !user) {
    return <Redirect href="/auth/login" />;
  }

  const handleJoin = async () => {
    if (!inviteCode || joining) return;
    setJoining(true);
    try {
      const res = await socialApi.joinTabernaInvite(inviteCode);
      if (res.newlyUnlocked?.length) {
        showAchievements(res.newlyUnlocked);
      }
      await refreshMe({ force: true });
      router.replace(`/tabernas/${res.tabernaId}`);
    } catch (err) {
      showAlert('No se pudo entrar', err instanceof Error ? err.message : 'Error al unirse.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, 16) + 12 }]}>
      <Pressable onPress={() => router.replace('/tabernas')} style={styles.backBtn}>
        <Ionicons name="arrow-back" size={19} color={theme.bright} />
        <Text style={[styles.backText, { color: theme.bright }]}>Tabernas</Text>
      </Pressable>

      <View style={styles.center}>
        {loading ? (
          <ActivityIndicator size="large" color={theme.primary} />
        ) : errorMsg || !preview ? (
          <LinearGradient colors={GRADIENTS.card} style={[styles.card, SHADOWS.card]}>
            <Ionicons name="alert-circle" size={44} color={COLORS.danger} />
            <Text style={styles.title}>Invitación no válida</Text>
            <Text style={styles.subtitle}>{errorMsg || 'Este código de Taberna ha caducado.'}</Text>
            <Pressable onPress={() => router.replace('/tabernas')} style={styles.secondaryBtn}>
              <Text style={styles.secondaryText}>Explorar Tabernas</Text>
            </Pressable>
          </LinearGradient>
        ) : (
          <LinearGradient
            colors={GRADIENTS.hero}
            style={[styles.card, { borderColor: theme.border }, SHADOWS.card]}
          >
            <View
              style={[
                styles.levelBadge,
                { borderColor: theme.border, backgroundColor: theme.tintBg },
              ]}
            >
              <Text style={[styles.levelText, { color: theme.bright }]}>
                NIVEL {preview.taberna.level}
              </Text>
            </View>
            <Text style={styles.title}>{preview.taberna.name}</Text>
            <Text style={styles.subtitle}>
              {preview.taberna.description || 'Taberna de coleccionistas en BeerDex.'}
            </Text>

            <View style={styles.metaRow}>
              <View style={styles.metaPill}>
                <Text style={styles.metaText}>
                  {preview.taberna.memberCount}/{preview.taberna.maxMembers} miembros
                </Text>
              </View>
              <View style={styles.metaPill}>
                <Text style={styles.metaText}>
                  {preview.taberna.visibility === 'private' ? 'Privada (acceso por QR)' : 'Pública'}
                </Text>
              </View>
              {preview.taberna.minBeers > 0 ? (
                <View style={styles.metaPill}>
                  <Text style={styles.metaText}>Mín. {preview.taberna.minBeers} cervezas</Text>
                </View>
              ) : null}
            </View>

            {preview.taberna.myRole ? (
              <Pressable
                onPress={() => router.replace(`/tabernas/${preview.taberna.id}`)}
                style={{ width: '100%' }}
              >
                <LinearGradient colors={theme.gradientBtn} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>Ya eres miembro · Entrar</Text>
                </LinearGradient>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => void handleJoin()}
                disabled={joining}
                style={{ width: '100%' }}
              >
                <LinearGradient colors={theme.gradientBtn} style={styles.primaryBtn}>
                  {joining ? (
                    <ActivityIndicator size="small" color={COLORS.bg} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Unirme a esta Taberna</Text>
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
    maxWidth: 440,
    borderRadius: RADIUS.xl + 2,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    padding: SPACING.xl,
    alignItems: 'center',
    gap: SPACING.md,
  },
  levelBadge: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  levelText: {
    fontSize: 11.5,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  title: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 22,
    fontWeight: '900',
    textAlign: 'center',
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  metaPill: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  metaText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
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
