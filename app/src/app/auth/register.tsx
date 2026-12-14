import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Link, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { PasswordInput } from '../../components/PasswordInput';
import { FALLBACK_LEGAL_VERSION } from '../../constants/legalPolicies';
import { useAuth } from '../../context/AuthContext';
import { authApi, legalApi } from '../../services/api';
import {
  COLORS,
  FONTS,
  GRADIENTS,
  RADIUS,
  SHADOWS,
  SPACING,
} from '../../theme/tokens';

const EMBLEM_SOURCE = require('../../../assets/beerdex-emblem.png');

export default function RegisterScreen() {
  const router = useRouter();
  const { register } = useAuth();

  const [step, setStep] = useState<'form' | 'verify'>('form');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [verificationId, setVerificationId] = useState<string | undefined>(undefined);
  const [verificationCode, setVerificationCode] = useState('');
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [legalAccepted, setLegalAccepted] = useState(false);
  const [legalVersion, setLegalVersion] = useState(FALLBACK_LEGAL_VERSION);

  useEffect(() => {
    let mounted = true;
    void legalApi
      .getPolicies()
      .then((res) => {
        if (mounted && res?.version) {
          setLegalVersion(res.version);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (cooldownSec <= 0) return undefined;
    const timer = setTimeout(() => setCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldownSec]);

  const handleRequestCode = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim() || !username.trim() || !password) {
      setErrorMsg('Completa todos los campos para registrarte.');
      return;
    }
    if (!legalAccepted) {
      setErrorMsg(
        'Debes confirmar que eres mayor de 18 años y aceptar las Políticas de Privacidad, Términos y Seguridad.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await authApi.requestRegisterCode({
        email: email.trim(),
        username: username.trim(),
        password,
        acceptedLegalVersion: legalVersion,
        isAdultConfirmed: true,
      });
      setVerificationId(res.verificationId);
      setVerificationCode('');
      setStep('verify');
      setCooldownSec(45);
      setInfoMsg(
        res.devCode
          ? `${res.message} (Código dev: ${res.devCode})`
          : res.message
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo enviar el código de verificación.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRegister = async () => {
    setErrorMsg(null);
    const cleanCode = verificationCode.replace(/\D/g, '').slice(0, 4);
    if (cleanCode.length !== 4) {
      setErrorMsg('Introduce el código numérico de 4 cifras enviado a tu correo.');
      return;
    }

    setSubmitting(true);
    try {
      await register(
        email.trim(),
        username.trim(),
        password,
        cleanCode,
        verificationId,
        legalVersion,
        true
      );
      router.replace('/menu');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo completar el registro.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View style={[styles.emblem, SHADOWS.amberGlow]}>
            <Image source={EMBLEM_SOURCE} style={styles.emblemImg} resizeMode="cover" />
          </View>
          <Text style={styles.brandTitle}>BeerDex</Text>
          <Text style={styles.sub}>Crea tu cuenta de coleccionista</Text>
        </View>

        <LinearGradient
          colors={GRADIENTS.card}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.card, SHADOWS.card]}
        >
          <Text style={styles.cardTitle}>
            {step === 'form' ? 'Registro' : 'Verifica tu correo'}
          </Text>

          {errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          {infoMsg ? (
            <View style={styles.infoBox}>
              <Text style={styles.infoText}>{infoMsg}</Text>
            </View>
          ) : null}

          {step === 'form' ? (
            <>
              <View style={styles.field}>
                <Text style={styles.label}>Correo electrónico</Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="tu@correo.com"
                  placeholderTextColor={COLORS.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.input}
                />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>Nombre de usuario</Text>
                <TextInput
                  value={username}
                  onChangeText={setUsername}
                  placeholder="Ej: MaestroLupulo"
                  placeholderTextColor={COLORS.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.input}
                />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>Contraseña</Text>
                <PasswordInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Mínimo 6 caracteres"
                  onSubmitEditing={handleRequestCode}
                  style={styles.input}
                />
              </View>

              <Text style={styles.verifyHint}>
                Te enviaremos un código de 4 cifras desde beerdexoficial@gmail.com para comprobar que el correo es tuyo.
              </Text>

              <Pressable
                onPress={() => {
                  setLegalAccepted((prev) => !prev);
                  setErrorMsg(null);
                }}
                style={styles.legalCheckRow}
              >
                <View
                  style={[
                    styles.legalCheckbox,
                    legalAccepted && styles.legalCheckboxChecked,
                  ]}
                >
                  {legalAccepted ? (
                    <Ionicons name="checkmark" size={15} color={COLORS.bg} />
                  ) : null}
                </View>
                <Text style={styles.legalCheckText}>
                  Confirmo que tengo <Text style={styles.emailHighlight}>+18 años</Text> y acepto la{' '}
                  <Text
                    style={styles.legalInlineLink}
                    onPress={() => router.push('/legal?tab=privacy')}
                  >
                    Política de Privacidad
                  </Text>
                  , los{' '}
                  <Text
                    style={styles.legalInlineLink}
                    onPress={() => router.push('/legal?tab=terms')}
                  >
                    Términos de Uso
                  </Text>{' '}
                  y la{' '}
                  <Text
                    style={styles.legalInlineLink}
                    onPress={() => router.push('/legal?tab=security')}
                  >
                    Política de Seguridad
                  </Text>
                  .
                </Text>
              </Pressable>

              <Pressable
                onPress={handleRequestCode}
                disabled={submitting || !legalAccepted}
                style={styles.submitWrap}
              >
                <LinearGradient
                  colors={GRADIENTS.amberBtn}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[
                    styles.primaryBtn,
                    SHADOWS.amberGlow,
                    (submitting || !legalAccepted) && styles.btnDisabled,
                  ]}
                >
                  {submitting ? (
                    <ActivityIndicator color={COLORS.bg} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Enviar código de verificación</Text>
                  )}
                </LinearGradient>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.verifyHint}>
                Introduce el código de 4 cifras que hemos enviado desde beerdexoficial@gmail.com a{' '}
                <Text style={styles.emailHighlight}>{email.trim().toLowerCase()}</Text> (revisa también spam).
              </Text>

              <View style={styles.field}>
                <Text style={styles.label}>Código de verificación (4 cifras)</Text>
                <TextInput
                  value={verificationCode}
                  onChangeText={(txt) =>
                    setVerificationCode(txt.replace(/\D/g, '').slice(0, 4))
                  }
                  placeholder="0000"
                  placeholderTextColor={COLORS.textMuted}
                  keyboardType="number-pad"
                  maxLength={4}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onSubmitEditing={handleConfirmRegister}
                  style={[styles.input, styles.codeInput]}
                />
              </View>

              <Pressable
                onPress={handleConfirmRegister}
                disabled={submitting}
                style={styles.submitWrap}
              >
                <LinearGradient
                  colors={GRADIENTS.amberBtn}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[styles.primaryBtn, SHADOWS.amberGlow, submitting && styles.btnDisabled]}
                >
                  {submitting ? (
                    <ActivityIndicator color={COLORS.bg} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Verificar y crear cuenta</Text>
                  )}
                </LinearGradient>
              </Pressable>

              <View style={styles.secondaryActions}>
                <Pressable
                  onPress={handleRequestCode}
                  disabled={submitting || cooldownSec > 0}
                  style={[
                    styles.secondaryBtn,
                    (submitting || cooldownSec > 0) && styles.btnDisabled,
                  ]}
                >
                  <Text style={styles.secondaryBtnText}>
                    {cooldownSec > 0 ? `Reenviar en ${cooldownSec}s` : 'Reenviar código'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setStep('form');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  disabled={submitting}
                  style={styles.secondaryBtn}
                >
                  <Text style={styles.secondaryBtnText}>Modificar datos / correo</Text>
                </Pressable>
              </View>
            </>
          )}
        </LinearGradient>

        <View style={styles.footerRow}>
          <Text style={styles.footerLabel}>¿Ya tienes cuenta?</Text>
          <Link href="/auth/login" asChild>
            <Pressable>
              <Text style={styles.footerLink}>Iniciar sesión</Text>
            </Pressable>
          </Link>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: COLORS.screenBg,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: SPACING.xl,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: SPACING.xl,
  },
  emblem: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: '#0B0807',
    borderWidth: 2,
    borderColor: COLORS.borderGold,
    overflow: 'hidden',
    marginBottom: SPACING.sm + 2,
  },
  emblemImg: {
    width: '100%',
    height: '100%',
  },
  brandTitle: {
    color: COLORS.amberBright,
    fontFamily: FONTS.brand,
    fontSize: 38,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  sub: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 4,
  },
  card: {
    borderRadius: RADIUS.xl + 4,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  cardTitle: {
    color: COLORS.text,
    fontFamily: FONTS.display,
    fontSize: 21,
    fontWeight: '800',
  },
  field: {
    gap: 6,
  },
  label: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    backgroundColor: 'rgba(12, 9, 8, 0.72)',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 12,
    color: COLORS.text,
    fontSize: 15,
  },
  codeInput: {
    textAlign: 'center',
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: 10,
  },
  verifyHint: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  emailHighlight: {
    color: COLORS.amberBright,
    fontWeight: '800',
  },
  submitWrap: {
    marginTop: SPACING.sm,
  },
  primaryBtn: {
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    color: COLORS.bg,
    fontFamily: FONTS.display,
    fontSize: 15.5,
    fontWeight: '900',
  },
  secondaryActions: {
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  secondaryBtn: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    marginTop: SPACING.xl,
  },
  footerLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  footerLink: {
    color: COLORS.amberBright,
    fontSize: 14,
    fontWeight: '800',
  },
  errorBox: {
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  errorText: {
    color: '#FFB4B0',
    fontSize: 13,
    fontWeight: '600',
  },
  infoBox: {
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.amber,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  infoText: {
    color: COLORS.amberBright,
    fontSize: 13,
    fontWeight: '600',
  },
  legalCheckRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    paddingVertical: 4,
  },
  legalCheckbox: {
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
  legalCheckboxChecked: {
    backgroundColor: COLORS.amber,
    borderColor: COLORS.amberBright,
  },
  legalCheckText: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  legalInlineLink: {
    color: COLORS.amberBright,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});
