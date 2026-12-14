import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';
import {
  COLORS,
  FONTS,
  LAYOUT,
  RADIUS,
  SHADOWS,
  SPACING,
  WEB_GLASS,
} from '../theme/tokens';
import { ChapaCoinIcon } from './ChapaCoinIcon';
import { ProfileIcon } from './ProfileIcon';

interface Props {
  showBackToMenu?: boolean;
}

interface NavItem {
  label: string;
  href: '/menu' | '/(tabs)/beerdex' | '/tabernas' | '/(tabs)/achievements' | '/(tabs)/shop' | '/(tabs)/friends';
  isActive: (pathname: string) => boolean;
}

interface MoreItem {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  href: '/treasury' | '/atlas' | '/admin/suggestions';
  isActive: (pathname: string) => boolean;
}

const EMBLEM_SOURCE = require('../../assets/beerdex-emblem.png');

const PRIMARY_NAV_ITEMS: NavItem[] = [
  {
    label: 'Inicio',
    href: '/menu',
    isActive: (p) => p === '/menu' || p === '/',
  },
  {
    label: 'BeerDex',
    href: '/(tabs)/beerdex',
    isActive: (p) => p.startsWith('/beerdex'),
  },
  {
    label: 'Tabernas',
    href: '/tabernas',
    isActive: (p) => p.startsWith('/tabernas'),
  },
  {
    label: 'Logros',
    href: '/(tabs)/achievements',
    isActive: (p) => p.startsWith('/achievements'),
  },
  {
    label: 'Bodega',
    href: '/(tabs)/shop',
    isActive: (p) => p.startsWith('/shop'),
  },
  {
    label: 'Amigos',
    href: '/(tabs)/friends',
    isActive: (p) => p.startsWith('/friends') || p.startsWith('/friend/'),
  },
];

export function GlobalHeader({ showBackToMenu = false }: Props) {
  const router = useRouter();
  const pathname = usePathname() || '/';
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { user, meProfile, offlineMode, refreshMe } = useAuth();
  const theme = useAppTheme();
  const [reconnecting, setReconnecting] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreAnchorRef = useRef<React.ComponentRef<typeof View>>(null);

  const isDesktop = width >= LAYOUT.desktopBreakpoint;
  const isCompactDesktop = isDesktop && width < 1060;
  const isNarrow = width < 430;
  const isUltraNarrow = width < LAYOUT.compactGridMinWidth;
  const chapasValue = user?.chapas ?? 0;
  const isAdmin = Boolean(meProfile?.user.isAdmin ?? user?.isAdmin);

  const moreItems: MoreItem[] = [
    {
      label: 'Tesorería',
      icon: 'diamond-outline',
      href: '/treasury',
      isActive: (p) => p.startsWith('/treasury'),
    },
    {
      label: 'Atlas Cervecero',
      icon: 'globe-outline',
      href: '/atlas',
      isActive: (p) => p.startsWith('/atlas'),
    },
    ...(isAdmin
      ? [
          {
            label: 'Moderación Admin',
            icon: 'shield-checkmark-outline' as const,
            href: '/admin/suggestions' as const,
            isActive: (p: string) => p.startsWith('/admin'),
          },
        ]
      : []),
  ];

  const isMoreActive = moreItems.some((item) => item.isActive(pathname));

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isDesktop && moreOpen) {
      setMoreOpen(false);
    }
  }, [isDesktop, moreOpen]);

  useEffect(() => {
    if (!moreOpen || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
      }
    };
    const onPointerDown = (e: Event) => {
      const anchorEl = moreAnchorRef.current as unknown as { contains?: (t: unknown) => boolean } | null;
      if (anchorEl?.contains && e.target && anchorEl.contains(e.target)) {
        return;
      }
      setMoreOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [moreOpen]);

  const handleReconnect = async () => {
    if (reconnecting) return;
    setReconnecting(true);
    try {
      await refreshMe({ force: true });
    } finally {
      setReconnecting(false);
    }
  };

  const navigateTo = (href: NavItem['href'] | MoreItem['href']) => {
    setMoreOpen(false);
    router.push(href);
  };

  return (
    <View style={[styles.outer, { paddingTop: Math.max(insets.top, 6) + 4 }]}>
      <View
        style={[
          styles.container,
          { paddingHorizontal: isNarrow ? 12 : SPACING.lg },
        ]}
      >
        <Pressable
          onPress={() => navigateTo('/menu')}
          style={({ pressed }) => [styles.brandBtn, pressed && styles.pressed]}
          accessibilityLabel="Ir al menú inicial de BeerDex"
        >
          <View
            style={[
              styles.logoBadge,
              { borderColor: theme.border },
              isNarrow && styles.logoBadgeNarrow,
              isUltraNarrow && styles.logoBadgeUltraNarrow,
            ]}
          >
            <Image source={EMBLEM_SOURCE} style={styles.logoImg} resizeMode="cover" />
          </View>
          {!isUltraNarrow || showBackToMenu ? (
            <View>
              <Text
                style={[
                  styles.logoText,
                  { color: theme.bright },
                  isNarrow && styles.logoTextNarrow,
                ]}
              >
                BeerDex
              </Text>
              {showBackToMenu && !isDesktop ? (
                <Text style={styles.subHint}>← Menú</Text>
              ) : null}
            </View>
          ) : null}
        </Pressable>

        {isDesktop && user ? (
          <View style={styles.desktopNavRow}>
            {PRIMARY_NAV_ITEMS.map((item) => {
              const active = item.isActive(pathname);
              return (
                <Pressable
                  key={item.href}
                  onPress={() => navigateTo(item.href)}
                  style={({ pressed }) => [
                    styles.navLink,
                    isCompactDesktop && styles.navLinkCompact,
                    active && {
                      backgroundColor: theme.tintBg,
                      borderColor: theme.border,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.navLinkText,
                      isCompactDesktop && styles.navLinkTextCompact,
                      active && { color: theme.bright, fontWeight: '800' },
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}

            <View ref={moreAnchorRef} style={styles.moreAnchor}>
              <Pressable
                onPress={() => setMoreOpen((prev) => !prev)}
                style={({ pressed }) => [
                  styles.navLink,
                  isCompactDesktop && styles.navLinkCompact,
                  styles.moreTrigger,
                  (moreOpen || isMoreActive) && {
                    backgroundColor: theme.tintBg,
                    borderColor: theme.border,
                  },
                  pressed && styles.pressed,
                ]}
                accessibilityLabel="Más secciones"
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.navLinkText,
                    isCompactDesktop && styles.navLinkTextCompact,
                    (moreOpen || isMoreActive) && { color: theme.bright, fontWeight: '800' },
                  ]}
                >
                  Más
                </Text>
                <Ionicons
                  name={moreOpen ? 'chevron-up' : 'chevron-down'}
                  size={13}
                  color={moreOpen || isMoreActive ? theme.bright : COLORS.textSecondary}
                />
              </Pressable>

              {moreOpen ? (
                <View style={[styles.morePopover, SHADOWS.floatingDock]}>
                  {moreItems.map((item) => {
                    const active = item.isActive(pathname);
                    return (
                      <Pressable
                        key={item.href}
                        onPress={() => navigateTo(item.href)}
                        style={({ pressed }) => [
                          styles.moreItem,
                          active && {
                            backgroundColor: theme.tintBg,
                            borderColor: theme.border,
                          },
                          pressed && styles.pressed,
                        ]}
                      >
                        <Ionicons
                          name={item.icon}
                          size={16}
                          color={active ? theme.bright : COLORS.textSecondary}
                        />
                        <Text
                          style={[
                            styles.moreItemText,
                            active && { color: theme.bright, fontWeight: '800' },
                          ]}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
          </View>
        ) : null}

        {user ? (
          <Pressable
            onPress={() => {
              setMoreOpen(false);
              router.push('/profile');
            }}
            style={({ pressed }) => [
              styles.userPill,
              isNarrow && styles.userPillNarrow,
              pressed && styles.pressed,
            ]}
            accessibilityLabel="Abrir perfil y personalización"
          >
            <View
              style={[
                styles.chapasPill,
                { backgroundColor: theme.tintBg, borderColor: theme.border },
              ]}
            >
              <ChapaCoinIcon size={12} />
              <Text style={[styles.chapasText, { color: theme.bright }]}>
                {chapasValue.toLocaleString('es-ES')}
              </Text>
            </View>
            {!isUltraNarrow ? (
              <Text
                style={[styles.username, isNarrow && styles.usernameNarrow]}
                numberOfLines={1}
              >
                {user.username}
              </Text>
            ) : null}
            <View style={styles.avatarSlot}>
              <ProfileIcon
                imageUrl={user.equippedIcon?.imageUrl}
                size={28}
                highlight
                frameCode={user.equippedFrame?.code}
                frameMetadata={user.equippedFrame?.metadata}
              />
            </View>
          </Pressable>
        ) : null}
      </View>

      {offlineMode ? (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline-outline" size={14} color={COLORS.amberBright} />
          <Text style={styles.offlineBannerText} numberOfLines={1}>
            Sin conexión · mostrando datos guardados
          </Text>
          <Pressable
            onPress={() => void handleReconnect()}
            disabled={reconnecting}
            style={styles.reconnectBtn}
          >
            <Text style={styles.reconnectText}>
              {reconnecting ? 'Conectando...' : 'Reconectar'}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    backgroundColor: COLORS.surfaceGlass,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 208, 102, 0.12)',
    zIndex: 100,
    ...WEB_GLASS,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    maxWidth: LAYOUT.maxWidth,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: SPACING.lg,
    paddingBottom: 10,
    overflow: 'visible',
    zIndex: 110,
  },
  brandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flexShrink: 0,
  },
  pressed: {
    opacity: 0.85,
  },
  logoBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#0B0807',
    borderWidth: 1.5,
    borderColor: COLORS.borderGold,
    overflow: 'hidden',
  },
  logoBadgeNarrow: {
    width: 32,
    height: 32,
    borderRadius: 9,
  },
  logoBadgeUltraNarrow: {
    width: 30,
    height: 30,
  },
  logoImg: {
    width: '100%',
    height: '100%',
  },
  logoText: {
    color: COLORS.amberBright,
    fontFamily: FONTS.brand,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 0.3,
    lineHeight: 25,
  },
  logoTextNarrow: {
    fontSize: 20,
    lineHeight: 23,
  },
  subHint: {
    color: COLORS.textSecondary,
    fontSize: 10.5,
    fontWeight: '700',
    marginTop: -2,
  },
  desktopNavRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: SPACING.xs,
    overflow: 'visible',
  },
  navLink: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: 'transparent',
    flexShrink: 0,
  },
  navLinkCompact: {
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  navLinkText: {
    color: COLORS.textSecondary,
    fontFamily: FONTS.display,
    fontSize: 13.5,
    fontWeight: '700',
  },
  navLinkTextCompact: {
    fontSize: 12.5,
  },
  moreAnchor: {
    position: 'relative',
    zIndex: 120,
  },
  moreTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  morePopover: {
    position: 'absolute',
    top: '100%',
    right: 0,
    marginTop: 8,
    minWidth: 196,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.lg,
    padding: 6,
    gap: 4,
    zIndex: 130,
  },
  moreItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  moreItemText: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 13.5,
    fontWeight: '700',
  },
  userPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(33, 27, 22, 0.88)',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.pill,
    minHeight: 44,
    paddingLeft: 10,
    paddingRight: 5,
    paddingVertical: 3,
    flexShrink: 1,
    maxWidth: 260,
    overflow: 'visible',
  },
  userPillNarrow: {
    gap: 6,
    paddingLeft: 8,
    paddingRight: 4,
    maxWidth: '62%',
  },
  avatarSlot: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    overflow: 'visible',
  },
  chapasPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
    flexShrink: 0,
  },
  chapasText: {
    fontFamily: FONTS.display,
    fontSize: 11,
    fontWeight: '900',
  },
  username: {
    color: COLORS.text,
    fontSize: 12.5,
    fontWeight: '800',
    flexShrink: 1,
  },
  usernameNarrow: {
    fontSize: 12,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    maxWidth: LAYOUT.maxWidth,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 6,
    backgroundColor: 'rgba(236, 161, 42, 0.14)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(246, 196, 83, 0.28)',
  },
  offlineBannerText: {
    flex: 1,
    color: COLORS.amberBright,
    fontSize: 11.5,
    fontWeight: '700',
  },
  reconnectBtn: {
    backgroundColor: COLORS.amber,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  reconnectText: {
    color: COLORS.bg,
    fontSize: 11,
    fontWeight: '800',
  },
});
