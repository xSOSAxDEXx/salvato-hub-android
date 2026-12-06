import * as Device from 'expo-device';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { checkHubUrl, normalizePairCode } from '@/core/hubUrl';
import { clearedPairingData } from '@/core/pairing';
import { primeFromFix } from '@/geo/handle';
import { HubError, pair, unpair } from '@/hub/api';
import { disconnectLocally, flushOutbox, syncPlaces } from '@/hub/sync';
import { getToken, setToken } from '@/hub/token';
import { useApp } from '@/store/app';
import { Body, Button, Card, Field, Screen } from '@/ui/kit';

export default function Connect() {
  const connection = useApp((s) => s.connection);
  const [url, setUrl] = useState(connection?.hubUrl ?? '');
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState(
    connection?.deviceName ?? Device.modelName ?? 'Android phone',
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    setProblem(null);
    const u = checkHubUrl(url);
    if (!u.ok) return setProblem(u.problem);
    const c = normalizePairCode(code);
    if (!c) return setProblem('The pairing code is 8 letters and numbers.');
    const name = deviceName.trim().slice(0, 40) || 'Android phone';
    setBusy(true);
    try {
      const r = await pair(u.url, c, name); // checked: id, token and name (cleanPairReply)
      await setToken(r.token);
      // Every pairing gets a new device id, maybe for someone else: nothing queued, no last fix and
      // no "inside" from before it goes to the new pairing, and its alerts start fresh (core/pairing.ts).
      useApp.getState().patch({
        ...clearedPairingData(),
        connection: { hubUrl: u.url, deviceId: r.deviceId, person: r.person, deviceName: name },
        lastError: null,
      });
      // Where are we now? (without announcing it), so the first departure still counts.
      if (useApp.getState().tracking) void primeFromFix();
      void syncPlaces().then(() => flushOutbox(true));
      router.back();
    } catch (e) {
      setProblem(e instanceof HubError ? e.message : 'Pairing failed.');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () =>
    Alert.alert(
      'Disconnect from the hub?',
      'The hub forgets this phone. You can pair again later.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            const token = await getToken().catch(() => null);
            let forgot = true;
            if (connection && token)
              forgot = await unpair(connection.hubUrl, token).then(
                () => true,
                // 401: the hub already forgot it. Anything else (offline, hub down): it is still listed there.
                (e) => e instanceof HubError && e.revoked,
              );
            await disconnectLocally();
            if (!forgot)
              Alert.alert(
                'Disconnected on this phone',
                "The hub couldn't be reached, so it still lists this phone. Remove it on the hub: Settings → Family location → Devices.",
              );
            router.back();
          },
        },
      ],
    );

  if (connection) {
    return (
      <Screen>
        <Card title="Connected">
          <Body>
            {connection.person} · {connection.deviceName}
          </Body>
          <Body muted>{connection.hubUrl}</Body>
        </Card>
        <Button label="Disconnect" kind="danger" onPress={disconnect} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Body>
        On the hub, open Settings → Devices → Pair a phone. It shows the address and a code that
        works once, for 10 minutes. Tailscale must be on on this phone.
      </Body>
      <Field
        label="Hub address"
        value={url}
        onChangeText={setUrl}
        placeholder="salvato-hub.your-tailnet.ts.net"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />
      <Field
        label="Pairing code"
        value={code}
        onChangeText={setCode}
        placeholder="AB12-CD34"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={9}
      />
      <Field
        label="This phone's name"
        value={deviceName}
        onChangeText={setDeviceName}
        maxLength={40}
      />
      {problem ? <Body tone="danger">{problem}</Body> : null}
      <Button label="Connect" busy={busy} onPress={() => void connect()} />
    </Screen>
  );
}
