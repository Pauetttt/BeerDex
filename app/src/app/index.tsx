import { Ionicons } from '@expo/vector-icons';
import { Redirect } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { COLORS, FONTS, RADIUS, SPACING } from '../theme/tokens';

const EMBLEM_SOURCE = require('../../assets/beerdex-emblem.png');

export default function IndexScreen() {
  const { user, loading, startupError, retryStartup } = useAuth();

  if (loading) {
    return (
      <View style={styles.container}>
        <View style={styles.emblemWrap}>
          <Image source={EMBLEM_SOURCE} style={styles.emblemImg} resizeMode="cover" />
        </View>
        <ActivityIndicator size="large" color={COLORS.amberBright} />
        <Text style={styles.text}>Cargando BeerDex...</Text>
      </View>
    );
  }

  if (!user && startupError) {
    return (
      <View style={styles.container}>
        <View style={styles.offlineCard}>
          <View style={styles.emblemWrap}>
            <Image source={EMBLEM_SOURCE} style={styles.emblemImg} resizeMode="cover" />
          </View>
          <Ionicons name="cloud-offline-outline" size={34} color={COLORS.amberBright} />
          <Text style={styles.offlineTitle}>No se puede conectar con BeerDex</Text>
          <Text style={styles.offlineSub}>{startupError}</Text>
          <Pressable onPress={() => void retryStartup()} style={styles.retryBtn}>
            <Ionicons name="refresh" size={18} color={COLORS.bg} />
            <Text style={styles.retryBtnText}>Reintentar</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (user) {
    return <Redirect href="/menu" />;
  }

  return <Redirect href="/auth/login" />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.screenBg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    padding: SPACING.lg,
  },
  emblemWrap: {
    width: 72,
    height: 72,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: COLORS.borderGold,
    overflow: 'hidden',
    backgroundColor: '#0B0807',
  },
  emblemImg: {
    width: '100%',
    height: '100%',
  },
  text: {
    color: COLORS.textSecondary,
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '700',
  },
  offlineCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    borderRadius: RADIUS.lg,
    padding: SPACING.xl,
    alignItems: 'center',
    gap: 12,
  },
  offlineTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  offlineSub: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.amber,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
  },
  retryBtnText: {
    color: COLORS.bg,
    fontSize: 14,
    fontWeight: '800',
  },
});
