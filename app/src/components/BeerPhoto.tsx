import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import {
  Image,
  ImageResizeMode,
  ImageStyle,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { COLORS, RADIUS, SPACING } from '../theme/tokens';
import { BeerFormat } from '../types/api';
import { BeerSilhouette } from './BeerSilhouette';

interface BeerPhotoProps {
  uri: string;
  format?: BeerFormat;
  style?: StyleProp<ImageStyle>;
  resizeMode?: ImageResizeMode;
  compact?: boolean;
  allowRetry?: boolean;
  onErrorStateChange?: (failed: boolean) => void;
}

export function BeerPhoto({
  uri,
  format = 'botellin',
  style,
  resizeMode = 'cover',
  compact = false,
  allowRetry = false,
  onErrorStateChange,
}: BeerPhotoProps) {
  const [loadFailed, setLoadFailed] = useState(!uri);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const missing = !uri;
    setLoadFailed(missing);
    onErrorStateChange?.(missing);
  }, [uri, onErrorStateChange]);

  if (loadFailed || !uri) {
    return (
      <LinearGradient
        colors={['#1E1712', '#100C0A']}
        style={[styles.fallbackBox, style]}
      >
        <BeerSilhouette format={format} size={compact ? 42 : 76} />
        <Text style={[styles.fallbackText, compact && styles.fallbackTextCompact]}>
          Foto no disponible
        </Text>
        {allowRetry && uri ? (
          <Pressable
            onPress={() => {
              setLoadFailed(false);
              onErrorStateChange?.(false);
              setRetryKey((k) => k + 1);
            }}
            style={styles.retryBtn}
          >
            <Ionicons name="refresh-outline" size={14} color={COLORS.amberBright} />
            <Text style={styles.retryText}>Reintentar</Text>
          </Pressable>
        ) : null}
      </LinearGradient>
    );
  }

  return (
    <Image
      key={`${uri}-${retryKey}`}
      source={{ uri }}
      style={style}
      resizeMode={resizeMode}
      onError={() => {
        setLoadFailed(true);
        onErrorStateChange?.(true);
      }}
    />
  );
}

const styles = StyleSheet.create({
  fallbackBox: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: SPACING.sm,
  },
  fallbackText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  fallbackTextCompact: {
    fontSize: 10.5,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(236, 161, 42, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(246, 196, 83, 0.4)',
  },
  retryText: {
    color: COLORS.amberBright,
    fontSize: 12,
    fontWeight: '800',
  },
});
