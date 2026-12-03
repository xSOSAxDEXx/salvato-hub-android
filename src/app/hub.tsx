import { Linking } from 'react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';

import { useApp } from '@/store/app';
import { Body, Screen } from '@/ui/kit';

/**
 * The full hub, inside the app. It signs in the hub's own way (approved
 * device + PIN); this app's location token is never given to the page.
 * Links that leave the hub open in the browser instead.
 */
export default function Hub() {
  const hubUrl = useApp((s) => s.connection?.hubUrl);
  if (!hubUrl) {
    return (
      <Screen>
        <Body>Connect to the hub first.</Body>
      </Screen>
    );
  }
  const origin = new URL(hubUrl).origin;
  const allow = (req: WebViewNavigation) => {
    if (req.url.startsWith(`${origin}/`) || req.url === origin) return true;
    if (/^https?:\/\//i.test(req.url)) void Linking.openURL(req.url);
    return false;
  };
  return (
    <WebView
      source={{ uri: hubUrl }}
      originWhitelist={[origin]}
      onShouldStartLoadWithRequest={allow}
      setSupportMultipleWindows={false}
      allowFileAccess={false}
      mixedContentMode="never"
      domStorageEnabled
      sharedCookiesEnabled
      pullToRefreshEnabled
    />
  );
}
