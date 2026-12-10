import React from 'react';
import { Image, ImageSourcePropType, StyleSheet, Text, View } from 'react-native';
import { resolveMediaUrl } from '../services/api';
import { COLORS, FONTS, SHADOWS } from '../theme/tokens';

interface Props {
  logoUrl?: string | null;
  name: string;
  size?: number;
}

const BRAND_ASSETS: Record<string, ImageSourcePropType> = {
  'brand://estrella-galicia': require('../../assets/brands/estrella-galicia.png'),
  'brand://mahou': require('../../assets/brands/mahou.png'),
  'brand://alhambra': require('../../assets/brands/alhambra.png'),
  'brand://la-virgen': require('../../assets/brands/la-virgen.png'),
  'brand://estrella-damm': require('../../assets/brands/estrella-damm.png'),
  'brand://san-miguel': require('../../assets/brands/san-miguel.png'),
  'brand://cruzcampo': require('../../assets/brands/cruzcampo.png'),
  'brand://ambar': require('../../assets/brands/ambar.png'),
  'brand://heineken': require('../../assets/brands/heineken.png'),
  'brand://guinness': require('../../assets/brands/guinness.png'),
  'brand://paulaner': require('../../assets/brands/paulaner.png'),
  'brand://leffe': require('../../assets/brands/leffe.png'),
  'brand://brewdog': require('../../assets/brands/brewdog.png'),
  'brand://corona': require('../../assets/brands/corona.png'),
  'brand://peroni': require('../../assets/brands/peroni.png'),
  'brand://el-aguila': require('../../assets/brands/el-aguila.png'),
  'brand://turia': require('../../assets/brands/turia.png'),
  'brand://estrella-de-levante': require('../../assets/brands/estrella-de-levante.png'),
  'brand://victoria': require('../../assets/brands/victoria.png'),
  'brand://amstel': require('../../assets/brands/amstel.png'),
  'brand://dorada': require('../../assets/brands/dorada.png'),
  'brand://tropical': require('../../assets/brands/tropical.png'),
  'brand://moritz': require('../../assets/brands/moritz.png'),
  'brand://keler': require('../../assets/brands/keler.png'),
  'brand://la-salve': require('../../assets/brands/la-salve.png'),
  'brand://el-alcazar': require('../../assets/brands/el-alcazar.png'),
  'brand://la-sagra': require('../../assets/brands/la-sagra.png'),
  'brand://voll-damm': require('../../assets/brands/voll-damm.png'),
  'brand://1906': require('../../assets/brands/1906.png'),
  'brand://budweiser': require('../../assets/brands/budweiser.png'),
  'brand://stella-artois': require('../../assets/brands/stella-artois.png'),
  'brand://carlsberg': require('../../assets/brands/carlsberg.png'),
  'brand://franziskaner': require('../../assets/brands/franziskaner.png'),
  'brand://desperados': require('../../assets/brands/desperados.png'),
  'brand://delirium-tremens': require('../../assets/brands/delirium-tremens.png'),
  'brand://pilsner-urquell': require('../../assets/brands/pilsner-urquell.png'),
  'brand://modelo': require('../../assets/brands/modelo.png'),
  'brand://asahi': require('../../assets/brands/asahi.png'),
  'brand://sapporo': require('../../assets/brands/sapporo.png'),
  'brand://super-bock': require('../../assets/brands/super-bock.png'),
  'brand://sagres': require('../../assets/brands/sagres.png'),
  'brand://buckler': require('../../assets/brands/buckler.png'),
  'brand://rosa-blanca': require('../../assets/brands/rosa-blanca.png'),
  'brand://18-70': require('../../assets/brands/18-70.png'),
  'brand://dougalls': require('../../assets/brands/dougalls.png'),
  'brand://arriaca': require('../../assets/brands/arriaca.png'),
  'brand://la-cibeles': require('../../assets/brands/la-cibeles.png'),
  'brand://tyris': require('../../assets/brands/tyris.png'),
  'brand://grimbergen': require('../../assets/brands/grimbergen.png'),
  'brand://hoegaarden': require('../../assets/brands/hoegaarden.png'),
  'brand://chimay': require('../../assets/brands/chimay.png'),
  'brand://duvel': require('../../assets/brands/duvel.png'),
  'brand://la-chouffe': require('../../assets/brands/la-chouffe.png'),
  'brand://erdinger': require('../../assets/brands/erdinger.png'),
  'brand://weihenstephaner': require('../../assets/brands/weihenstephaner.png'),
  'brand://warsteiner': require('../../assets/brands/warsteiner.png'),
  'brand://becks': require('../../assets/brands/becks.png'),
  'brand://birra-moretti': require('../../assets/brands/birra-moretti.png'),
  'brand://ichnusa': require('../../assets/brands/ichnusa.png'),
  'brand://1664': require('../../assets/brands/1664.png'),
  'brand://grolsch': require('../../assets/brands/grolsch.png'),
  'brand://murphys': require('../../assets/brands/murphys.png'),
  'brand://fullers': require('../../assets/brands/fullers.png'),
  'brand://budweiser-budvar': require('../../assets/brands/budweiser-budvar.png'),
  'brand://founders': require('../../assets/brands/founders.png'),
  'brand://lagunitas': require('../../assets/brands/lagunitas.png'),
  'brand://blue-moon': require('../../assets/brands/blue-moon.png'),
  'brand://sol': require('../../assets/brands/sol.png'),
  'brand://quilmes': require('../../assets/brands/quilmes.png'),
  'brand://kirin': require('../../assets/brands/kirin.png'),
  'brand://tsingtao': require('../../assets/brands/tsingtao.png'),
  'brand://steinburg': require('../../assets/brands/steinburg.png'),
  'brand://argus': require('../../assets/brands/argus.png'),
  'brand://estrella-del-sur': require('../../assets/brands/estrella-del-sur.png'),
  'brand://skol': require('../../assets/brands/skol.png'),
  'brand://basqueland': require('../../assets/brands/basqueland.png'),
  'brand://affligem': require('../../assets/brands/affligem.png'),
  'brand://tripel-karmeliet': require('../../assets/brands/tripel-karmeliet.png'),
  'brand://pauwel-kwak': require('../../assets/brands/pauwel-kwak.png'),
  'brand://westmalle': require('../../assets/brands/westmalle.png'),
  'brand://rochefort': require('../../assets/brands/rochefort.png'),
  'brand://lindemans': require('../../assets/brands/lindemans.png'),
  'brand://hofbrau-munchen': require('../../assets/brands/hofbrau-munchen.png'),
  'brand://augustiner': require('../../assets/brands/augustiner.png'),
  'brand://spaten': require('../../assets/brands/spaten.png'),
  'brand://lowenbrau': require('../../assets/brands/lowenbrau.png'),
  'brand://krombacher': require('../../assets/brands/krombacher.png'),
  'brand://bitburger': require('../../assets/brands/bitburger.png'),
  'brand://kilkenny': require('../../assets/brands/kilkenny.png'),
  'brand://samuel-smith': require('../../assets/brands/samuel-smith.png'),
  'brand://kozel': require('../../assets/brands/kozel.png'),
  'brand://menabrea': require('../../assets/brands/menabrea.png'),
  'brand://fosters': require('../../assets/brands/fosters.png'),
  'brand://sierra-nevada': require('../../assets/brands/sierra-nevada.png'),
  'brand://coors': require('../../assets/brands/coors.png'),
  'brand://miller': require('../../assets/brands/miller.png'),
  'brand://dos-equis': require('../../assets/brands/dos-equis.png'),
  'brand://cusquena': require('../../assets/brands/cusquena.png'),
  'brand://tiger': require('../../assets/brands/tiger.png'),
  'brand://singha': require('../../assets/brands/singha.png'),
};

export const BrandLogo = React.memo(function BrandLogo({ logoUrl, name, size = 50 }: Props) {
  const borderRadius = Math.round(size * 0.26);
  const padding = Math.max(4, Math.round(size * 0.1));

  const isExternal = Boolean(
    logoUrl &&
      (logoUrl.startsWith('http://') ||
        logoUrl.startsWith('https://') ||
        logoUrl.startsWith('/') ||
        logoUrl.startsWith('data:'))
  );

  const localAsset = logoUrl ? BRAND_ASSETS[logoUrl] : undefined;

  if (isExternal && logoUrl) {
    return (
      <View
        style={[
          styles.crestFrame,
          { width: size, height: size, borderRadius, padding },
          SHADOWS.card,
        ]}
      >
        <Image
          source={{ uri: resolveMediaUrl(logoUrl) }}
          style={styles.logoImg}
          resizeMode="contain"
        />
      </View>
    );
  }

  if (localAsset) {
    return (
      <View
        style={[
          styles.crestFrame,
          { width: size, height: size, borderRadius, padding },
          SHADOWS.card,
        ]}
      >
        <Image source={localAsset} style={styles.logoImg} resizeMode="contain" />
      </View>
    );
  }

  const initials = name
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <View
      style={[
        styles.fallbackFrame,
        { width: size, height: size, borderRadius },
        SHADOWS.card,
      ]}
    >
      <Text style={[styles.fallbackText, { fontSize: Math.round(size * 0.34) }]}>
        {initials || 'BD'}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  crestFrame: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: 'rgba(246, 196, 83, 0.38)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImg: {
    width: '100%',
    height: '100%',
  },
  fallbackFrame: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1.5,
    borderColor: COLORS.borderGold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    color: COLORS.amberBright,
    fontFamily: FONTS.display,
    fontWeight: '800',
  },
});
