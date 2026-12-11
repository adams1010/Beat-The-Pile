import { useAuth } from '@clerk/clerk-expo';
import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { C, R, Space } from '@/constants/theme';
import { pushState, turnOnPush, type PushState } from '@/lib/push';

const COPY: Record<PushState, string> = {
  off: 'Get a buzz when something needs you, instead of another email.',
  on: 'Notifications are on for this phone.',
  denied: 'Notifications are off in your phone settings.',
  unsupported: 'Notifications need a real phone (not a simulator or the web).',
};

export function PushCard() {
  const { getToken } = useAuth();
  const [state, setState] = useState<PushState | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    pushState().then(async (s) => {
      setState(s);
      if (s === 'on') turnOnPush(getToken, { ask: false }).catch(() => {});   // keep the token fresh on this account
    });
  }, [getToken]);
  if (!state) return null;

  const turnOn = async () => {
    setError('');
    try { setState(await turnOnPush(getToken)); } catch { setError("Couldn't save. Try again in a minute."); }
  };

  return (
    <View style={s.card}>
      <Text style={s.title}>Notifications</Text>
      <Text style={s.body}>{COPY[state]}</Text>
      {state === 'off' && <Btn label="Turn on" onPress={turnOn} />}
      {state === 'denied' && <Btn label="Open settings" onPress={() => Linking.openSettings()} />}
      {!!error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}

function Btn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.btn, pressed && { opacity: 0.85 }]}>
      <Text style={s.btnText}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: C.navy, borderRadius: R, padding: Space.m, gap: Space.s },
  title: { color: C.lime, fontSize: 17, fontWeight: '700' },
  body: { color: '#fff', fontSize: 15, lineHeight: 21 },
  btn: { alignSelf: 'flex-start', backgroundColor: C.lime, borderRadius: 8, paddingHorizontal: 18, paddingVertical: 10, marginTop: Space.xs },
  btnText: { color: C.navy, fontSize: 15, fontWeight: '600' },
  error: { color: '#FFB4AB', fontSize: 14 },
});
