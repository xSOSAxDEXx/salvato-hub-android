import Feather from '@expo/vector-icons/Feather';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { ActivityIndicator, BackHandler, Linking, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import type {
  WebViewHttpErrorEvent,
  WebViewNavigation,
} from 'react-native-webview/lib/WebViewTypes';

import { openTarget, type OpenTarget } from '@/core/notices';
import { useApp } from '@/store/app';
import { Body, Button, Card, Screen, useColors } from '@/ui/kit';

/**
 * The app opens straight into the full hub (Today, House, Calendar, Bills,
 * Money, Photos, Chat…), the same pages the family uses in a browser, served
 * by the hub on the OptiPlex. Location runs in the background; its settings
 * are one tap away (the pin in the header; the bell opens notifications).
 *
 * The page signs in the hub's own way (approved device + PIN). This app's
 * location token is never given to it. Links that leave the hub open in the
 * phone's browser.
 */
export default function Home() {
  const hubUrl = useApp((s) => s.connection?.hubUrl);
  // `open=notify` (the Notifications screen's "Choose alerts") shows the hub's Settings → Notifications;
  // a tapped alert opens its page (`chat`, `bills`…). Only whitelisted values (core/notices.ts OPEN_TARGETS).
  const { open } = useLocalSearchParams<{ open?: string }>();
  return hubUrl ? <HubView hubUrl={hubUrl} open={openTarget(open)} /> : <Welcome />;
}

/** Line icons (Feather), matching the hub's own icon style. */
function HeaderIcon({
  label,
  icon,
  to,
}: {
  label: string;
  icon: 'bell' | 'map-pin';
  to: '/location' | '/notifications';
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push(to)}
      hitSlop={8}
      style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Feather name={icon} size={22} color={c.text} />
    </Pressable>
  );
}

function LocationButton() {
  return (
    <View style={{ flexDirection: 'row' }}>
      <HeaderIcon label="Notifications" icon="bell" to="/notifications" />
      <HeaderIcon label="Location and places" icon="map-pin" to="/location" />
    </View>
  );
}

type Web = { goBack(): void; reload(): void; injectJavaScript(js: string): void };

function HubView({ hubUrl, open }: { hubUrl: string; open: OpenTarget | null }) {
  const c = useColors();
  // A plain callback ref: a typed ref would make TypeScript infer the WebView's
  // props generic from it and reject every prop.
  const web = useRef<Web | null>(null);
  const canGoBack = useRef(false);
  const [failed, setFailed] = useState(false);
  // Bumped to rebuild the WebView from scratch (after Android kills its renderer).
  const [generation, setGeneration] = useState(0);
  const origin = new URL(hubUrl).origin;
  // The first page load can carry the link; later requests go to the page already open.
  const [startUrl] = useState(() => {
    if (!open) return hubUrl;
    const u = new URL(hubUrl);
    u.hash = open;
    return u.toString(); // https://hub/#notify: same origin, so the page itself opens it
  });
  useEffect(() => {
    if (!open) return;
    web.current?.injectJavaScript(`location.hash = ${JSON.stringify(open)}; true;`);
    router.setParams({ open: undefined });
  }, [open]);

  // Android back button: back within the hub first, then leave the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack.current) {
        web.current?.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, []);

  const allow = useCallback(
    (req: WebViewNavigation) => {
      if (req.url === origin || req.url.startsWith(`${origin}/`)) return true;
      if (/^https?:\/\//i.test(req.url)) void Linking.openURL(req.url);
      return false;
    },
    [origin],
  );

  return (
    // The bottom inset is applied here: the hub's own tab bar then sits above Android's navigation bar.
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ title: 'Salvato Hub', headerRight: () => <LocationButton /> }} />
      {failed ? (
        <Screen>
          <Card title="Can't reach the hub">
            <Body>
              Check that Tailscale is on (the key icon in the status bar) and the OptiPlex is awake.
            </Body>
            <Body muted>{hubUrl}</Body>
            <Button
              label="Try again"
              onPress={() => {
                setFailed(false);
                if (web.current) web.current.reload();
                else setGeneration((g) => g + 1);
              }}
            />
          </Card>
        </Screen>
      ) : null}
      <WebView
        key={generation}
        ref={(r: unknown): void => {
          web.current = r as Web | null;
        }}
        style={[failed ? hidden : full, { backgroundColor: c.background }]}
        source={{ uri: startUrl }}
        originWhitelist={[origin]}
        onShouldStartLoadWithRequest={allow}
        onNavigationStateChange={(s: WebViewNavigation): void => {
          canGoBack.current = s.canGoBack;
        }}
        onError={(): void => setFailed(true)}
        // Android can kill the page's renderer to free memory (or it crashes).
        // Without this handler that takes the whole app down; with it we show
        // the "can't reach" card and build a fresh WebView.
        onRenderProcessGone={(): void => {
          web.current = null;
          setFailed(true);
          setGeneration((g) => g + 1);
        }}
        onContentProcessDidTerminate={(): void => web.current?.reload()}
        onHttpError={(e: WebViewHttpErrorEvent): void => {
          if (e.nativeEvent.statusCode >= 500) setFailed(true);
        }}
        setSupportMultipleWindows={false}
        allowFileAccess={false}
        mixedContentMode="never"
        domStorageEnabled
        sharedCookiesEnabled
        thirdPartyCookiesEnabled={false}
        geolocationEnabled
        pullToRefreshEnabled
        // No white flash: the WebView is painted the hub's background colour and a native
        // spinner shows until the first page has drawn.
        containerStyle={{ backgroundColor: c.background }}
        startInLoadingState
        renderLoading={(): ReactElement => (
          <View style={[loading, { backgroundColor: c.background }]}>
            <ActivityIndicator size="large" color={c.accent} accessibilityLabel="Loading the hub" />
          </View>
        )}
        overScrollMode="content"
        nestedScrollEnabled={false}
      />
    </SafeAreaView>
  );
}

const full = { flex: 1 } as const;
const hidden = { flex: 0, height: 0 } as const;
const loading = {
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  alignItems: 'center',
  justifyContent: 'center',
} as const;

function Welcome() {
  return (
    <Screen title="Salvato Hub">
      <Stack.Screen options={{ title: 'Salvato Hub', headerRight: () => <LocationButton /> }} />
      <Body>
        The family hub on your phone: Today, the house, calendar, bills, money, photos and chat,
        plus arrive/leave pings and your last known location.
      </Body>
      <Card title="Before you connect">
        <Body>1. Install Tailscale on this phone and sign in to the family account.</Body>
        <Body>2. On the hub: Settings → Family location → Pair a phone.</Body>
      </Card>
      <Button label="Connect to the hub" onPress={() => router.push('/connect')} />
      <Button label="Location and places" kind="plain" onPress={() => router.push('/location')} />
    </Screen>
  );
}
