import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { distanceMeters, distanceText } from '@/core/places';
import { livePlaces, useApp } from '@/store/app';
import { Body, Button, Card, Screen, useColors } from '@/ui/kit';

export default function Places() {
  const c = useColors();
  const all = useApp((s) => s.places);
  const places = livePlaces(all);
  const lastFix = useApp((s) => s.lastFix);
  const inside = useApp((s) => s.geo.inside);
  const synced = useApp((s) => s.placesSyncedAt);
  const connected = useApp((s) => !!s.connection);

  return (
    <Screen>
      <Body muted>
        Each place is a circle. Arriving or leaving one pings the hub. Coordinates can be pasted
        from Google Maps (long-press a spot, then tap the numbers to copy them).
      </Body>
      {places.length ? (
        <Card>
          {places.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${p.name}`}
              onPress={() => router.push({ pathname: '/place', params: { id: p.id } })}
              style={({ pressed }) => ({
                minHeight: 56,
                paddingVertical: 8,
                borderBottomWidth: 1,
                borderBottomColor: c.border,
                opacity: pressed ? 0.7 : 1,
              })}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: c.text }}>
                  {p.name}
                  {inside[p.id] != null ? '  · here' : ''}
                </Text>
                <Text style={{ fontSize: 14, color: c.muted }}>{p.radiusMeters} m</Text>
              </View>
              <Text style={{ fontSize: 13, color: c.muted }}>
                {p.latitude.toFixed(5)}, {p.longitude.toFixed(5)}
                {lastFix ? ` · ${distanceText(distanceMeters(lastFix, p))} away` : ''}
              </Text>
            </Pressable>
          ))}
        </Card>
      ) : (
        <Body>No places yet. Add Home first.</Body>
      )}
      <Button label="Add a place" onPress={() => router.push('/place')} />
      {connected ? (
        <Body muted>
          Shared with the hub{synced ? '' : ' once it answers'}, so the family list and OwnTracks
          get the same places.
        </Body>
      ) : null}
    </Screen>
  );
}
