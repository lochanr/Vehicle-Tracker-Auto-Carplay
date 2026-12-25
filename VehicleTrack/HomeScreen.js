import { useEffect, useState, useRef } from 'react';
import { KeyboardAvoidingView, NativeModules, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

const C = { bg: '#0B1117', card: '#151E27', line: '#27333F', text: '#F4F7F5', muted: '#8B98A5', mint: '#3CF2A6', ink: '#06251A' };

// Decorative background: a fixed route with three riders on it
const ROUTE = [[12.940, 77.570], [12.952, 77.582], [12.962, 77.578], [12.972, 77.592], [12.985, 77.588], [12.996, 77.603]]
  .map(([latitude, longitude]) => ({ latitude, longitude }));
const RIDERS = [['A', C.mint, 4], ['R', '#FFB547', 2], ['K', '#7AA7FF', 1]];
const REGION = { latitude: 12.955, longitude: 77.587, latitudeDelta: 0.11, longitudeDelta: 0.06 };

const DARK_MAP = [
  { elementType: 'geometry', stylers: [{ color: C.bg }] },
  { elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#1B2630' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#08131F' }] },
];

export default function HomeScreen({ name, setName, onStart, onJoin }) {
  const [code, setCode] = useState('');
  const map = useRef(null);

  useEffect(() => { // prefill the name used last time
    NativeModules.Tracking.savedName().then((saved) => saved && setName((now) => now || saved));
  }, []);

  return (
    <View style={s.screen}>
      <StatusBar barStyle="light-content" />
        <MapView
            ref={map}
            style={StyleSheet.absoluteFill}
            initialRegion={REGION}
            customMapStyle={DARK_MAP}
            mapPadding={{ top: 40, right: 0, bottom: 420, left: 0 }}
            onMapReady={() => map.current.fitToCoordinates(ROUTE, {
                edgePadding: { top: 50, right: 50, bottom: 50, left: 50 },
                animated: false,
            })}
            scrollEnabled={false}
            zoomEnabled={false}
            rotateEnabled={false}
            pitchEnabled={false}
            toolbarEnabled={false}>
        <Polyline coordinates={ROUTE} strokeColor={C.mint} strokeWidth={5} />
        {RIDERS.map(([initial, color, i]) => (
          <Marker key={initial} coordinate={ROUTE[i]} anchor={{ x: 0.5, y: 0.5 }} tappable={false}>
            <View style={[s.rider, { backgroundColor: color }]}>
              <Text style={s.initial}>{initial}</Text>
            </View>
          </Marker>
        ))}
      </MapView>

      <KeyboardAvoidingView behavior="padding">
        <View style={s.sheet}>
          <Text style={s.brand}>Vehicle Track</Text>
          <Text style={s.title}>Ride together,{'\n'}arrive together.</Text>

          <View style={s.field}>
            <Text style={s.label}>Riding as</Text>
            <TextInput style={s.input} value={name} onChangeText={setName}
              placeholder="Your name" placeholderTextColor={C.muted} />
          </View>

          <TouchableOpacity style={s.start} onPress={onStart}>
            <Text style={s.startText}>Start a trip</Text>
            <View style={s.arrow}><Text style={s.arrowText}>→</Text></View>
          </TouchableOpacity>

          <View style={s.join}>
            <TextInput style={s.input} value={code} onChangeText={setCode} autoCapitalize="characters"
              autoCorrect={false} placeholder="Enter trip code" placeholderTextColor={C.muted} />
            <TouchableOpacity style={s.joinBtn} onPress={() => onJoin(code)}>
              <Text style={s.joinText}>Join</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'flex-end', backgroundColor: C.bg },
  rider: { width: 38, height: 38, borderRadius: 19, borderWidth: 3, borderColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  initial: { color: C.bg, fontWeight: '800' },
  sheet: { backgroundColor: C.bg, borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 24, paddingBottom: 36, gap: 16 },
  brand: { color: C.mint, fontWeight: '600' },
  title: { color: C.text, fontSize: 36, fontWeight: '800', letterSpacing: -1 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 18, paddingHorizontal: 18 },
  label: { color: C.muted },
  input: { flex: 1, height: 56, paddingHorizontal: 0, color: C.text, fontSize: 17, fontWeight: '600' },
  start: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.mint, height: 64, borderRadius: 22, paddingLeft: 24, paddingRight: 9 },
  startText: { color: C.ink, fontSize: 19, fontWeight: '800' },
  arrow: { width: 46, height: 46, borderRadius: 16, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  arrowText: { color: C.mint, fontSize: 22, fontWeight: '800' },
  join: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: C.line, borderRadius: 22, paddingVertical: 4, paddingLeft: 18, paddingRight: 8 },
  joinBtn: { backgroundColor: C.text, borderRadius: 16, paddingHorizontal: 26, paddingVertical: 14 },
  joinText: { color: C.bg, fontSize: 16, fontWeight: '800' },
});
