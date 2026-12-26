import { useEffect, useState } from 'react';
import { Alert, DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import HomeScreen from './HomeScreen';
import TripScreen from './TripScreen';

const { Tracking } = NativeModules;
const SERVER = 'wss://blend-anything-merge-hint.trycloudflare.com';
const MY_ID = Math.random().toString(36).slice(2, 10);

export default function App() {
  const [name, setName] = useState('');
  // The Kotlin service owns the trip. This is just its latest snapshot.
  const [trip, setTrip] = useState({ code: null, members: [] });

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('trip', (json) => setTrip(JSON.parse(json)));
    Tracking.refresh(); // a trip may already be running
    return () => sub.remove();
  }, []);

  const begin = async (tripCode, leader) => {
    if (!name.trim() || !tripCode) return Alert.alert('Enter your name and, to join, a trip code.');
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
    if (result !== PermissionsAndroid.RESULTS.GRANTED) {
      return Alert.alert('Location is off', 'Allow precise location so your group can see you.');
    }
    if (Platform.Version >= 33) {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    }
    Tracking.start(SERVER, tripCode.toUpperCase(), MY_ID, name, leader);
  };

  if (!trip.code) {
    return (
      <HomeScreen name={name} setName={setName}
        onStart={() => begin(Math.random().toString(36).slice(2, 8), true)}
        onJoin={(code) => begin(code.trim(), false)} />
    );
  }
  return (
    <TripScreen key={trip.code} trip={trip}
      onStatus={(value) => Tracking.setStatus(value)} onLeave={() => Tracking.stop()} />
  );
}
