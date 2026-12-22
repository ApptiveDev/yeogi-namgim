import { useFonts } from 'expo-font';
import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { useRef, useState, type ComponentPropsWithRef } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { authErrorMessage } from '@/api/auth';
import { ApiError } from '@/api/client';
import { getAuthState, signIn } from '@/auth/member-session';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { Palette, ScreenColors as C } from '@/constants/colors';
import { FontFamilies } from '@/constants/fonts';
import { validateLogin, type LoginValues } from '@/utils/auth-validation';

const LOGIN_FONTS = {
  [FontFamilies.archivoBlack]: require('../../../assets/fonts/ArchivoBlack-Regular.ttf'),
  [FontFamilies.notoSansKrRegular]: require('../../../assets/fonts/NotoSansKR-Regular.otf'),
  [FontFamilies.notoSansKrBold]: require('../../../assets/fonts/NotoSansKR-Bold.otf'),
};

type LoginFieldProps = ComponentPropsWithRef<typeof TextInput> & { label: string; error?: string };

function LoginField({ label, error, ...input }: LoginFieldProps) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={s.field}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        {...input}
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor={C.muted}
        cursorColor={C.blue}
        selectionColor={Platform.OS === 'android' ? '#DBE4FF' : C.blue}
        underlineColorAndroid="transparent"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[s.input, focused && s.focused, error && s.invalid]}
      />
      {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
    </View>
  );
}

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const compact = height - insets.top - insets.bottom < 660;
  const [fontsLoaded] = useFonts(LOGIN_FONTS);
  const passwordInput = useRef<TextInput>(null);
  const [values, setValues] = useState<LoginValues>({ email: '', password: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof LoginValues, string>>>({});
  const [message, setMessage] = useState(getAuthState().error ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);

  function update(field: keyof LoginValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setMessage('');
  }

  async function submit() {
    if (submitting.current) return;
    const nextErrors = validateLogin(values);
    setErrors(nextErrors);
    setMessage('');
    if (Object.values(nextErrors).some(Boolean)) return;
    Keyboard.dismiss();
    submitting.current = true;
    setIsSubmitting(true);
    try { await signIn(values.email, values.password); }
    catch (error) {
      setMessage(error instanceof ApiError && error.status === 401
        ? '이메일 또는 비밀번호가 올바르지 않아요.' : authErrorMessage(error));
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <View style={s.screen}>
      <Image source={require('../../../assets/images/startup-background.png')}
        style={s.map} contentFit="cover" contentPosition="top" accessible={false} />
      <ScrollView
        style={{ marginTop: insets.top }}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[s.container, s.intro, compact && s.compactIntro]} aria-hidden>
          <View>
            <Text style={[s.headline, compact && s.compactHeadline, !fontsLoaded && s.fallback]}
              maxFontSizeMultiplier={1} adjustsFontSizeToFit numberOfLines={3}>
              {'FIND\nNOTES\nNEAR YOU'}
            </Text>
            <View style={[s.stickers, compact && s.compactStickers]}>
              <Image source={require('../../../assets/images/stickers/smiley.png')} style={s.smiley} contentFit="contain" />
              <Image source={require('../../../assets/images/stickers/sparkle.png')} style={s.sparkle} contentFit="contain" />
            </View>
          </View>
        </View>

        <View style={s.sheet}>
          <View style={[s.container, s.form, compact && s.compactForm]}>
            <Text accessibilityRole="header" style={s.title}>로그인</Text>
            <LoginField
              label="이메일"
              placeholder="name@example.com"
              value={values.email}
              error={errors.email}
              onChangeText={(value) => update('email', value)}
              editable={!isSubmitting}
              keyboardType="email-address"
              autoComplete="email"
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => passwordInput.current?.focus()}
            />
            <LoginField
              ref={passwordInput}
              label="비밀번호"
              placeholder="비밀번호를 입력해 주세요"
              value={values.password}
              error={errors.password}
              onChangeText={(value) => update('password', value)}
              editable={!isSubmitting}
              secureTextEntry
              autoComplete="current-password"
              returnKeyType="done"
              onSubmitEditing={submit}
            />
            {message ? <Text accessibilityRole="alert" style={s.error}>{message}</Text> : null}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
              disabled={isSubmitting}
              onPress={submit}
              style={({ pressed }) => [s.button, (pressed || isSubmitting) && s.dimmed]}
            >
              <Text style={s.buttonText}>{isSubmitting ? '로그인 중…' : '로그인'}</Text>
              {isSubmitting ? (
                <LoadingSpinner accessibilityLabel="로그인 중" color={C.ink} />
              ) : (
                <Image source={require('../../../assets/images/note-compose/arrow.svg')} style={s.arrow} contentFit="contain" accessible={false} />
              )}
            </Pressable>
            <View style={s.signup}>
              {!isSubmitting && (
                <>
                  <Text style={s.prompt}>여기남김이 처음이신가요?</Text>
                  <Link href="/signup" push style={s.link}>회원가입</Link>
                </>
              )}
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.blue },
  map: { ...StyleSheet.absoluteFill, opacity: 0.88 },
  content: { flexGrow: 1 },
  container: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 24 },
  intro: { flexGrow: 1, justifyContent: 'center', paddingTop: 28, paddingBottom: 84 },
  compactIntro: { paddingTop: 22, paddingBottom: 22 },
  headline: {
    color: C.surface, fontFamily: FontFamilies.archivoBlack, fontSize: 44, lineHeight: 44,
    letterSpacing: -1.5, includeFontPadding: false,
  },
  compactHeadline: { fontSize: 34, lineHeight: 34 },
  fallback: { fontFamily: undefined, fontWeight: '900' },
  stickers: { position: 'absolute', top: -18, right: 0, width: 98, height: 94 },
  compactStickers: { transform: [{ scale: 0.8 }] },
  smiley: { position: 'absolute', bottom: 0, left: 0, width: 84, height: 84, transform: [{ rotate: '14deg' }] },
  sparkle: { position: 'absolute', top: 0, right: 0, width: 36, height: 36 },
  sheet: { backgroundColor: C.background, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  form: { paddingTop: 28, paddingBottom: 16, gap: 16 },
  compactForm: { paddingTop: 20, paddingBottom: 8, gap: 12 },
  title: { fontFamily: FontFamilies.notoSansKrBold, fontSize: 24, lineHeight: 34, color: C.ink, includeFontPadding: false, marginBottom: 4 },
  field: { gap: 6 },
  label: { fontFamily: FontFamilies.notoSansKrBold, fontSize: 13, lineHeight: 20, color: Palette.neutral.gray600, marginLeft: 8 },
  input: {
    minHeight: 52, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 14,
    borderWidth: 1.5, borderColor: 'transparent', backgroundColor: C.surface,
    fontFamily: FontFamilies.notoSansKrRegular, fontSize: 15, color: C.ink, includeFontPadding: false,
    boxShadow: '0px 2px 8px rgba(0, 0, 0, 0.04)',
    ...Platform.select({ web: { outlineWidth: 0 } }),
  },
  focused: { borderColor: C.blue },
  invalid: { borderColor: Palette.accent.red },
  error: { color: '#B42318', fontFamily: FontFamilies.notoSansKrRegular, fontSize: 13, lineHeight: 20, marginHorizontal: 8 },
  button: {
    marginTop: 8, minHeight: 56, borderRadius: 999, paddingVertical: 12, backgroundColor: C.lime,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  buttonText: { color: C.ink, fontFamily: FontFamilies.notoSansKrBold, fontSize: 16, lineHeight: 24, includeFontPadding: false },
  arrow: { width: 20, height: 20 },
  dimmed: { opacity: 0.65 },
  signup: { minHeight: 44, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 8 },
  prompt: { fontFamily: FontFamilies.notoSansKrRegular, fontSize: 13, lineHeight: 20, color: Palette.neutral.gray600 },
  link: { fontFamily: FontFamilies.notoSansKrBold, fontSize: 13, lineHeight: 20, color: C.blue, paddingVertical: 12 },
});
