import { isClerkAPIResponseError, useSignIn } from '@clerk/clerk-expo';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { C, R, Space } from '@/constants/theme';

// Same accounts as beatthepile.com: Clerk emails a 6-digit code (no passwords in the app).
export default function SignIn() {
  const { signIn, setActive, isLoaded } = useSignIn();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const say = (e: unknown) => {
    if (isClerkAPIResponseError(e)) {
      const c = e.errors[0]?.code;
      if (c === 'form_identifier_not_found') return setError('No account with that email yet. Sign up on beatthepile.com first, then come back.');
      return setError(e.errors[0]?.longMessage || e.errors[0]?.message || 'Something went wrong.');
    }
    setError("Couldn't reach sign-in. Check your connection.");
  };

  const sendCode = async () => {
    if (!isLoaded || !email.trim()) return;
    setBusy(true); setError('');
    try {
      const si = await signIn.create({ identifier: email.trim() });
      const factor = si.supportedFirstFactors?.find((f) => f.strategy === 'email_code');
      if (!factor || !('emailAddressId' in factor)) { setError('This account signs in another way. Use beatthepile.com for now.'); return; }
      await signIn.prepareFirstFactor({ strategy: 'email_code', emailAddressId: factor.emailAddressId });
      setStep('code');
    } catch (e) { say(e); } finally { setBusy(false); }
  };

  const checkCode = async () => {
    if (!isLoaded || code.trim().length < 6) return;
    setBusy(true); setError('');
    try {
      const r = await signIn.attemptFirstFactor({ strategy: 'email_code', code: code.trim() });
      if (r.status === 'complete') await setActive({ session: r.createdSessionId });
      else setError('One more step is needed. Finish signing in on beatthepile.com for now.');
    } catch (e) { say(e); } finally { setBusy(false); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.navy }}>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.wrap}>
          <View style={{ gap: Space.s }}>
            <Text style={s.brand}>Beat the Pile</Text>
            <Text style={s.lead}>Internships and first jobs, straight from each company's own job board.</Text>
          </View>

          <View style={s.card}>
            {step === 'email' ? (
              <>
                <Text style={s.label}>Your email</Text>
                <TextInput style={s.input} value={email} onChangeText={setEmail} placeholder="you@school.edu" placeholderTextColor={C.muted}
                  autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress" returnKeyType="go" onSubmitEditing={sendCode} />
                <Btn label="Email me a code" onPress={sendCode} busy={busy} />
              </>
            ) : (
              <>
                <Text style={s.label}>Code sent to {email.trim()}</Text>
                <TextInput style={[s.input, s.code]} value={code} onChangeText={setCode} placeholder="123456" placeholderTextColor={C.muted}
                  keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6} onSubmitEditing={checkCode} />
                <Btn label="Sign in" onPress={checkCode} busy={busy} />
                <Text style={s.small}>Not there? Check spam, or <Text style={s.link} onPress={() => { setStep('email'); setCode(''); }}>use another email</Text>.</Text>
              </>
            )}
            {!!error && <Text style={s.error}>{error}</Text>}
          </View>
          <Text style={s.foot}>Same account as the website. Students are never charged.</Text>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

function Btn({ label, onPress, busy }: { label: string; onPress: () => void; busy: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={busy} style={({ pressed }) => [s.btn, pressed && { opacity: 0.85 }]}>
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>{label}</Text>}
    </Pressable>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, padding: Space.l, justifyContent: 'center', gap: Space.l },
  brand: { color: C.lime, fontSize: 32, fontWeight: '700' },
  lead: { color: '#fff', fontSize: 17, lineHeight: 24 },
  card: { backgroundColor: C.card, borderRadius: R, padding: Space.m, gap: Space.s },
  label: { color: C.text, fontSize: 15, fontWeight: '600' },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 12, fontSize: 17, color: C.text },
  code: { fontSize: 24, letterSpacing: 6, fontVariant: ['tabular-nums'] },
  btn: { backgroundColor: C.limeDark, borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: Space.xs },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  small: { color: C.muted, fontSize: 14 },
  link: { color: C.limeDark, fontWeight: '600' },
  error: { color: C.danger, fontSize: 14 },
  foot: { color: '#C9CFDB', fontSize: 13, textAlign: 'center' },
});
