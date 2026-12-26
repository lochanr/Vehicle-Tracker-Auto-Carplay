import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Modal, NativeModules, PermissionsAndroid, ScrollView, Share, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

const C = { bg: '#0B1117', card: '#151E27', line: '#27333F', text: '#F4F7F5', muted: '#8B98A5', mint: '#3CF2A6', ink: '#06251A', amber: '#FFB547', violet: '#B794FF' };
const COLORS = ['#7AA7FF', C.amber, '#FF8FB1', '#5FD4E8'];
const STATUSES = [['Driving', 'Driving'], ['Fuel stop', 'Fuel'], ['Food break', 'Food'], ['Need help', 'Help']];
const LAG_METRES = 500;
const DARK_MAP = [
  { elementType: 'geometry', stylers: [{ color: C.bg }] },
  { elementType: 'labels.text.fill', stylers: [{ color: C.muted }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: C.bg }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#243240' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#08131F' }] },
];

// Straight-line distance in metres (haversine)
function metres(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}
const km = (m) => `${(m / 1000).toFixed(1)} km`;
const point = (p) => ({ latitude: p.lat, longitude: p.lng });

export default function TripScreen({ trip, onStatus, onLeave }) {
  const { code, members, connected, status, uid, destination, speaker } = trip;
  const map = useRef(null);
  const centred = useRef(false);
  const [sheetHeight, setSheetHeight] = useState(420);

  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState([]);
  const [note, setNote] = useState('Type a place with its city');

  const leader = members.find((m) => m.leader);
  const [talking, setTalking] = useState(false);
  const talkStart = async () => {
    const mic = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
    // first press only asks for permission
    if (!(await PermissionsAndroid.check(mic))) return PermissionsAndroid.request(mic);
    setTalking(true);
    NativeModules.Tracking.talkStart();
  };
  const talkStop = () => {
    setTalking(false);
    NativeModules.Tracking.talkStop();
  };
  const isLeader = leader?.id === uid;

  const search = async () => {
    if (!query.trim()) return;
    setNote('Searching…');
    try {
      const found = await NativeModules.Tracking.search(query);
      setPlaces(found);
      setNote(found.length ? '' : 'No places found');
    } catch {
      setNote('Search failed. Check your connection.');
    }
  };
  const choose = (name, lat, lng) => {
    NativeModules.Tracking.setDestination(name, lat, lng);
    setSearching(false);
  };
  const dropPin = ({ nativeEvent: { coordinate } }) => {
    if (!isLeader) return;
    Alert.alert('Set destination here?', 'Everyone in the trip will see it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Set', onPress: () => choose('Dropped pin', coordinate.latitude, coordinate.longitude) },
    ]);
  };
  const located = members.filter((m) => m.lat !== undefined);
  const me = located.find((m) => m.id === uid);
  const color = (m) => (m.leader ? C.mint : COLORS[members.indexOf(m) % COLORS.length]);
  const gap = (m) => (leader?.lat !== undefined ? metres(leader, m) : 0);
  const left = (m) => (destination ? metres(m, destination) : gap(m));

  const alerts = [
    ...members.filter((m) => m.status === 'Need help').map((m) => `${m.name} needs help`),
    ...located.filter((m) => m.online && gap(m) > LAG_METRES).map((m) => `${m.name} is ${km(gap(m))} from the leader`),
  ];

  const focus = (m) => map.current?.animateToRegion({ ...point(m), latitudeDelta: 0.02, longitudeDelta: 0.02 });
  const centre = () => {
    if (me && map.current) { centred.current = true; focus(me); }
  };
  useEffect(() => { if (!centred.current) centre(); }, [me]);

  const showAll = () => map.current?.fitToCoordinates(
    [...located, ...(destination ? [destination] : [])].map(point),
    { edgePadding: { top: 60, right: 60, bottom: 60, left: 60 } });

  // Convoy strip: the further right, the closer to the destination (or leader)
  const longest = Math.max(LAG_METRES, ...located.map(left));

  return (
    <View style={s.screen}>
      <StatusBar barStyle="light-content" />
      <MapView ref={map} style={StyleSheet.absoluteFill} customMapStyle={DARK_MAP} showsTraffic
        toolbarEnabled={false} onMapReady={centre} onLongPress={dropPin}
        mapPadding={{ top: 170, right: 0, bottom: sheetHeight, left: 0 }}>
        {located.map((m) => (
          <Marker key={m.id} coordinate={point(m)} anchor={{ x: 0.5, y: 0.5 }} title={m.name}>
            <View style={[s.pin, { backgroundColor: color(m), opacity: m.online ? 1 : 0.4 }]}>
              <Text style={s.initial}>{m.name[0]?.toUpperCase()}</Text>
            </View>
          </Marker>
        ))}
        {destination && <Marker coordinate={point(destination)} title={destination.name} pinColor="violet" />}
      </MapView>

      <View style={s.top}>
        <View style={s.header}>
          <TouchableOpacity style={s.grow} disabled={!isLeader} onPress={() => setSearching(true)}>
            <Text style={s.name} numberOfLines={1}>
              {destination ? destination.name : isLeader ? 'Search destination' : 'No destination yet'}
            </Text>
            <Text style={s.sub}>Trip {code}{connected ? '' : ' · Reconnecting…'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.invite}
            onPress={() => Share.share({ message: `Join my trip with code ${code}` })}>
            <Text style={s.inviteText}>Invite</Text>
          </TouchableOpacity>
        </View>
        {alerts.map((a) => <Text key={a} style={s.alert}>{a}</Text>)}
      </View>

      <Modal visible={searching} animationType="slide" onRequestClose={() => setSearching(false)}>
        <View style={s.modal}>
          <TextInput style={s.search} value={query} onChangeText={setQuery} autoFocus
            placeholder="Where to?" placeholderTextColor={C.muted}
            returnKeyType="search" onSubmitEditing={search} />
          {!!note && <Text style={s.sub}>{note}</Text>}
          <ScrollView keyboardShouldPersistTaps="handled">
            {places.map((p, i) => (
              <TouchableOpacity key={i} style={s.row}
                onPress={() => choose(p.address.split(',')[0], p.lat, p.lng)}>
                <Text style={[s.name, s.grow]}>{p.address}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <TouchableOpacity onPress={() => setSearching(false)}>
            <Text style={s.leaveText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </Modal>

      <View style={s.sheet} onLayout={(e) => setSheetHeight(e.nativeEvent.layout.height)}>
        <TouchableOpacity style={s.strip} onPress={showAll} accessibilityLabel="Show everyone">
          <View style={s.track} />
          <View style={s.stripInner}>
            {located.map((m) => (
              <View key={m.id} style={[s.dot, { left: `${(1 - left(m) / longest) * 100}%`, backgroundColor: color(m) }]}>
                <Text style={s.dotText}>{m.name[0]?.toUpperCase()}</Text>
              </View>
            ))}
          </View>
          {destination && <View style={s.flag} />}
        </TouchableOpacity>

        <ScrollView style={s.list}>
          {members.map((m) => (
            <TouchableOpacity key={m.id} style={s.row} disabled={m.lat === undefined} onPress={() => focus(m)}>
              <View style={[s.avatar, { backgroundColor: color(m) }]}>
                <Text style={s.initial}>{m.name[0]?.toUpperCase()}</Text>
              </View>
              <View style={s.grow}>
                <Text style={s.name}>{m.name}{m.leader ? ' · Leader' : ''}</Text>
                <Text style={s.sub}>{m.online ? m.status || 'Finding location' : 'Offline'}</Text>
              </View>
              {m.lat !== undefined && (destination || !m.leader) && (
                <View style={s.right}>
                  <Text style={s.name}>{km(left(m))}</Text>
                  <Text style={s.sub}>{destination ? 'to go' : 'from leader'}</Text>
                </View>
              )}
            </TouchableOpacity>
          ))}
        </ScrollView>

        <TouchableOpacity style={[s.talk, talking && s.talkOn]} onPressIn={talkStart} onPressOut={talkStop}
          disabled={!connected}>
          <Text style={[s.name, talking && s.chipTextOn]}>
            {talking ? 'Release to send' : speaker ? `${speaker} is talking` : 'Hold to talk'}
          </Text>
        </TouchableOpacity>

        <View style={s.buttons}>
          {STATUSES.map(([value, label]) => (
            <TouchableOpacity key={value} style={[s.chip, status === value && s.chipOn]} onPress={() => onStatus(value)}>
              <Text style={[s.chipText, value === 'Need help' && s.help, status === value && s.chipTextOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={s.buttons}>
          {destination && (
            <TouchableOpacity style={s.navigate}
              onPress={() => Linking.openURL(`google.navigation:q=${destination.lat},${destination.lng}`)}>
              <Text style={s.navigateText}>Navigate</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={[s.leave, !destination && s.grow]} onPress={onLeave}>
            <Text style={s.leaveText}>Leave trip</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const center = { alignItems: 'center', justifyContent: 'center' };
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  grow: { flex: 1 },
  modal: { flex: 1, backgroundColor: C.bg, padding: 20, paddingTop: 56, paddingBottom: 32, gap: 12 },
  search: { height: 56, borderRadius: 18, backgroundColor: C.card, color: C.text, fontSize: 17, paddingHorizontal: 18 },
  name: { color: C.text, fontSize: 16, fontWeight: '700' },
  sub: { color: C.muted, fontSize: 13 },
  pin: { width: 36, height: 36, borderRadius: 18, borderWidth: 3, borderColor: C.bg, ...center },
  initial: { color: C.bg, fontWeight: '800' },
  top: { position: 'absolute', top: 48, left: 16, right: 16, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 20, padding: 10, paddingLeft: 18 },
  invite: { backgroundColor: C.text, borderRadius: 14, paddingHorizontal: 18, paddingVertical: 12 },
  inviteText: { color: C.bg, fontWeight: '800' },
  alert: { backgroundColor: C.amber, color: '#241600', fontWeight: '800', borderRadius: 16, paddingHorizontal: 18, paddingVertical: 12 },
  sheet: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: C.bg, borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 20, paddingBottom: 32, gap: 16 },
  strip: { height: 36, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: C.line },
  stripInner: { position: 'absolute', left: 0, right: 36, top: 4, height: 28 },
  dot: { position: 'absolute', width: 28, height: 28, borderRadius: 14, borderWidth: 3, borderColor: C.bg, ...center },
  dotText: { color: C.bg, fontSize: 11, fontWeight: '800' },
  flag: { position: 'absolute', right: 0, width: 14, height: 14, borderRadius: 7, backgroundColor: C.violet },
  list: { maxHeight: 170 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  avatar: { width: 42, height: 42, borderRadius: 14, ...center },
  right: { alignItems: 'flex-end' },
  buttons: { flexDirection: 'row', gap: 8 },
  talk: { height: 56, borderRadius: 18, borderWidth: 2, borderColor: C.mint, ...center },
  talkOn: { backgroundColor: C.mint },
  chip: { flex: 1, height: 44, borderRadius: 14, backgroundColor: C.card, ...center },
  chipOn: { backgroundColor: C.mint },
  chipText: { color: C.text, fontWeight: '600' },
  help: { color: '#FF7A6B' },
  chipTextOn: { color: C.ink },
  navigate: { flex: 1, height: 56, borderRadius: 18, backgroundColor: C.mint, ...center },
  navigateText: { color: C.ink, fontSize: 17, fontWeight: '800' },
  leave: { height: 56, paddingHorizontal: 24, borderRadius: 18, borderWidth: 1, borderColor: C.line, ...center },
  leaveText: { color: C.muted, fontWeight: '600' },
});
