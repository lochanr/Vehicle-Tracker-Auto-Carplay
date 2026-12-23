import { useEffect, useRef, useState } from 'react';
import { Alert, DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform, Share, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

const { Tracking } = NativeModules;
const SERVER = 'ws://192.168.0.120:8000'; // your computer's address
const MY_ID = Math.random().toString(36).slice(2, 10);
const STATUSES = ['Driving', 'Fuel stop', 'Food break', 'Need help'];
const LAG_METRES = 500;

// Straight-line distance in metres (haversine)
function metres(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}

function Button({ label, onPress, on }) {
  return (
    <TouchableOpacity style={[s.btn, on && s.btnOn]} onPress={onPress}>
      <Text style={[s.btnText, on && s.btnTextOn]}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function App() {
  const [name, setName] = useState('');
  const [input, setInput] = useState('');
  // The Kotlin service owns the trip. This is just its latest snapshot.
  const [trip, setTrip] = useState({ code: null, members: [] });
  const { code, members, connected, status, uid } = trip;
  const map = useRef(null);
  const centred = useRef(false);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('trip', (json) => setTrip(JSON.parse(json)));
    Tracking.refresh(); // a trip may already be running
    return () => sub.remove();
  }, []);

  const me = members.find((m) => m.id === uid);
  const centre = () => {
    if (me?.lat === undefined || !map.current) return;
    centred.current = true;
    map.current.animateToRegion({
      latitude: me.lat, longitude: me.lng, latitudeDelta: 0.02, longitudeDelta: 0.02,
    });
  };

  useEffect(() => {
    if (!code) centred.current = false;
    else if (!centred.current) centre();
  }, [code, me]);

  const begin = async (tripCode, leader) => {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
    if (result !== PermissionsAndroid.RESULTS.GRANTED) {
      return Alert.alert('Location is off', 'Allow precise location so your group can see you.');
    }
    if (Platform.Version >= 33) {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    }
    Tracking.start(SERVER, tripCode, MY_ID, name, leader);
  };

  if (!code) {
    const start = (c, leader) => {
      if (!name.trim() || !c) return Alert.alert('Enter your name and, to join, a trip code.');
      begin(c.toUpperCase(), leader);
    };
    return (
      <View style={s.home}>
        <Text style={s.title}>Vehicle Track</Text>
        <TextInput style={s.input} placeholder="Your name" value={name} onChangeText={setName} />
        <Button label="Start a new trip" onPress={() => start(Math.random().toString(36).slice(2, 8), true)} />
        <TextInput style={s.input} placeholder="Trip code" autoCapitalize="characters"
          value={input} onChangeText={setInput} />
        <Button label="Join trip" onPress={() => start(input.trim(), false)} />
      </View>
    );
  }

  const located = members.filter((m) => m.lat !== undefined);
  const leader = members.find((m) => m.leader);
  const gap = (m) => (leader?.lat !== undefined ? metres(leader, m) : 0);
  const behind = located.filter((m) => m.online && gap(m) > LAG_METRES);
  const help = members.filter((m) => m.status === 'Need help');
  const toPoint = (m) => ({ latitude: m.lat, longitude: m.lng });
  const fitAll = () => map.current?.fitToCoordinates(located.map(toPoint), {
    edgePadding: { top: 160, bottom: 260, left: 60, right: 60 },
  });

  return (
    <View style={{ flex: 1 }}>
      <MapView ref={map} style={StyleSheet.absoluteFill} showsUserLocation showsTraffic
        onMapReady={centre}>
        {located.filter((m) => m.id !== uid).map((m) => (
          <Marker key={m.id} coordinate={toPoint(m)} title={m.name}
            description={m.online ? m.status : 'Offline, last known spot'}
            pinColor={m.status === 'Need help' ? 'red' : m.leader ? 'green' : 'orange'}
            opacity={m.online ? 1 : 0.4} />
        ))}
      </MapView>

      <View style={s.top}>
        <Text style={s.head} onPress={() => Share.share({ message: `Join my trip with code ${code}` })}>
          Trip {code}  (tap to share)
        </Text>
        {!connected && <Text style={s.head}>Reconnecting…</Text>}
        {help.map((m) => <Text key={m.id} style={s.alert}>{m.name} needs help</Text>)}
        {behind.map((m) => (
          <Text key={m.id} style={s.alert}>{m.name} is {(gap(m) / 1000).toFixed(1)} km from the leader</Text>
        ))}
      </View>

      <View style={s.bottom}>
        {members.map((m) => (
          <Text key={m.id} style={s.row}>
            {m.name}{m === leader ? ' (leader)' : ''}: {m.online ? m.status || 'Finding location' : 'Offline'}
          </Text>
        ))}
        <View style={s.wrap}>
          {STATUSES.map((x) => <Button key={x} label={x} on={x === status} onPress={() => Tracking.setStatus(x)} />)}
          <Button label="Show everyone" onPress={fitAll} />
          <Button label="Leave trip" onPress={() => Tracking.stop()} />
        </View>
      </View>
    </View>
  );
}

const GREEN = '#00634B';
const s = StyleSheet.create({
  home: { flex: 1, justifyContent: 'center', padding: 24, gap: 12, backgroundColor: '#fff' },
  title: { fontSize: 36, fontWeight: '800', color: GREEN },
  input: { borderWidth: 2, borderColor: GREEN, borderRadius: 8, padding: 12, fontSize: 18, color: '#000' },
  btn: { borderWidth: 2, borderColor: GREEN, borderRadius: 8, padding: 10, alignItems: 'center', backgroundColor: '#fff' },
  btnOn: { backgroundColor: GREEN },
  btnText: { color: GREEN, fontWeight: '600' },
  btnTextOn: { color: '#fff' },
  top: { position: 'absolute', top: 48, left: 12, right: 12, gap: 6 },
  head: { backgroundColor: GREEN, color: '#fff', padding: 12, borderRadius: 8, fontWeight: '700' },
  alert: { backgroundColor: '#FFC220', color: '#000', padding: 10, borderRadius: 8, fontWeight: '700' },
  bottom: { position: 'absolute', bottom: 32, left: 12, right: 12, backgroundColor: '#fff', borderRadius: 12, padding: 12 },
  row: { color: '#000', fontSize: 16, marginBottom: 4 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
});
