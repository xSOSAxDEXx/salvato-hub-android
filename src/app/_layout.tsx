import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useGeofencing } from '@/geo/useGeofencing';
import { useNotices, useNotificationTaps } from '@/notify/useNotices';
import { Body, Button, Card, Screen, useColors } from '@/ui/kit';

export default function RootLayout() {
  const c = useColors();
  const dark = useColorScheme() === 'dark';
  useGeofencing();
  useNotices();
  useNotificationTaps();
  return (
    <SafeAreaProvider>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.surface },
          headerTintColor: c.text,
          contentStyle: { backgroundColor: c.background },
        }}>
        <Stack.Screen name="index" options={{ title: 'Salvato Hub' }} />
        <Stack.Screen name="location" options={{ title: 'Location and places' }} />
        <Stack.Screen name="places" options={{ title: 'Places' }} />
        <Stack.Screen name="place" options={{ title: 'Place', presentation: 'modal' }} />
        <Stack.Screen name="connect" options={{ title: 'Connect to the hub' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      </Stack>
    </SafeAreaProvider>
  );
}

/**
 * If any screen throws while drawing, show this instead of closing the app.
 * Expo Router uses it for every route under this layout.
 */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <SafeAreaProvider>
      <Screen title="Something went wrong">
        <Card title="This screen couldn't be shown">
          <Body>Your places and anything waiting to send are safe on this phone.</Body>
          <Button label="Try again" onPress={() => void retry()} />
        </Card>
      </Screen>
    </SafeAreaProvider>
  );
}
