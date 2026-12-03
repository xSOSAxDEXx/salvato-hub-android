import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useGeofencing } from '@/geo/useGeofencing';
import { useColors } from '@/ui/kit';

export default function RootLayout() {
  const c = useColors();
  const dark = useColorScheme() === 'dark';
  useGeofencing();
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
      </Stack>
    </SafeAreaProvider>
  );
}
