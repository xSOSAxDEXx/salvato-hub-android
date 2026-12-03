// The app's first code. The arrive-and-leave task is defined here, before
// Expo Router starts: when Android wakes the app in the background (app
// closed), no screen loads, so a task defined in a screen would never be
// found and the arrival or departure would be dropped.
import './src/geo/task';
import 'expo-router/entry';
