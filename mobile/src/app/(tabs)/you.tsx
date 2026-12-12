import { useAuth, useUser } from '@clerk/clerk-expo';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PushCard } from '@/components/push-card';
import { C, R, Space } from '@/constants/theme';
import { forgetPush } from '@/lib/push';
import { roleOf, ROLE_LABEL } from '@/lib/role';

export default function You() {
  const { user } = useUser();
  const { signOut, getToken } = useAuth();
  const out = async () => { await forgetPush(getToken); await signOut(); };

  return (
    <ScrollView style={{ backgroundColor: C.page }} contentContainerStyle={s.wrap} contentInsetAdjustmentBehavior="automatic">
      <Text style={s.h1}>You</Text>
      <View style={s.card}>
        <Text style={s.name}>{user?.fullName || 'Your account'}</Text>
        <Text style={s.muted}>{user?.primaryEmailAddress?.emailAddress}</Text>
        <Text style={s.muted}>{ROLE_LABEL[roleOf(user?.unsafeMetadata)]}</Text>
      </View>
      <PushCard />
      <Pressable onPress={out} style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}>
        <Text style={s.danger}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wrap: { padding: Space.m, gap: Space.m },
  h1: { fontSize: 30, fontWeight: '700', color: C.text, marginTop: Space.s },
  card: { backgroundColor: C.card, borderRadius: R, padding: Space.m, gap: 4 },
  name: { fontSize: 17, fontWeight: '600', color: C.text },
  muted: { fontSize: 15, color: C.muted },
  danger: { fontSize: 17, color: C.danger, fontWeight: '600' },
});
