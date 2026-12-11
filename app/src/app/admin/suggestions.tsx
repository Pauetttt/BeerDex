import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppAlert } from '../../context/AlertContext';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { adminApi, beerdexApi } from '../../services/api';
import {
  COLORS,
  FONTS,
  FORMAT_LABELS,
  GRADIENTS,
  RADIUS,
  SHADOWS,
  SPACING,
  WEB_GLASS,
} from '../../theme/tokens';
import { AdminSuggestionItem, BeerFormat, BrandDexItem } from '../../types/api';

type StatusFilter = 'pending' | 'approved' | 'rejected';
type ApproveMode = 'attach_to_beer' | 'create_beer';

export default function AdminSuggestionsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, meProfile, loading: authLoading } = useAuth();
  const theme = useAppTheme();
  const { showAlert } = useAppAlert();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending');
  const [suggestions, setSuggestions] = useState<AdminSuggestionItem[]>([]);
  const [catalogBrands, setCatalogBrands] = useState<BrandDexItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Estado del panel de revisión activo
  const [activeId, setActiveId] = useState<string | null>(null);
  const [approveMode, setApproveMode] = useState<ApproveMode>('attach_to_beer');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [targetBeerId, setTargetBeerId] = useState<number | null>(null);
  const [isPack, setIsPack] = useState(false);

  const [newBrandId, setNewBrandId] = useState<number | null>(null);
  const [newBrandName, setNewBrandName] = useState('');
  const [newBeerName, setNewBeerName] = useState('');
  const [newFormat, setNewFormat] = useState<BeerFormat>('botellin');
  const [newStyle, setNewStyle] = useState('Lager');
  const [newAbv, setNewAbv] = useState('5.0');
  const [newCountry, setNewCountry] = useState('España');
  const [newHistory, setNewHistory] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const loadSuggestions = useCallback(
    async (status: StatusFilter, isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        const res = await adminApi.getSuggestions(status);
        setSuggestions(res.suggestions || []);
      } catch (err) {
        showAlert(
          'Error',
          err instanceof Error ? err.message : 'No se pudieron cargar las sugerencias.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [showAlert]
  );

  useFocusEffect(
    useCallback(() => {
      if (!user || !meProfile?.user.isAdmin) {
        setLoading(false);
        return;
      }
      void loadSuggestions(statusFilter);
      if (catalogBrands.length === 0) {
        beerdexApi
          .getDex()
          .then((dex) => setCatalogBrands(dex.brands || []))
          .catch(() => {});
      }
    }, [catalogBrands.length, loadSuggestions, meProfile?.user.isAdmin, statusFilter, user])
  );

  const flattenedBeers = useMemo(() => {
    const out: Array<{ id: number; name: string; brandName: string; format: BeerFormat }> = [];
    for (const b of catalogBrands) {
      for (const beer of b.beers) {
        out.push({
          id: beer.id,
          name: beer.name,
          brandName: b.name,
          format: beer.format,
        });
      }
    }
    return out;
  }, [catalogBrands]);

  const filteredCatalogBeers = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return flattenedBeers.slice(0, 12);
    return flattenedBeers
      .filter(
        (b) =>
          b.name.toLowerCase().includes(q) || b.brandName.toLowerCase().includes(q)
      )
      .slice(0, 18);
  }, [catalogSearch, flattenedBeers]);

  if (!authLoading && !user) {
    return <Redirect href="/auth/login" />;
  }

  if (meProfile && !meProfile.user.isAdmin) {
    return (
      <View style={[styles.root, styles.center]}>
        <Ionicons name="lock-closed" size={46} color={COLORS.danger} />
        <Text style={styles.deniedTitle}>Acceso restringido</Text>
        <Text style={styles.deniedSub}>
          Solo los administradores pueden acceder al panel de moderación del catálogo.
        </Text>
        <Pressable onPress={() => router.replace('/menu')} style={styles.secondaryBtn}>
          <Text style={styles.secondaryBtnText}>Volver al menú</Text>
        </Pressable>
      </View>
    );
  }

  const openReviewer = (item: AdminSuggestionItem) => {
    if (activeId === item.id) {
      setActiveId(null);
      return;
    }
    setActiveId(item.id);
    setApproveMode('attach_to_beer');
    setCatalogSearch(item.brandName);
    setTargetBeerId(null);
    setIsPack(false);
    setNewBrandId(null);
    setNewBrandName(item.brandName);
    setNewBeerName(item.beerName);
    setNewFormat(item.format);
    setNewStyle('Lager');
    setNewAbv('5.0');
    setNewCountry('España');
    setNewHistory(
      `${item.brandName} ${item.beerName} destaca por su perfil equilibrado, carácter cervecero tradicional y cuidada elaboración en formato ${FORMAT_LABELS[item.format].toLowerCase()}.`.slice(
        0,
        145
      )
    );
    setAdminNotes('');
  };

  const handleApprove = async (item: AdminSuggestionItem) => {
    if (actionBusy) return;
    if (approveMode === 'attach_to_beer' && !targetBeerId) {
      showAlert('Falta cerveza', 'Selecciona una cerveza existente del catálogo.');
      return;
    }
    if (approveMode === 'create_beer') {
      const len = newHistory.trim().length;
      if (len < 120 || len > 150) {
        showAlert(
          'Crónica inválida',
          `La crónica corta debe tener entre 120 y 150 caracteres (ahora mismo tiene ${len}).`
        );
        return;
      }
    }

    setActionBusy(true);
    try {
      const payload =
        approveMode === 'attach_to_beer'
          ? {
              mode: 'attach_to_beer' as const,
              targetBeerId: targetBeerId!,
              isPack,
              adminNotes: adminNotes.trim() || undefined,
            }
          : {
              mode: 'create_beer' as const,
              ...(newBrandId ? { brandId: newBrandId } : { brandName: newBrandName.trim() }),
              beerName: newBeerName.trim(),
              format: newFormat,
              style: newStyle.trim(),
              abv: Number(newAbv.replace(',', '.')) || 5.0,
              country: newCountry.trim(),
              shortHistory: newHistory.trim(),
              adminNotes: adminNotes.trim() || undefined,
            };

      await adminApi.approveSuggestion(item.id, payload);
      setActiveId(null);
      showAlert(
        '¡Sugerencia aprobada!',
        `Código ${item.barcode} activado en el catálogo y +50 Chapas enviadas a ${item.username}.`
      );
      await loadSuggestions(statusFilter);
    } catch (err) {
      showAlert('Error al aprobar', err instanceof Error ? err.message : 'Fallo al aprobar.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (item: AdminSuggestionItem) => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await adminApi.rejectSuggestion(item.id, adminNotes.trim() || undefined);
      setActiveId(null);
      showAlert('Sugerencia rechazada', `Se ha marcado como rechazada (${item.barcode}).`);
      await loadSuggestions(statusFilter);
    } catch (err) {
      showAlert('Error al rechazar', err instanceof Error ? err.message : 'Fallo al rechazar.');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={[styles.topHeaderOuter, { paddingTop: Math.max(insets.top, 8) + 8 }]}>
        <View style={styles.topHeader}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/menu'))}
            style={styles.backBtn}
          >
            <Ionicons name="arrow-back" size={20} color={theme.bright} />
            <Text style={[styles.backText, { color: theme.bright }]}>Volver</Text>
          </Pressable>
          <Text style={styles.headerTitle}>Admin · Sugerencias</Text>
          <View style={styles.backPlaceholder} />
        </View>
      </View>

      <View style={styles.tabsRow}>
        {(
          [
            { key: 'pending', label: 'Pendientes' },
            { key: 'approved', label: 'Aprobadas' },
            { key: 'rejected', label: 'Rechazadas' },
          ] as const
        ).map((t) => {
          const active = statusFilter === t.key;
          return (
            <Pressable
              key={t.key}
              onPress={() => {
                setStatusFilter(t.key);
                setActiveId(null);
                setLoading(true);
                void loadSuggestions(t.key);
              }}
              style={[
                styles.tabPill,
                active && { backgroundColor: theme.tintBg, borderColor: theme.border },
              ]}
            >
              <Text style={[styles.tabText, active && { color: theme.bright, fontWeight: '900' }]}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadSuggestions(statusFilter, true)}
              tintColor={theme.primary}
            />
          }
        >
          {suggestions.length === 0 ? (
            <LinearGradient colors={GRADIENTS.card} style={[styles.emptyCard, SHADOWS.card]}>
              <Ionicons name="checkmark-done-circle-outline" size={44} color={COLORS.textMuted} />
              <Text style={styles.deniedTitle}>Sin elementos aquí</Text>
              <Text style={styles.deniedSub}>
                No hay sugerencias en estado «{statusFilter}».
              </Text>
            </LinearGradient>
          ) : (
            suggestions.map((sug) => {
              const isOpen = activeId === sug.id;
              return (
                <LinearGradient
                  key={sug.id}
                  colors={GRADIENTS.card}
                  style={[styles.sugCard, SHADOWS.card]}
                >
                  <View style={styles.sugHead}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sugTitle}>
                        {sug.brandName} · {sug.beerName}
                      </Text>
                      <Text style={styles.sugMeta}>
                        EAN: {sug.barcode} · {FORMAT_LABELS[sug.format]} · por @{sug.username}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.statusPill,
                        sug.status === 'approved'
                          ? { borderColor: COLORS.success, backgroundColor: COLORS.successBg }
                          : sug.status === 'rejected'
                            ? { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }
                            : { borderColor: theme.border, backgroundColor: theme.tintBg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusPillText,
                          sug.status === 'approved'
                            ? { color: COLORS.success }
                            : sug.status === 'rejected'
                              ? { color: COLORS.danger }
                              : { color: theme.bright },
                        ]}
                      >
                        {sug.status.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  {sug.notes ? (
                    <Text style={styles.sugNotes}>Nota usuario: «{sug.notes}»</Text>
                  ) : null}
                  {sug.adminNotes ? (
                    <Text style={styles.sugNotes}>Admin: {sug.adminNotes}</Text>
                  ) : null}

                  {sug.status === 'pending' ? (
                    <Pressable
                      onPress={() => openReviewer(sug)}
                      style={[styles.reviewToggleBtn, { borderColor: theme.border }]}
                    >
                      <Text style={[styles.reviewToggleText, { color: theme.bright }]}>
                        {isOpen ? 'Cerrar panel de revisión' : 'Revisar y resolver'}
                      </Text>
                    </Pressable>
                  ) : null}

                  {isOpen ? (
                    <View style={styles.reviewBox}>
                      <View style={styles.modeSwitchRow}>
                        <Pressable
                          onPress={() => setApproveMode('attach_to_beer')}
                          style={[
                            styles.modeChip,
                            approveMode === 'attach_to_beer' && {
                              borderColor: theme.border,
                              backgroundColor: theme.tintBg,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.modeChipText,
                              approveMode === 'attach_to_beer' && { color: theme.bright },
                            ]}
                          >
                            Asociar a cerveza
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setApproveMode('create_beer')}
                          style={[
                            styles.modeChip,
                            approveMode === 'create_beer' && {
                              borderColor: theme.border,
                              backgroundColor: theme.tintBg,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.modeChipText,
                              approveMode === 'create_beer' && { color: theme.bright },
                            ]}
                          >
                            Crear nueva
                          </Text>
                        </Pressable>
                      </View>

                      {approveMode === 'attach_to_beer' ? (
                        <View style={styles.formStack}>
                          <TextInput
                            value={catalogSearch}
                            onChangeText={setCatalogSearch}
                            placeholder="Buscar marca o cerveza existente..."
                            placeholderTextColor={COLORS.textMuted}
                            style={styles.input}
                          />
                          <ScrollView style={styles.pickerScroll} nestedScrollEnabled>
                            {filteredCatalogBeers.map((b) => {
                              const selected = targetBeerId === b.id;
                              return (
                                <Pressable
                                  key={b.id}
                                  onPress={() => setTargetBeerId(b.id)}
                                  style={[
                                    styles.pickerRow,
                                    selected && {
                                      borderColor: theme.border,
                                      backgroundColor: theme.tintBg,
                                    },
                                  ]}
                                >
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.pickerTitle}>{b.name}</Text>
                                    <Text style={styles.pickerSub}>
                                      {b.brandName} · {FORMAT_LABELS[b.format]}
                                    </Text>
                                  </View>
                                  {selected ? (
                                    <Ionicons
                                      name="checkmark-circle"
                                      size={18}
                                      color={theme.bright}
                                    />
                                  ) : null}
                                </Pressable>
                              );
                            })}
                          </ScrollView>

                          <Pressable
                            onPress={() => setIsPack((v) => !v)}
                            style={styles.packCheckRow}
                          >
                            <Ionicons
                              name={isPack ? 'checkbox' : 'square-outline'}
                              size={18}
                              color={isPack ? theme.bright : COLORS.textMuted}
                            />
                            <Text style={styles.packCheckLabel}>
                              Es código de pack / caja (añadir como código de pack)
                            </Text>
                          </Pressable>
                        </View>
                      ) : (
                        <View style={styles.formStack}>
                          <TextInput
                            value={newBrandName}
                            onChangeText={(txt) => {
                              setNewBrandName(txt);
                              const matched = catalogBrands.find(
                                (b) => b.name.toLowerCase() === txt.trim().toLowerCase()
                              );
                              setNewBrandId(matched ? matched.id : null);
                            }}
                            placeholder="Marca"
                            placeholderTextColor={COLORS.textMuted}
                            style={styles.input}
                          />
                          <TextInput
                            value={newBeerName}
                            onChangeText={setNewBeerName}
                            placeholder="Nombre completo de la cerveza"
                            placeholderTextColor={COLORS.textMuted}
                            style={styles.input}
                          />
                          <View style={styles.rowTwo}>
                            <TextInput
                              value={newStyle}
                              onChangeText={setNewStyle}
                              placeholder="Estilo (Lager, IPA...)"
                              placeholderTextColor={COLORS.textMuted}
                              style={[styles.input, { flex: 1 }]}
                            />
                            <TextInput
                              value={newAbv}
                              onChangeText={setNewAbv}
                              placeholder="ABV %"
                              keyboardType="decimal-pad"
                              placeholderTextColor={COLORS.textMuted}
                              style={[styles.input, { width: 88 }]}
                            />
                          </View>
                          <View style={styles.rowTwo}>
                            <TextInput
                              value={newCountry}
                              onChangeText={setNewCountry}
                              placeholder="País"
                              placeholderTextColor={COLORS.textMuted}
                              style={[styles.input, { flex: 1 }]}
                            />
                          </View>
                          <View style={styles.modeSwitchRow}>
                            {(['botellin', 'lata', 'litrona'] as const).map((fmt) => {
                              const act = newFormat === fmt;
                              return (
                                <Pressable
                                  key={fmt}
                                  onPress={() => setNewFormat(fmt)}
                                  style={[
                                    styles.modeChip,
                                    act && {
                                      borderColor: theme.border,
                                      backgroundColor: theme.tintBg,
                                    },
                                  ]}
                                >
                                  <Text style={[styles.modeChipText, act && { color: theme.bright }]}>
                                    {FORMAT_LABELS[fmt]}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                          <Text style={styles.historyCountLabel}>
                            Crónica corta (120–150 caracteres): {newHistory.trim().length}/150
                          </Text>
                          <TextInput
                            value={newHistory}
                            onChangeText={setNewHistory}
                            multiline
                            maxLength={150}
                            style={[styles.input, { minHeight: 74, textAlignVertical: 'top' }]}
                          />
                        </View>
                      )}

                      <TextInput
                        value={adminNotes}
                        onChangeText={setAdminNotes}
                        placeholder="Notas internas / motivo (opcional)"
                        placeholderTextColor={COLORS.textMuted}
                        style={styles.input}
                      />

                      <View style={styles.reviewActionsRow}>
                        <Pressable
                          onPress={() => void handleReject(sug)}
                          disabled={actionBusy}
                          style={styles.rejectActionBtn}
                        >
                          <Text style={styles.rejectActionText}>Rechazar</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => void handleApprove(sug)}
                          disabled={actionBusy}
                          style={{ flex: 2 }}
                        >
                          <LinearGradient colors={theme.gradientBtn} style={styles.approveActionBtn}>
                            {actionBusy ? (
                              <ActivityIndicator size="small" color={COLORS.bg} />
                            ) : (
                              <Text style={styles.approveActionText}>
                                Aprobar (+50 Chapas)
                              </Text>
                            )}
                          </LinearGradient>
                        </Pressable>
                      </View>
                    </View>
                  ) : null}
                </LinearGradient>
              );
            })
          )}
        </ScrollView>
      )}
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
    gap: 4,
    minWidth: 80,
  },
  backText: {
    fontSize: 14,
    fontWeight: '700',
  },
  headerTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 18,
    fontWeight: '900',
  },
  backPlaceholder: {
    minWidth: 80,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: SPACING.xl,
  },
  deniedTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: '900',
    textAlign: 'center',
  },
  deniedSub: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    textAlign: 'center',
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
  },
  tabPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  tabText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  content: {
    padding: SPACING.lg,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
    gap: SPACING.md,
    paddingBottom: SPACING.xxl,
  },
  emptyCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.xxl,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  sugCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  sugHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  sugTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 16.5,
    fontWeight: '900',
  },
  sugMeta: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '900',
  },
  sugNotes: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontStyle: 'italic',
  },
  reviewToggleBtn: {
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingVertical: 8,
    alignItems: 'center',
    backgroundColor: COLORS.elevated,
  },
  reviewToggleText: {
    fontSize: 13,
    fontWeight: '800',
  },
  reviewBox: {
    marginTop: 4,
    paddingTop: SPACING.sm + 2,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: SPACING.sm,
  },
  modeSwitchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.elevated,
    alignItems: 'center',
  },
  modeChipText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '800',
  },
  formStack: {
    gap: 8,
  },
  rowTwo: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: COLORS.text,
    fontSize: 13.5,
  },
  pickerScroll: {
    maxHeight: 168,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(12, 9, 8, 0.5)',
    padding: 6,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  pickerTitle: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '700',
  },
  pickerSub: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  packCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  packCheckLabel: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  historyCountLabel: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    fontWeight: '700',
  },
  reviewActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  rejectActionBtn: {
    flex: 1,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  rejectActionText: {
    color: COLORS.danger,
    fontSize: 13.5,
    fontWeight: '800',
  },
  approveActionBtn: {
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approveActionText: {
    color: COLORS.bg,
    fontSize: 13.5,
    fontWeight: '900',
  },
  secondaryBtn: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    paddingHorizontal: 18,
  },
  secondaryBtnText: {
    color: COLORS.text,
    fontSize: 13.5,
    fontWeight: '700',
  },
});
