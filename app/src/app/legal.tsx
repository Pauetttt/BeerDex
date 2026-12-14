import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FALLBACK_LEGAL_POLICIES } from '../constants/legalPolicies';
import { useAppTheme } from '../context/ThemeContext';
import { legalApi } from '../services/api';
import { COLORS, FONTS, GRADIENTS, RADIUS, SHADOWS, SPACING } from '../theme/tokens';
import { LegalPoliciesResponse, LegalPolicyId } from '../types/api';

export default function LegalPoliciesScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const theme = useAppTheme();

  const initialTab: LegalPolicyId =
    params.tab === 'terms' || params.tab === 'security' ? params.tab : 'privacy';

  const [activeTab, setActiveTab] = useState<LegalPolicyId>(initialTab);
  const [data, setData] = useState<LegalPoliciesResponse>(FALLBACK_LEGAL_POLICIES);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (params.tab === 'privacy' || params.tab === 'terms' || params.tab === 'security') {
      setActiveTab(params.tab);
    }
  }, [params.tab]);

  useEffect(() => {
    let mounted = true;
    void legalApi
      .getPolicies()
      .then((res) => {
        if (mounted && res?.policies?.length) {
          setData(res);
        }
      })
      .catch(() => {
        // Mantiene el fallback local si no hay conexión
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const currentDoc = useMemo(
    () => data.policies.find((p) => p.id === activeTab) ?? data.policies[0],
    [data.policies, activeTab]
  );

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/auth/login');
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable onPress={handleBack} style={styles.backBtn} hitSlop={8}>
          <Ionicons name="arrow-back" size={20} color={COLORS.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Políticas y Legal</Text>
          <Text style={styles.headerSub}>
            Versión {data.version} · Actualizado {data.lastUpdated}
          </Text>
        </View>
        {loading ? <ActivityIndicator size="small" color={theme.bright} /> : null}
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

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {currentDoc ? (
          <LinearGradient colors={GRADIENTS.card} style={[styles.docCard, SHADOWS.card]}>
            <View style={styles.docHeader}>
              <Ionicons
                name={
                  currentDoc.id === 'privacy'
                    ? 'shield-checkmark-outline'
                    : currentDoc.id === 'terms'
                      ? 'document-text-outline'
                      : 'lock-closed-outline'
                }
                size={22}
                color={theme.bright}
              />
              <Text style={styles.docTitle}>{currentDoc.title}</Text>
            </View>
            <Text style={styles.docSummary}>{currentDoc.summary}</Text>

            <View style={styles.sectionsWrap}>
              {currentDoc.sections.map((sec) => (
                <View key={sec.heading} style={styles.sectionBlock}>
                  <Text style={[styles.sectionHeading, { color: theme.bright }]}>
                    {sec.heading}
                  </Text>
                  <Text style={styles.sectionBody}>{sec.body}</Text>
                </View>
              ))}
            </View>
          </LinearGradient>
        ) : null}

        <View style={styles.metaCard}>
          <Text style={styles.metaTitle}>Responsable y contacto</Text>
          <Text style={styles.metaText}>
            Titular: {data.owner} · Contacto: {data.contactEmail}
          </Text>
          <Text style={styles.metaText}>Marco jurídico: {data.jurisdiction}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.screenBg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: '800',
  },
  headerSub: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 1,
  },
  tabsRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  tabText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  scrollContent: {
    padding: SPACING.lg,
    gap: SPACING.md,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: SPACING.xxl,
  },
  docCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  docHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  docTitle: {
    flex: 1,
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 18,
    fontWeight: '800',
  },
  docSummary: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    lineHeight: 20,
  },
  sectionsWrap: {
    gap: SPACING.md,
    marginTop: SPACING.xs,
  },
  sectionBlock: {
    gap: 5,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: '800',
  },
  sectionBody: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    lineHeight: 20.5,
  },
  metaCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    gap: 4,
  },
  metaTitle: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '800',
  },
  metaText: {
    color: COLORS.textMuted,
    fontSize: 12,
    lineHeight: 18,
  },
});
