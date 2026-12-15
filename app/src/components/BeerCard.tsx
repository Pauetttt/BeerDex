import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useAppAlert } from '../context/AlertContext';
import { useAuth } from '../context/AuthContext';
import { beerdexApi, resolveMediaUrl } from '../services/api';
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
import { BeerDexItem } from '../types/api';
import { formatDateDDMMYYYY } from '../utils/dateFormat';
import { BeerPhoto } from './BeerPhoto';
import { BeerSilhouette } from './BeerSilhouette';
import { CardStyleBackdrop, getCardStyleAsset } from './CardStyleArtwork';
import { MedievalCardOrnament } from './MedievalCardOrnament';
import { StarRating } from './StarRating';

interface Props {
  beer: BeerDexItem;
  brandName?: string;
  onFlipToBack?: (beerId: number) => void;
  cardStyleCode?: string | null;
  cardStyleMetadata?: Record<string, unknown> | null;
  onNoteUpdated?: (beerId: number, tastingNotes: string | null) => void;
}

const CARD_HEIGHT = 296;

function formatCommunityAverage(avg: number): string {
  return avg.toFixed(1).replace('.', ',');
}

export const BeerCard = React.memo(function BeerCard({
  beer,
  brandName,
  onFlipToBack,
  cardStyleCode,
  cardStyleMetadata,
  onNoteUpdated,
}: Props) {
  const { user } = useAuth();
  const { showAlert } = useAppAlert();
  const [isFlipped, setIsFlipped] = useState(false);
  const [zoomVisible, setZoomVisible] = useState(false);
  const [noteModalVisible, setNoteModalVisible] = useState(false);
  const [noteDraft, setNoteDraft] = useState(
    beer.unlocked ? (beer.userBeer.tastingNotes ?? '') : ''
  );
  const [savingNote, setSavingNote] = useState(false);
  const reportedFlipRef = useRef(false);
  const flipProgress = useSharedValue(0);

  const openNoteEditor = (e?: { stopPropagation?: () => void }) => {
    e?.stopPropagation?.();
    if (!beer.unlocked || !onNoteUpdated) return;
    setNoteDraft(beer.userBeer.tastingNotes ?? '');
    setNoteModalVisible(true);
  };

  const handleSaveNote = async () => {
    if (!beer.unlocked) return;
    setSavingNote(true);
    try {
      const normalized = noteDraft.trim() || null;
      const res = await beerdexApi.updateNote(beer.id, normalized);
      onNoteUpdated?.(beer.id, res.tastingNotes);
      setNoteModalVisible(false);
    } catch (err) {
      showAlert(
        'Error al guardar nota',
        err instanceof Error ? err.message : 'No se pudo actualizar tu nota de cata.'
      );
    } finally {
      setSavingNote(false);
    }
  };

  const activeCardCode = cardStyleCode ?? user?.equippedCardStyle?.code ?? 'card_classic_amber';
  const hasCardArtwork = Boolean(getCardStyleAsset(activeCardCode));
  const activeMeta = cardStyleMetadata ?? user?.equippedCardStyle?.metadata ?? null;
  const frontColors =
    Array.isArray(activeMeta?.frontColors) && activeMeta.frontColors.length >= 2
      ? ([String(activeMeta.frontColors[0]), String(activeMeta.frontColors[1])] as const)
      : GRADIENTS.unlocked;
  const backColors =
    Array.isArray(activeMeta?.backColors) && activeMeta.backColors.length >= 2
      ? ([String(activeMeta.backColors[0]), String(activeMeta.backColors[1])] as const)
      : GRADIENTS.backFace;
  const cardBorderColor =
    typeof activeMeta?.borderColor === 'string' ? activeMeta.borderColor : COLORS.borderGold;
  const cardAccentColor =
    typeof activeMeta?.accentColor === 'string' ? activeMeta.accentColor : COLORS.amberBright;

  const frontAnimatedStyle = useAnimatedStyle(() => {
    const rotateY = interpolate(flipProgress.value, [0, 180], [0, 180]);
    const opacity = interpolate(flipProgress.value, [0, 89, 90, 180], [1, 1, 0, 0]);
    return {
      opacity,
      transform: [{ perspective: 1000 }, { rotateY: `${rotateY}deg` }],
    };
  });

  const backAnimatedStyle = useAnimatedStyle(() => {
    const rotateY = interpolate(flipProgress.value, [0, 180], [180, 360]);
    const opacity = interpolate(flipProgress.value, [0, 89, 90, 180], [0, 0, 1, 1]);
    return {
      opacity,
      transform: [{ perspective: 1000 }, { rotateY: `${rotateY}deg` }],
    };
  });

  if (!beer.unlocked) {
    const metaParts: string[] = [];
    if (beer.style) metaParts.push(beer.style);
    if (typeof beer.abv === 'number') metaParts.push(`${beer.abv}%`);
    const lockedMetaLabel = metaParts.join(' · ');

    return (
      <View style={styles.cardSlot}>
        <LinearGradient
          colors={GRADIENTS.locked}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.cardBase, styles.lockedCard]}
        >
          <MedievalCardOrnament
            variant="locked"
            borderColor={COLORS.lockedBorder}
            accentColor={COLORS.lockedText}
          />
          <View style={styles.lockedHeader}>
            <View style={styles.lockedTitleWrap}>
              {brandName ? (
                <Text style={styles.lockedBrandName} numberOfLines={1}>
                  {brandName}
                </Text>
              ) : null}
              <Text style={styles.lockedName} numberOfLines={2}>
                {beer.name}
              </Text>
            </View>
            <View style={styles.lockMicroBadge}>
              <Ionicons name="lock-closed" size={11} color={COLORS.lockedText} />
            </View>
          </View>
          <View style={styles.silhouetteCenter}>
            <View style={styles.lockedCrestRing}>
              <BeerSilhouette format={beer.format} size={66} />
            </View>
          </View>
          <View style={styles.lockedFooter}>
            <View style={styles.lockedBadge}>
              <Text style={styles.lockedBadgeText}>{FORMAT_LABELS[beer.format]}</Text>
            </View>
            {lockedMetaLabel ? (
              <Text style={styles.lockedStyleText} numberOfLines={1}>
                {lockedMetaLabel}
              </Text>
            ) : null}
          </View>
        </LinearGradient>
      </View>
    );
  }

  const handleToggleFlip = () => {
    const next = !isFlipped;
    setIsFlipped(next);
    flipProgress.value = withTiming(next ? 180 : 0, { duration: 480 });
    if (next && !reportedFlipRef.current) {
      reportedFlipRef.current = true;
      onFlipToBack?.(beer.id);
    }
  };

  const photoUri = resolveMediaUrl(beer.userBeer.photoUrl);

  return (
    <View style={styles.cardSlot}>
      <Pressable
        onPress={handleToggleFlip}
        style={styles.flipContainer}
        accessibilityLabel={`${beer.name}. Toca para girar la ficha`}
      >
        {/* Cara delantera */}
        <Animated.View
          pointerEvents={isFlipped ? 'none' : 'auto'}
          style={[styles.cardFace, frontAnimatedStyle]}
        >
          <LinearGradient
            colors={frontColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
              styles.cardBase,
              styles.unlockedFront,
              hasCardArtwork && styles.cardBaseArtwork,
              { borderColor: cardBorderColor },
              SHADOWS.card,
            ]}
          >
            {hasCardArtwork ? (
              <CardStyleBackdrop cardCode={activeCardCode} showScrim />
            ) : (
              <MedievalCardOrnament
                variant="front"
                borderColor={cardBorderColor}
                accentColor={cardAccentColor}
              />
            )}
            <View style={styles.frontHeader}>
              {brandName ? (
                <Text
                  style={[styles.unlockedBrandName, { color: cardAccentColor }]}
                  numberOfLines={1}
                >
                  {brandName}
                </Text>
              ) : null}
              <View style={styles.headerTopRow}>
                <Text style={styles.beerName} numberOfLines={2}>
                  {beer.name}
                </Text>
                <View style={[styles.flipHintBadge, { borderColor: cardBorderColor }]}>
                  <Text style={[styles.flipHintText, { color: cardAccentColor }]}>↻</Text>
                </View>
              </View>
              <View style={styles.dateMetaRow}>
                <Text style={styles.dateText}>
                  {formatDateDDMMYYYY(beer.userBeer.registeredAt)}
                </Text>
                {beer.communityRating ? (
                  <View style={[styles.communityChip, { borderColor: cardBorderColor }]}>
                    <Ionicons name="star" size={9.5} color={cardAccentColor} />
                    <Text style={[styles.communityChipText, { color: cardAccentColor }]}>
                      {formatCommunityAverage(beer.communityRating.average)} ({beer.communityRating.count})
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View style={[styles.photoBox, { borderColor: cardBorderColor }]}>
              <View style={styles.photoFrameInner}>
                <BeerPhoto
                  uri={photoUri}
                  format={beer.format}
                  style={styles.photo}
                  resizeMode="cover"
                  compact
                />
                <Pressable
                  onPress={(e) => {
                    e?.stopPropagation?.();
                    setZoomVisible(true);
                  }}
                  style={styles.zoomBtn}
                  hitSlop={6}
                  accessibilityLabel={`Ampliar foto de ${beer.name}`}
                >
                  <Ionicons name="expand-outline" size={14} color={COLORS.text} />
                </Pressable>
              </View>
            </View>

            <View style={styles.frontFooter}>
              <View style={[styles.formatBadge, { borderColor: cardBorderColor }]}>
                <Text
                  style={[styles.formatBadgeText, { color: cardAccentColor }]}
                  numberOfLines={1}
                >
                  {FORMAT_LABELS[beer.format]}
                </Text>
              </View>
              <StarRating rating={beer.userBeer.rating} size={14} readonly />
            </View>
          </LinearGradient>
        </Animated.View>

        {/* Cara trasera */}
        <Animated.View
          pointerEvents={isFlipped ? 'auto' : 'none'}
          style={[styles.cardFace, backAnimatedStyle]}
        >
          <LinearGradient
            colors={backColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
              styles.cardBase,
              styles.unlockedBack,
              hasCardArtwork && styles.cardBaseArtwork,
              { borderColor: cardBorderColor },
              SHADOWS.card,
            ]}
          >
            {hasCardArtwork ? (
              <CardStyleBackdrop cardCode={activeCardCode} showScrim />
            ) : (
              <MedievalCardOrnament
                variant="back"
                borderColor={cardBorderColor}
                accentColor={cardAccentColor}
              />
            )}
            <View style={styles.backHeader}>
              <View style={styles.headerTopRow}>
                <Text style={[styles.backTitle, { color: cardAccentColor }]} numberOfLines={1}>
                  {beer.name}
                </Text>
                <View style={[styles.flipHintBadge, { borderColor: cardBorderColor }]}>
                  <Text style={[styles.flipHintText, { color: cardAccentColor }]}>↻</Text>
                </View>
              </View>
              <Text style={styles.backHint}>Códice BeerDex · Crónica</Text>
            </View>

            <View style={styles.codexDividerRow}>
              <View style={[styles.codexHairline, { backgroundColor: cardBorderColor }]} />
              <Text style={[styles.codexDiamond, { color: cardAccentColor }]}>◆</Text>
              <View style={[styles.codexHairline, { backgroundColor: cardBorderColor }]} />
            </View>

            <Text style={styles.shortHistory} numberOfLines={3}>
              {beer.shortHistory}
            </Text>

            {onNoteUpdated || beer.userBeer.tastingNotes ? (
              <Pressable
                onPress={onNoteUpdated ? openNoteEditor : undefined}
                disabled={!onNoteUpdated}
                style={[styles.noteBox, { borderColor: cardBorderColor }]}
              >
                <View style={styles.noteBoxHeader}>
                  <Text style={styles.noteBoxLabel}>TU NOTA</Text>
                  {onNoteUpdated ? (
                    <Ionicons name="pencil" size={11} color={cardAccentColor} />
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.noteBoxText,
                    !beer.userBeer.tastingNotes && styles.noteBoxPlaceholder,
                  ]}
                  numberOfLines={2}
                >
                  {beer.userBeer.tastingNotes || 'Añadir nota de cata...'}
                </Text>
              </Pressable>
            ) : null}

            <View style={styles.codexDividerRow}>
              <View style={[styles.codexHairline, { backgroundColor: cardBorderColor }]} />
              <Text style={[styles.codexDiamond, { color: cardAccentColor }]}>◆</Text>
              <View style={[styles.codexHairline, { backgroundColor: cardBorderColor }]} />
            </View>

            {beer.communityRating ? (
              <View style={[styles.communityRatingRow, { borderColor: cardBorderColor }]}>
                <Text style={styles.communityRatingLabel}>MEDIA GLOBAL</Text>
                <View style={styles.communityRatingValueWrap}>
                  <Ionicons name="star" size={11} color={cardAccentColor} />
                  <Text style={[styles.communityRatingVal, { color: cardAccentColor }]}>
                    {formatCommunityAverage(beer.communityRating.average)}
                  </Text>
                  <Text style={styles.communityRatingCount}>
                    ({beer.communityRating.count})
                  </Text>
                </View>
              </View>
            ) : null}

            <View style={styles.statsRow}>
              <View style={[styles.statBox, { borderColor: cardBorderColor }]}>
                <Text style={styles.statLabel}>ESTILO</Text>
                <Text style={[styles.statVal, { color: cardAccentColor }]} numberOfLines={1}>
                  {beer.style}
                </Text>
              </View>
              <View style={[styles.statBox, { borderColor: cardBorderColor }]}>
                <Text style={styles.statLabel}>ABV</Text>
                <Text style={[styles.statVal, { color: cardAccentColor }]}>{beer.abv.toFixed(1)}%</Text>
              </View>
              <View style={[styles.statBox, { borderColor: cardBorderColor }]}>
                <Text style={styles.statLabel}>PAÍS</Text>
                <Text style={[styles.statVal, { color: cardAccentColor }]} numberOfLines={1}>
                  {beer.country}
                </Text>
              </View>
            </View>
          </LinearGradient>
        </Animated.View>
      </Pressable>

      {/* Modal de zoom de foto */}
      <Modal
        visible={zoomVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setZoomVisible(false)}
      >
        <View style={styles.zoomBackdrop}>
          <View style={[styles.zoomCard, SHADOWS.card]}>
            <View style={styles.zoomHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.zoomTitle} numberOfLines={2}>
                  {beer.name}
                </Text>
                <Text style={styles.zoomMeta}>
                  {formatDateDDMMYYYY(beer.userBeer.registeredAt)} ·{' '}
                  {FORMAT_LABELS[beer.format]}
                </Text>
              </View>
              <Pressable
                onPress={() => setZoomVisible(false)}
                style={styles.zoomCloseBtn}
                accessibilityLabel="Cerrar zoom"
              >
                <Ionicons name="close" size={22} color={COLORS.text} />
              </Pressable>
            </View>

            <View style={styles.zoomImageBox}>
              <BeerPhoto
                uri={photoUri}
                format={beer.format}
                style={styles.zoomImage}
                resizeMode="contain"
                allowRetry
              />
            </View>

            <View style={styles.zoomFooter}>
              <Text style={styles.zoomPersonalLabel}>Tu valoración</Text>
              <StarRating rating={beer.userBeer.rating} size={22} readonly />
              {beer.userBeer.tastingNotes || onNoteUpdated ? (
                <Pressable
                  onPress={
                    onNoteUpdated
                      ? () => {
                          setZoomVisible(false);
                          setNoteDraft(beer.userBeer.tastingNotes ?? '');
                          setNoteModalVisible(true);
                        }
                      : undefined
                  }
                  disabled={!onNoteUpdated}
                  style={styles.zoomNoteBox}
                >
                  <View style={styles.zoomNoteHeader}>
                    <Text style={styles.zoomNoteLabel}>Tu nota de cata</Text>
                    {onNoteUpdated ? (
                      <Ionicons name="pencil" size={13} color={COLORS.amberBright} />
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.zoomNoteText,
                      !beer.userBeer.tastingNotes && styles.noteBoxPlaceholder,
                    ]}
                  >
                    {beer.userBeer.tastingNotes || 'Pulsa para añadir una nota de cata'}
                  </Text>
                </Pressable>
              ) : null}
              {beer.communityRating ? (
                <View style={styles.zoomCommunityRow}>
                  <Ionicons name="star" size={13} color={COLORS.amberBright} />
                  <Text style={styles.zoomCommunityText}>
                    Media global: {formatCommunityAverage(beer.communityRating.average)} ({beer.communityRating.count}{' '}
                    {beer.communityRating.count === 1 ? 'valoración' : 'valoraciones'})
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal de edición de nota personal */}
      <Modal
        visible={noteModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setNoteModalVisible(false)}
      >
        <View style={styles.zoomBackdrop}>
          <View style={[styles.zoomCard, SHADOWS.card]}>
            <View style={styles.zoomHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.zoomTitle} numberOfLines={1}>
                  Nota de cata
                </Text>
                <Text style={styles.zoomMeta} numberOfLines={1}>
                  {beer.name}
                </Text>
              </View>
              <Pressable
                onPress={() => setNoteModalVisible(false)}
                style={styles.zoomCloseBtn}
                accessibilityLabel="Cerrar editor de nota"
              >
                <Ionicons name="close" size={20} color={COLORS.text} />
              </Pressable>
            </View>

            <TextInput
              value={noteDraft}
              onChangeText={(txt) => setNoteDraft(txt.slice(0, 280))}
              placeholder="Ej: Muy equilibrada, ideal bien fría en verano..."
              placeholderTextColor={COLORS.textMuted}
              multiline
              maxLength={280}
              style={styles.noteInput}
            />

            <View style={styles.noteModalMetaRow}>
              <Text style={styles.noteCounter}>{noteDraft.length}/280</Text>
              {noteDraft.length > 0 ? (
                <Pressable onPress={() => setNoteDraft('')}>
                  <Text style={styles.noteClearText}>Borrar nota</Text>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.noteModalActions}>
              <Pressable
                onPress={() => setNoteModalVisible(false)}
                disabled={savingNote}
                style={styles.noteCancelBtn}
              >
                <Text style={styles.noteCancelBtnText}>Cancelar</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleSaveNote()}
                disabled={savingNote}
                style={[styles.noteSaveBtn, savingNote && { opacity: 0.6 }]}
              >
                {savingNote ? (
                  <ActivityIndicator size="small" color={COLORS.bg} />
                ) : (
                  <Text style={styles.noteSaveBtnText}>Guardar nota</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
});

const styles = StyleSheet.create({
  cardSlot: {
    width: '48.5%',
    height: CARD_HEIGHT,
    marginBottom: SPACING.md,
  },
  flipContainer: {
    flex: 1,
    position: 'relative',
  },
  cardFace: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backfaceVisibility: 'hidden',
  },
  cardBase: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
    borderRadius: RADIUS.lg + 2,
    padding: 13,
    borderWidth: 1,
    justifyContent: 'space-between',
  },
  cardBaseArtwork: {
    paddingHorizontal: 15,
    paddingVertical: 14,
  },
  lockedCard: {
    borderColor: COLORS.lockedBorder,
    borderStyle: 'dashed',
  },
  lockedHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 6,
  },
  lockMicroBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(255, 224, 180, 0.04)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedTitleWrap: {
    flex: 1,
    gap: 2,
  },
  lockedBrandName: {
    color: COLORS.amber,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  lockedName: {
    color: COLORS.lockedText,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 17,
    minHeight: 34,
  },
  silhouetteCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedCrestRing: {
    width: 102,
    height: 102,
    borderRadius: 51,
    borderWidth: 1,
    borderColor: 'rgba(255, 224, 180, 0.12)',
    backgroundColor: 'rgba(8, 6, 4, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  lockedBadge: {
    backgroundColor: 'rgba(255, 224, 180, 0.06)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.sm,
  },
  lockedBadgeText: {
    color: COLORS.lockedText,
    fontSize: 10,
    fontWeight: '700',
  },
  lockedStyleText: {
    color: COLORS.lockedText,
    fontSize: 10,
    fontWeight: '600',
    flexShrink: 1,
  },
  unlockedFront: {
    borderColor: COLORS.borderGold,
    borderWidth: 1.5,
  },
  unlockedBack: {
    borderColor: COLORS.copper,
    borderWidth: 1.5,
  },
  frontHeader: {
    gap: 2,
  },
  unlockedBrandName: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 6,
  },
  beerName: {
    flex: 1,
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 13.5,
    fontWeight: '800',
    lineHeight: 16.5,
    minHeight: 33,
  },
  flipHintBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(18, 12, 8, 0.88)',
    borderWidth: 1.5,
    borderColor: COLORS.borderGold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flipHintText: {
    color: COLORS.amberBright,
    fontSize: 12.5,
    fontWeight: '900',
  },
  dateMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  dateText: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '600',
  },
  communityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2.5,
    backgroundColor: 'rgba(18, 12, 8, 0.72)',
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  communityChipText: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  photoBox: {
    width: '100%',
    height: 132,
    borderRadius: RADIUS.md + 2,
    backgroundColor: 'rgba(10, 8, 6, 0.86)',
    borderWidth: 1.5,
    borderColor: COLORS.borderGold,
    padding: 3,
  },
  photoFrameInner: {
    flex: 1,
    width: '100%',
    borderRadius: RADIUS.md - 1,
    overflow: 'hidden',
    backgroundColor: '#0B0907',
    position: 'relative',
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  zoomBtn: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(12, 9, 8, 0.82)',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    ...WEB_GLASS,
  },
  frontFooter: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  formatBadge: {
    backgroundColor: 'rgba(18, 12, 8, 0.72)',
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    paddingHorizontal: 10,
    paddingVertical: 2.5,
    borderRadius: 6,
    maxWidth: '100%',
  },
  formatBadgeText: {
    color: COLORS.amberBright,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  backHeader: {
    paddingBottom: 4,
  },
  backTitle: {
    flex: 1,
    color: COLORS.amberBright,
    fontFamily: FONTS.display,
    fontSize: 13.5,
    fontWeight: '800',
  },
  backHint: {
    color: COLORS.textMuted,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 1,
  },
  codexDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginVertical: 2,
  },
  codexHairline: {
    flex: 1,
    height: 1,
    opacity: 0.48,
  },
  codexDiamond: {
    fontSize: 8.5,
    lineHeight: 10,
  },
  shortHistory: {
    color: '#F6E8CF',
    fontSize: 11,
    fontStyle: 'italic',
    lineHeight: 15,
    flex: 1,
    paddingVertical: 2,
  },
  communityRatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(10, 7, 5, 0.64)',
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginBottom: 4,
  },
  communityRatingLabel: {
    color: COLORS.textMuted,
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  communityRatingValueWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  communityRatingVal: {
    fontSize: 11,
    fontWeight: '800',
  },
  communityRatingCount: {
    color: COLORS.textMuted,
    fontSize: 9.5,
    fontWeight: '600',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 5,
  },
  statBox: {
    flex: 1,
    backgroundColor: 'rgba(10, 7, 5, 0.64)',
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderTopWidth: 1.5,
    borderColor: COLORS.border,
    paddingVertical: 5,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  statLabel: {
    color: COLORS.textMuted,
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  statVal: {
    color: COLORS.amberBright,
    fontSize: 10.5,
    fontWeight: '800',
    marginTop: 1,
  },
  zoomBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 6, 4, 0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
    ...WEB_GLASS,
  },
  zoomCard: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl + 2,
    borderWidth: 1.5,
    borderColor: COLORS.borderGold,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  zoomHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  zoomTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: '800',
  },
  zoomMeta: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  zoomCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomImageBox: {
    width: '100%',
    height: 340,
    borderRadius: RADIUS.lg,
    backgroundColor: '#0A0807',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  zoomImage: {
    width: '100%',
    height: '100%',
  },
  zoomFooter: {
    alignItems: 'center',
    gap: 6,
  },
  zoomPersonalLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  zoomCommunityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  zoomCommunityText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  noteBox: {
    backgroundColor: 'rgba(18, 12, 8, 0.72)',
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 7,
    paddingVertical: 4,
    gap: 2,
  },
  noteBoxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  noteBoxLabel: {
    color: COLORS.textMuted,
    fontSize: 8.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  noteBoxText: {
    color: COLORS.text,
    fontSize: 10.5,
    lineHeight: 13.5,
    fontWeight: '600',
  },
  noteBoxPlaceholder: {
    color: COLORS.textMuted,
    fontStyle: 'italic',
  },
  zoomNoteBox: {
    width: '100%',
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 3,
    marginTop: 4,
  },
  zoomNoteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  zoomNoteLabel: {
    color: COLORS.amberBright,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  zoomNoteText: {
    color: COLORS.text,
    fontSize: 12.5,
    lineHeight: 18,
  },
  noteInput: {
    minHeight: 96,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    padding: 12,
    color: COLORS.text,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  noteModalMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  noteCounter: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    fontWeight: '700',
  },
  noteClearText: {
    color: COLORS.danger,
    fontSize: 12,
    fontWeight: '700',
  },
  noteModalActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  noteCancelBtn: {
    flex: 1,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  noteCancelBtnText: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  noteSaveBtn: {
    flex: 1,
    backgroundColor: COLORS.amber,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteSaveBtnText: {
    color: COLORS.bg,
    fontSize: 13.5,
    fontWeight: '900',
  },
});
