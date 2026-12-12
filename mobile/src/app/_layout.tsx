import { ClerkLoaded, ClerkProvider, useAuth } from '@clerk/clerk-expo';
import { tokenCache } from '@clerk/clerk-expo/token-cache';
import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { C, R } from '@/constants/theme';
import { loadClerkKey } from '@/lib/api';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [key, setKey] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => { setFailed(false); loadClerkKey().then(setKey).catch(() => setFailed(true)); };
  useEffect(load, []);
  useEffect(() => { if (key || failed) SplashScreen.hideAsync(); }, [key, failed]);

  if (failed) {
    return (
      <View style={{ flex: 1, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}>
        <Text style={{ color: '#fff', fontSize: 17, textAlign: 'center' }}>Couldn't reach Beat the Pile. Check your connection.</Text>
        <Pressable onPress={load} style={{ backgroundColor: C.lime, borderRadius: R, paddingHorizontal: 20, paddingVertical: 12 }}>
          <Text style={{ color: C.navy, fontWeight: '600' }}>Try again</Text>
        </Pressable>
      </View>
    );
  }
  if (!key) return <View style={{ flex: 1, backgroundColor: C.navy }} />;

  return (
    <ClerkProvider publishableKey={key} tokenCache={tokenCache}>
      <ClerkLoaded>
        <StatusBar style="dark" />
        <Routes />
      </ClerkLoaded>
    </ClerkProvider>
  );
}

function Routes() {
  const { isSignedIn } = useAuth();
  useNotificationTaps();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.page } }}>
      <Stack.Protected guard={!!isSignedIn}>
        <Stack.Screen name="(tabs)" />
      </Stack.Protected>
      <Stack.Protected guard={!isSignedIn}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

/** A tapped notification carries data.url (a path on beatthepile.com). For now every tap lands on Home with that link. */
function useNotificationTaps() {
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const url = last?.notification.request.content.data?.url;
    if (typeof url === 'string' && url.startsWith('/')) router.navigate({ pathname: '/', params: { open: url } });
  }, [last]);
}
