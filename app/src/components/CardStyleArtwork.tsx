import React from 'react';
import { Image, ImageSourcePropType, ImageStyle, Platform, StyleSheet, View } from 'react-native';

export const CARD_STYLE_ASSETS: Record<string, ImageSourcePropType> = {
  card_classic_amber: require('../../assets/cards/card-classic-amber.webp'),
  card_aged_wood: require('../../assets/cards/card-aged-wood.webp'),
  card_tavern_slate: require('../../assets/cards/card-tavern-slate.webp'),
  card_cut_crystal: require('../../assets/cards/card-cut-crystal.webp'),
  card_night_obsidian: require('../../assets/cards/card-night-obsidian.webp'),
  card_classic_parchment: require('../../assets/cards/card-classic-parchment.webp'),
  card_imperial_gold: require('../../assets/cards/card-imperial-gold.webp'),
  card_industrial_copper: require('../../assets/cards/card-industrial-copper.webp'),
  card_oktoberfest: require('../../assets/cards/card-oktoberfest.webp'),
  card_white_marble: require('../../assets/cards/card-white-marble.webp'),
  card_night_neon: require('../../assets/cards/card-night-neon.webp'),
  card_golden_reserve: require('../../assets/cards/card-golden-reserve.webp'),
  card_royal_banner: require('../../assets/cards/card-royal-banner.webp'),
  card_malt_crystal: require('../../assets/cards/card-malt-crystal.webp'),
  card_brushed_steel: require('../../assets/cards/card-brushed-steel.webp'),
  card_toasted_amber: require('../../assets/cards/card-toasted-amber.webp'),
  card_golden_atlas: require('../../assets/cards/card-golden-atlas.webp'),
  card_forged_platinum: require('../../assets/cards/card-forged-platinum.webp'),
  card_royal_league: require('../../assets/cards/card-royal-league.webp'),
};

export function getCardStyleAsset(code?: string | null): ImageSourcePropType | undefined {
  if (!code) return undefined;
  return CARD_STYLE_ASSETS[code];
}

interface BackdropProps {
  cardCode?: string | null;
  locked?: boolean;
  showScrim?: boolean;
}

export const CardStyleBackdrop = React.memo(function CardStyleBackdrop({
  cardCode,
  locked = false,
  showScrim = false,
}: BackdropProps) {
  const source = getCardStyleAsset(cardCode);
  if (!source) return null;

  const webFilter: ImageStyle | undefined =
    locked && Platform.OS === 'web'
      ? ({ filter: 'grayscale(85%) brightness(0.62)' } as unknown as ImageStyle)
      : undefined;

  return (
    <View pointerEvents="none" style={styles.wrap}>
      <Image
        source={source}
        style={[styles.image, webFilter]}
        resizeMode="stretch"
      />
      {showScrim ? <View style={styles.scrim} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  scrim: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    bottom: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(10, 7, 5, 0.36)',
  },
});
