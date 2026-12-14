import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../context/ThemeContext';
import {
  COLORS,
  FONTS,
  FORMAT_LABELS,
  GRADIENTS,
  RADIUS,
  SHADOWS,
  SPACING,
} from '../theme/tokens';
import { BeerFormat, CollectorStatsResponse } from '../types/api';

interface CollectorStatsSectionProps {
  stats: CollectorStatsResponse;
  title?: string;
}

export function CollectorStatsSection({
  stats,
  title = 'Resumen del Coleccionista',
}: CollectorStatsSectionProps) {
  const theme = useAppTheme();

  return (
    <LinearGradient colors={GRADIENTS.card} style={[styles.infoCard, SHADOWS.card]}>
      <View style={styles.statsSectionHeader}>
        <Ionicons name="analytics-outline" size={18} color={theme.bright} />
        <Text style={styles.statsSectionTitle}>{title}</Text>
      </View>

      <View style={styles.kpiRow}>
        <View style={styles.kpiBox}>
          <Text style={[styles.kpiVal, { color: theme.bright }]}>
            {stats.averageRating !== null ? `${stats.averageRating.toFixed(1)}★` : '—'}
          </Text>
          <Text style={styles.kpiLabel}>Nota media</Text>
        </View>
        <View style={styles.kpiBox}>
          <Text style={[styles.kpiVal, { color: theme.bright }]}>
            {stats.averageAbv !== null ? `${stats.averageAbv.toFixed(1)}%` : '—'}
          </Text>
          <Text style={styles.kpiLabel}>ABV medio</Text>
        </View>
        <View style={styles.kpiBox}>
          <Text style={[styles.kpiVal, { color: theme.bright }]}>
            {stats.currentStreakDays}d / {stats.maxStreakDays}d
          </Text>
          <Text style={styles.kpiLabel}>Racha actual/máx</Text>
        </View>
      </View>

      <View style={styles.favGrid}>
        <View style={styles.favRow}>
          <Text style={styles.favLabel}>Estilo favorito</Text>
          <Text style={styles.favValue} numberOfLines={1}>
            {stats.favoriteStyle
              ? `${stats.favoriteStyle.name} (${stats.favoriteStyle.count})`
              : 'Sin registros'}
          </Text>
        </View>
        <View style={styles.favRow}>
          <Text style={styles.favLabel}>País favorito</Text>
          <Text style={styles.favValue} numberOfLines={1}>
            {stats.favoriteCountry
              ? `${stats.favoriteCountry.name} (${stats.favoriteCountry.count})`
              : 'Sin registros'}
          </Text>
        </View>
        <View style={styles.favRow}>
          <Text style={styles.favLabel}>Casa predilecta</Text>
          <Text style={styles.favValue} numberOfLines={1}>
            {stats.favoriteBrand
              ? `${stats.favoriteBrand.name} (${stats.favoriteBrand.count}/${stats.favoriteBrand.total})`
              : 'Sin registros'}
          </Text>
        </View>
        <View style={styles.favRow}>
          <Text style={styles.favLabel}>Formato dominante</Text>
          <Text style={styles.favValue}>
            {stats.dominantFormat
              ? `${FORMAT_LABELS[stats.dominantFormat.format]} (${stats.dominantFormat.count})`
              : 'Sin registros'}
          </Text>
        </View>
      </View>

      <View style={styles.formatBarsWrap}>
        {stats.formatBreakdown.map((fmt) => {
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

      {stats.monthlyActivity.length > 0 ? (
        <View style={styles.monthlyWrap}>
          <Text style={styles.monthlyTitle}>Actividad últimos 6 meses</Text>
          <View style={styles.monthlyBarsRow}>
            {(() => {
              const maxVal = Math.max(1, ...stats.monthlyActivity.map((m) => m.count));
              return stats.monthlyActivity.map((m) => {
                const h =
                  m.count > 0 ? Math.max(8, Math.round((m.count / maxVal) * 44)) : 4;
                return (
                  <View key={m.month} style={styles.monthlyCol}>
                    <Text style={styles.monthlyCount}>{m.count}</Text>
                    <View style={styles.monthlyBarBg}>
                      <View
                        style={[
                          styles.monthlyBarFill,
                          {
                            height: h,
                            backgroundColor: m.count > 0 ? theme.primary : COLORS.border,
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
  );
}

const styles = StyleSheet.create({
  infoCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
    gap: SPACING.md,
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
});
