import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FALLBACK_LEGAL_POLICIES } from '../constants/legalPolicies';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';
import { legalApi } from '../services/api';
import { COLORS, FONTS, GRADIENTS, RADIUS, SHADOWS, SPACING, WEB_GLASS } from '../theme/tokens';
import { LegalPoliciesResponse, LegalPolicyId } from '../types/api';

export function LegalAcceptanceGate() {
  const { user, acceptLegal, logout, confirmAge } = useAuth();
  const theme = useAppTheme();

  const mustAccept = Boolean(user && user.legalAcceptanceRequired);

  const [data, setData] = useState<LegalPoliciesResponse>(FALLBACK_LEGAL_POLICIES);
  const [activeTab, setActiveTab] = useState<LegalPolicyId>('privacy');
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!mustAccept) return;
    let mounted = true;
    setChecked(false);
    setErrorMsg(null);
    void legalApi
      .getPolicies()
      .then((res) => {
        if (mounted && res?.policies?.length) {
          setData(res);
        }
      })
      .catch(() => {
        // Usa fallback local
      });
    return () => {
      mounted = false;
    };
  }, [mustAccept]);

  const currentDoc = useMemo(
    () => data.policies.find((p) => p.id === activeTab) ?? data.policies[0],
    [data.policies, activeTab]
  );

  if (!mustAccept) {
    return null;
  }

  const targetVersion = user?.requiredLegalVersion || data.version;

  const handleAccept = async () => {
    setErrorMsg(null);
    if (!checked) {
      setErrorMsg('Marca la casilla para confirmar que eres +18 y aceptas las políticas.');
      return;
    }
    setSubmitting(true);
    try {
      await acceptLegal(targetVersion);
      await confirmAge();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo registrar tu aceptación. Comprueba tu conexión.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={mustAccept} transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.backdrop}>
        <LinearGradient colors={GRADIENTS.hero} style={[styles.card, SHADOWS.card]}>
          <View style={styles.topHeader}>
            <View style={[styles.iconBadge, { borderColor: theme.border, backgroundColor: theme.tintBg }]}>
              <Ionicons name="shield-checkmark" size={22} color={theme.bright} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Políticas de BeerDex</Text>
              <Text style={styles.subtitle}>
                Para continuar usando la app debes revisar y aceptar nuestras políticas vigentes ({targetVersion}).
              </Text>
            </View>
          </View>

          <View style={styles.tabsRow}>
            {data.policies.map((doc) => {
              const selected = doc.id === activeTab;
              return (
                <Pressable
                  key={doc.id}
                  onPress={() => setActiveTab(doc.id)}
                  style={[
                    styles.tabBtn,
                    selected && {
                      backgroundColor: theme.tintBg,
                      borderColor: theme.bright,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.tabText,
                      selected && { color: theme.bright, fontWeight: '800' },
                    ]}
                    numberOfLines={1}
                  >
                    {doc.shortTitle}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <ScrollView style={styles.docScroll} contentContainerStyle={styles.docScrollInner}>
            {currentDoc ? (
              <>
                <Text style={styles.docTitle}>{currentDoc.title}</Text>
                {currentDoc.sections.map((sec) => (
                  <View key={sec.heading} style={styles.secBlock}>
                    <Text style={[styles.secHeading, { color: theme.bright }]}>{sec.heading}</Text>
                    <Text style={styles.secBody}>{sec.body}</Text>
                  </View>
                ))}
              </>
            ) : null}
          </ScrollView>

          {errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          <Pressable
            onPress={() => {
              setChecked((prev) => !prev);
              setErrorMsg(null);
            }}
            style={styles.checkRow}
          >
            <View
              style={[
                styles.checkbox,
                checked && { backgroundColor: theme.primary, borderColor: theme.bright },
              ]}
            >
              {checked ? <Ionicons name="checkmark" size={16} color={COLORS.bg} /> : null}
            </View>
            <Text style={styles.checkLabel}>
              Confirmo que tengo <Text style={styles.boldText}>+18 años</Text> y acepto la Política de Privacidad, los Términos de Uso y la Política de Seguridad.
            </Text>
          </Pressable>

          <View style={styles.actions}>
            <Pressable
              onPress={() => void logout()}
              disabled={submitting}
              style={styles.logoutBtn}
            >
              <Text style={styles.logoutText}>Cerrar sesión</Text>
            </Pressable>
            <Pressable
              onPress={() => void handleAccept()}
              disabled={submitting || !checked}
              style={[styles.acceptWrap, (!checked || submitting) && styles.disabled]}
            >
              <LinearGradient
                colors={theme.gradientBtn}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.acceptBtn}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={COLORS.bg} />
                ) : (
                  <Text style={styles.acceptText}>Aceptar y continuar</Text>
                )}
              </LinearGradient>
            </Pressable>
          </View>
        </LinearGradient>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 4, 3, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.md,
    ...WEB_GLASS,
  },
  card: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '90%',
    borderRadius: RADIUS.xl + 4,
    borderWidth: 1.5,
    borderColor: COLORS.borderGold,
    padding: SPACING.lg,
    gap: SPACING.sm + 2,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: '800',
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 17,
    marginTop: 2,
  },
  tabsRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(12, 9, 8, 0.72)',
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  tabText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  docScroll: {
    maxHeight: 260,
    backgroundColor: 'rgba(10, 8, 7, 0.75)',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  docScrollInner: {
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  docTitle: {
    color: COLORS.text,
    fontSize: 14.5,
    fontWeight: '800',
  },
  secBlock: {
    gap: 3,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  secHeading: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  secBody: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 17.5,
  },
  errorBox: {
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    borderRadius: RADIUS.md,
    padding: SPACING.sm,
  },
  errorText: {
    color: '#FFB4B0',
    fontSize: 12.5,
    fontWeight: '600',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    paddingVertical: 4,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    backgroundColor: 'rgba(12, 9, 8, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkLabel: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  boldText: {
    color: COLORS.text,
    fontWeight: '800',
  },
  actions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: 4,
  },
  logoutBtn: {
    flex: 0.9,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutText: {
    color: COLORS.textSecondary,
    fontWeight: '700',
    fontSize: 13,
  },
  acceptWrap: {
    flex: 1.4,
  },
  acceptBtn: {
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptText: {
    color: COLORS.bg,
    fontFamily: FONTS.display,
    fontSize: 14.5,
    fontWeight: '900',
  },
  disabled: {
    opacity: 0.55,
  },
});
