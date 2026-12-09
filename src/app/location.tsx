import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Switch, Text, View } from 'react-native';

import { registeredCount } from '@/core/geofence';
import { locateProblemText } from '@/core/locate';
import { distanceMeters, distanceText } from '@/core/places';
import { primeFromFix, shareHere } from '@/geo/handle';
import { getLocationAccess, requestLocationAccess, type LocationAccess } from '@/geo/native';
import { flushOutbox } from '@/hub/sync';
import { livePlaces, useApp } from '@/store/app';
import { HealthCard } from '@/ui/HealthCard';
import { Body, Button, Card, Row, Screen, useColors, whenText } from '@/ui/kit';

export default function Location() {
  const c = useColors();
  const connection = useApp((s) => s.connection);
  const tracking = useApp((s) => s.tracking);
  const places = useApp((s) => s.places);
  const inside = useApp((s) => s.geo.inside);
  const lastFix = useApp((s) => s.lastFix);
  const outbox = useApp((s) => s.outbox.length);
  const lastSentAt = useApp((s) => s.lastSentAt);
  const lastError = useApp((s) => s.lastError);
  const registered = useApp((s) => registeredCount(s.geoReg, s.geoLostAt) > 0);
  const live = livePlaces(places);

  const [access, setAccess] = useState<LocationAccess | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [needSettings, setNeedSettings] = useState(false);

  const refreshAccess = useCallback(() => {
    getLocationAccess().then(setAccess, () => setAccess('undetermined'));
  }, []);
  useEffect(() => {
    refreshAccess();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refreshAccess());
    return () => sub.remove();
  }, [refreshAccess]);

  const toggle = async (on: boolean) => {
    if (!on) {
      useApp.getState().patch({ tracking: false });
      return;
    }
    const a =
      access === 'always'
        ? access
        : await requestLocationAccess().catch((): LocationAccess => 'undetermined');
    setAccess(a);
    if (a !== 'always') {
      setNote('Arrive and leave needs location "Allow all the time". Open settings to change it.');
      return;
    }
    setNote(null);
    useApp.getState().patch({ tracking: true });
    void primeFromFix();
  };

  const share = async () => {
    setBusy('share');
    setNote(null);
    setNeedSettings(false);
    try {
      await shareHere();
      setNote(connection ? 'Location shared.' : 'Saved here; it will send once connected.');
      refreshAccess();
    } catch (e) {
      const why = locateProblemText(e);
      setNote(why.text);
      setNeedSettings(why.settings);
    } finally {
      setBusy(null);
    }
  };

  const here = live.filter((p) => inside[p.id] != null).map((p) => p.name);
  const nearest = lastFix
    ? live.map((p) => ({ p, d: distanceMeters(lastFix, p) })).sort((a, b) => a.d - b.d)[0]
    : null;

  return (
    <Screen>
      <Card title="Hub">
        {connection ? (
          <>
            <Body>
              Connected as <Text style={{ fontWeight: '700' }}>{connection.person}</Text> (
              {connection.deviceName})
            </Body>
            <Body muted>
              {outbox ? `${outbox} waiting to send. ` : 'Nothing waiting. '}Last sent{' '}
              {whenText(lastSentAt)}.
            </Body>
          </>
        ) : (
          <Body muted>
            Not connected. Places and arrive/leave still work here; pings wait until you connect.
          </Body>
        )}
        {lastError ? <Body tone="danger">{lastError}</Body> : null}
        <Row>
          {connection ? (
            <>
              <Button label="Open the hub" onPress={() => router.navigate('/')} />
              {outbox ? (
                <Button
                  label="Send now"
                  kind="plain"
                  busy={busy === 'send'}
                  onPress={() => {
                    setBusy('send');
                    flushOutbox(true).finally(() => setBusy(null));
                  }}
                />
              ) : null}
            </>
          ) : null}
          <Button
            label={connection ? 'Connection' : 'Connect'}
            kind={connection ? 'plain' : 'primary'}
            onPress={() => router.push('/connect')}
          />
        </Row>
      </Card>

      <Card title="Arrive and leave">
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}>
          <Text style={{ flex: 1, fontSize: 16, color: c.text }}>
            Ping the hub when I arrive or leave a place
          </Text>
          <Switch
            accessibilityLabel="Ping the hub when I arrive or leave a place"
            value={tracking}
            onValueChange={(v) => void toggle(v)}
            trackColor={{ true: c.accent, false: c.border }}
          />
        </View>
        {tracking && !live.length ? <Body muted>Add a place to start.</Body> : null}
        {tracking && live.length && !registered ? (
          <Body tone="danger">Android is not watching the places. See Location health below.</Body>
        ) : null}
        {tracking && registered ? (
          <Body muted>
            Watching {live.length} place{live.length === 1 ? '' : 's'}.{' '}
            {here.length ? `At ${here.join(', ')}.` : 'Not at any of them.'}
          </Body>
        ) : null}
        {access && access !== 'always' ? (
          <Button
            label="Open location settings"
            kind="plain"
            onPress={() => Linking.openSettings()}
          />
        ) : null}
        <Button
          label={`Places (${live.length})`}
          kind="plain"
          onPress={() => router.push('/places')}
        />
      </Card>

      <HealthCard />

      <Card title="Last known location">
        {lastFix ? (
          <>
            <Body>
              {lastFix.latitude.toFixed(5)}, {lastFix.longitude.toFixed(5)}
              {lastFix.accuracy ? ` (±${Math.round(lastFix.accuracy)} m)` : ''}
            </Body>
            <Body muted>
              {whenText(lastFix.at)}
              {nearest ? ` · ${distanceText(nearest.d)} from ${nearest.p.name}` : ''}
            </Body>
          </>
        ) : (
          <Body muted>None yet.</Body>
        )}
        <Button
          label="Share my location now"
          busy={busy === 'share'}
          onPress={() => void share()}
        />
      </Card>

      {note ? <Body muted>{note}</Body> : null}
      {needSettings ? (
        <Button label="Open app settings" kind="plain" onPress={() => Linking.openSettings()} />
      ) : null}
      <Body muted>
        Only your latest location is kept on this phone. The hub keeps your last known location and
        your arrive/leave times; nothing is sent anywhere else.
      </Body>
    </Screen>
  );
}
