// Phone notifications: ask once, get the Expo push token, save it to the account (api/me.js push_register).
// The server sends with lib/push.js. A tap opens the page the notification points to.
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from '@/lib/api';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export type PushState = 'on' | 'off' | 'denied' | 'unsupported';

export async function pushState(): Promise<PushState> {
  if (!Device.isDevice || Platform.OS === 'web') return 'unsupported';
  const { status } = await Notifications.getPermissionsAsync();
  return status === 'granted' ? 'on' : status === 'denied' ? 'denied' : 'off';
}

async function expoToken(): Promise<string | null> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return null;
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

/** Ask permission (if needed) and save this phone's token. Returns the new state. */
export async function turnOnPush(getToken: () => Promise<string | null>, { ask = true } = {}): Promise<PushState> {
  if (!Device.isDevice || Platform.OS === 'web') return 'unsupported';
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Beat the Pile', importance: Notifications.AndroidImportance.DEFAULT });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && ask) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return status === 'denied' ? 'denied' : 'off';
  const token = await expoToken();
  if (token) await api('/api/me', getToken, { body: { action: 'push_register', token, platform: Platform.OS } });
  return 'on';
}

/** On sign-out: this phone stops getting that account's notifications. */
export async function forgetPush(getToken: () => Promise<string | null>) {
  try {
    const token = await expoToken();
    if (token) await api('/api/me', getToken, { body: { action: 'push_unregister', token } });
  } catch {}
}
