import { useEffect, useRef, useState } from 'react';
import { Alert, PermissionsAndroid, Platform, Share, StyleSheet, Text, TextInput, TouchableOpacity, View, NativeModules } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import Geolocation from '@react-native-community/geolocation';

const SERVER = 'ws://192.168.0.120:8000'; // your computer's address
const UID = Math.random().toString(36).slice(2, 10);
const STATUSES = ['Driving', 'Fuel stop', 'Food break', 'Need help'];
const LAG_METRES = 500;

Geolocation.setRNConfiguration({ locationProvider: 'playServices' });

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
  const [code, setCode] = useState(null);
  const [members, setMembers] = useState([]);
  const [status, setStatus] = useState(STATUSES[0]);
  const [connected, setConnected] = useState(false);
  const socket = useRef(null);
  const pos = useRef(null);
  const statusRef = useRef(status);
  const map = useRef(null);
  const isLeader = useRef(false);
  
  const send = () => {
    if (pos.current && socket.current?.readyState === 1) {
      socket.current.send(JSON.stringify({ ...pos.current, status: statusRef.current }));
    }
  };

  // Move the map to my position. Called on the first fix and when the map is
  // ready, because either one can happen first.
  const centre = () => {
    if (pos.current) map.current?.animateToRegion({
      latitude: pos.current.lat, longitude: pos.current.lng,
      latitudeDelta: 0.02, longitudeDelta: 0.02,
    });
  };

  useEffect(() => { statusRef.current = status; send(); }, [status]);

  useEffect(() => {
    if (!code) return;
    let watch, retry, stopped = false;

    const connect = () => {
      const ws = new WebSocket(`${SERVER}/ws/${code}/${UID}?name=${encodeURIComponent(name)}&leader=${isLeader.current ? 1 : 0}`);
      socket.current = ws;
      ws.onopen = () => { setConnected(true); send(); };
      ws.onmessage = (e) => {
        setMembers(JSON.parse(e.data).members);
        NativeModules.Tracking?.update(e.data); // mirror to the car screen
      };
      ws.onclose = () => {
        setConnected(false);
        if (!stopped) retry = setTimeout(connect, 2000);
      };
    };

    const onFix = ({ coords }) => {
        console.log('fix', new Date().toLocaleTimeString(), 'accuracy', Math.round(coords.accuracy), 'socket', socket.current?.readyState);
        const first = !pos.current;
        pos.current = { lat: coords.latitude, lng: coords.longitude };
        if (first) centre();
        // background: timers may be paused, so a location update also reconnects
        if (socket.current?.readyState === WebSocket.CLOSED) {
            clearTimeout(retry);
            connect();
        } else {
            send();
        }
    };

    (async () => {
      if (Platform.OS === 'android') {
        const result = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
        if (stopped) return;
        if (result !== PermissionsAndroid.RESULTS.GRANTED) {
          Alert.alert('Location is off', 'Allow precise location so your group can see you.');
          return setCode(null);
        }
        if (Platform.Version >= 33) {
            await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        }
        if (stopped) return;
        NativeModules.Tracking.start();
      } else {
        Geolocation.requestAuthorization();
      }


      connect();

      // quick, rough position first
      Geolocation.getCurrentPosition(
        (fix) => { if (!stopped && !pos.current) onFix(fix); },
        () => {}, // the watch below is still running
        { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 });

      // precise updates
      watch = Geolocation.watchPosition(
        onFix,
        (error) => console.log('location error', error.code, error.message),
        { enableHighAccuracy: true, distanceFilter: 0, interval: 3000, fastestInterval: 2000 });
    })();

    return () => {
      stopped = true;
      NativeModules.Tracking?.stop();
      clearTimeout(retry);
      if (watch !== undefined) Geolocation.clearWatch(watch);
      socket.current?.close();
      NativeModules.Tracking?.update('{"members":[]}');
      setMembers([]);
      pos.current = null;
    };
  }, [code]);

  if (!code) {
    const start = (c, leader) => {
      if (!name.trim() || !c) return Alert.alert('Enter your name and, to join, a trip code.');
      isLeader.current = leader;
      setCode(c.toUpperCase());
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
        {located.filter((m) => m.id !== UID).map((m) => (
          <Marker key={m.id} coordinate={toPoint(m)} title={m.name}
            description={m.online ? m.status : 'Offline, last known spot'}
            pinColor={m.status === 'Need help' ? 'red' : m.id === leader.id ? 'green' : 'orange'}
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
          {STATUSES.map((x) => <Button key={x} label={x} on={x === status} onPress={() => setStatus(x)} />)}
          <Button label="Show everyone" onPress={fitAll} />
          <Button label="Leave trip" onPress={() => setCode(null)} />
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
