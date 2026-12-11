import { useUser } from '@clerk/clerk-expo';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PushCard } from '@/components/push-card';
import { API_BASE, C, R, Space } from '@/constants/theme';
import { roleOf, type Role } from '@/lib/role';

// First shell: real screens come after Adam OKs the v1 plan. Until then each role gets its main pages, opened in-app.
const LINKS: Record<Role, { label: string; path: string }[]> = {
  student: [{ label: 'Jobs', path: '/jobs/' }, { label: 'Career Fair Mode', path: '/fair/' }, { label: 'My Season', path: '/season/' }, { label: 'Orbit', path: '/orbit/' }],
  employer: [{ label: 'Business home', path: '/business/home/' }, { label: 'Fair leads', path: '/business/leads/' }],
  specialist: [{ label: 'Career specialist hub', path: '/advisors/' }],
};

export const open = (path: string) => WebBrowser.openBrowserAsync(API_BASE + path, { toolbarColor: C.navy, controlsColor: C.lime });

export default function Home() {
  const { user } = useUser();
  const role = roleOf(user?.unsafeMetadata);
  const { open: fromPush } = useLocalSearchParams<{ open?: string }>();
  useEffect(() => { if (fromPush && fromPush.startsWith('/')) open(fromPush); }, [fromPush]);

  return (
    <ScrollView style={{ backgroundColor: C.page }} contentContainerStyle={s.wrap} contentInsetAdjustmentBehavior="automatic">
      <Text style={s.h1}>Hi{user?.firstName ? `, ${user.firstName}` : ''}</Text>
      <PushCard />
      <View style={s.card}>
        {LINKS[role].map((l, i) => (
          <Pressable key={l.path} onPress={() => open(l.path)} style={({ pressed }) => [s.row, i > 0 && s.rowLine, pressed && { backgroundColor: C.page }]}>
            <Text style={s.rowText}>{l.label}</Text>
            <Text style={s.chev}>›</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wrap: { padding: Space.m, gap: Space.m },
  h1: { fontSize: 30, fontWeight: '700', color: C.text, marginTop: Space.s },
  card: { backgroundColor: C.card, borderRadius: R, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Space.m, paddingVertical: 15 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  rowText: { flex: 1, minWidth: 0, fontSize: 17, color: C.text },
  chev: { fontSize: 22, color: C.muted },
});
