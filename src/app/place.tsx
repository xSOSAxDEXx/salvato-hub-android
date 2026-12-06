import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';

import { locateProblemText } from '@/core/locate';
import {
  clampRadius,
  DEFAULT_RADIUS_M,
  newId,
  parseCoordinates,
  placeProblem,
  RADIUS_CHOICES,
} from '@/core/places';
import { currentFix } from '@/geo/native';
import { syncPlaces } from '@/hub/sync';
import { useApp } from '@/store/app';
import { Body, Button, Field, Screen, Segmented, useColors } from '@/ui/kit';

export default function PlaceEditor() {
  const c = useColors();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useApp((s) => s.places.find((p) => p.id === id && !p.deleted));
  const [name, setName] = useState(existing?.name ?? '');
  const [coords, setCoords] = useState(
    existing ? `${existing.latitude}, ${existing.longitude}` : '',
  );
  const [radius, setRadius] = useState(existing?.radiusMeters ?? DEFAULT_RADIUS_M);
  const [problem, setProblem] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  const fillFromHere = async () => {
    setLocating(true);
    setProblem(null);
    try {
      const fix = await currentFix();
      setCoords(`${fix.latitude.toFixed(6)}, ${fix.longitude.toFixed(6)}`);
      if (fix.accuracy && fix.accuracy > 50)
        setProblem(
          `GPS is only good to ±${Math.round(fix.accuracy)} m here; step outside for better.`,
        );
    } catch (e) {
      setProblem(locateProblemText(e).text);
    } finally {
      setLocating(false);
    }
  };

  const save = () => {
    const at = parseCoordinates(coords);
    if (!at) {
      setProblem('Paste coordinates like 40.01234, -100.02345.');
      return;
    }
    const draft = { name: name.trim(), ...at, radiusMeters: clampRadius(radius) };
    const s = useApp.getState();
    const why = placeProblem(draft, s.places, existing?.id);
    if (why) {
      setProblem(why);
      return;
    }
    const place = { ...draft, id: existing?.id ?? newId(), updatedAt: Date.now() };
    s.update((st) => ({
      places: [...st.places.filter((p) => p.id !== place.id), place],
    }));
    void syncPlaces();
    router.back();
  };

  const remove = () => {
    if (!existing) return;
    Alert.alert(
      `Remove ${existing.name}?`,
      'Arriving and leaving here will no longer ping the hub.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            useApp.getState().update((st) => ({
              places: st.places.map((p) =>
                p.id === existing.id ? { ...p, deleted: true, updatedAt: Date.now() } : p,
              ),
            }));
            void syncPlaces();
            router.back();
          },
        },
      ],
    );
  };

  return (
    <Screen title={existing ? `Edit ${existing.name}` : 'New place'}>
      <Field label="Name" value={name} onChangeText={setName} placeholder="Home" maxLength={40} />
      <Field
        label="Coordinates"
        value={coords}
        onChangeText={setCoords}
        placeholder="40.01234, -100.02345"
        autoCapitalize="none"
        autoCorrect={false}
        hint="Paste from Google Maps, or use where you are now."
      />
      <Button
        label="Use where I am now"
        kind="plain"
        busy={locating}
        onPress={() => void fillFromHere()}
      />
      <Text style={{ fontSize: 14, fontWeight: '600', color: c.text }}>Radius</Text>
      <Segmented
        label="Radius"
        options={RADIUS_CHOICES.map((r) => ({ value: r as number, label: `${r} m` }))}
        value={radius}
        onChange={setRadius}
      />
      <Body muted>
        150 m suits a house. Use 250 m or more for a big workplace or parking lot: Android can be
        late to notice small circles.
      </Body>
      {problem ? <Body tone="danger">{problem}</Body> : null}
      <Button label="Save" onPress={save} />
      {existing ? <Button label="Remove place" kind="danger" onPress={remove} /> : null}
    </Screen>
  );
}
