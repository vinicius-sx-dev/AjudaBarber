import { useRef, useState } from 'react';
import { PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Body, Button, Field, Row, colors, labels, money, moveDay, shortTime, today } from './ui';

const minuteOf = value => {
  const [hours, minutes] = shortTime(value).split(':').map(Number);
  return hours * 60 + minutes;
};
const timeOf = minute => String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
const scale = 1.8;
const tones = { AGENDADO: '#CFE5FC', FINALIZADO: '#D0EAD6', NAO_COMPARECEU: '#F9DBBB', OCUPADO: '#DDDFDC' };

export function DayPicker({ date, onChange }) {
  const [typed, setTyped] = useState(date);
  function update(next) {
    setTyped(next);
    onChange(next);
  }
  return <View style={{ gap: 8 }}>
    <Row>
      <Button title="Anterior" onPress={() => update(moveDay(date, -1))} secondary />
      <Button title="Hoje" onPress={() => update(today())} secondary />
      <Button title="Próximo" onPress={() => update(moveDay(date, 1))} secondary />
    </Row>
    <Row>
      <Field label="Data (AAAA-MM-DD)" flexible value={typed} onChangeText={setTyped} />
      <Button title="Ver data" secondary onPress={() => update(typed.trim())} />
    </Row>
  </View>;
}

export function Board({ board, onOpen, onPick, chosen, duration, draftLabel }) {
  const scroll = useRef();
  const grid = useRef();
  const origin = useRef(0);
  const frame = useRef();
  const scrollY = useRef(0);
  const [drag, setDrag] = useState(null);
  const [feedback, setFeedback] = useState('');
  const current = useRef();
  const windows = board.windows.map(([from, to]) => [minuteOf(from), minuteOf(to) || 1440]);
  const first = Math.min(540, ...windows.map(item => Math.floor(item[0] / 60) * 60));
  const last = Math.max(1140, ...windows.map(item => Math.ceil(item[1] / 60) * 60));
  const coords = minute => (minute - first) * scale;
  const chooseAt = y => {
    if (!frame.current || y < frame.current.y || y > frame.current.y + frame.current.height) return undefined;
    const minute = (y - origin.current + scrollY.current) / scale + first;
    return board.available.find(slot => Math.abs(minuteOf(slot) - minute) <= board.slotMinutes / 2);
  };
  current.current = { chooseAt, onPick };
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      grid.current?.measureInWindow((_x, y, _w, height) => {
        origin.current = y;
        frame.current = { y, height };
      });
      setFeedback('');
    },
    onPanResponderMove: (_event, { moveY }) => {
      const viewport = frame.current;
      if (viewport && moveY > viewport.y + viewport.height - 36) {
        scroll.current?.scrollTo({ y: scrollY.current + 18, animated: false });
      }
      if (viewport && moveY < viewport.y + 36 && moveY >= viewport.y) {
        scroll.current?.scrollTo({ y: Math.max(0, scrollY.current - 18), animated: false });
      }
      setDrag(current.current.chooseAt(moveY) || null);
    },
    onPanResponderRelease: (_event, gesture) => {
      const slot = current.current.chooseAt(gesture.moveY);
      if (slot) current.current.onPick?.(slot);
      else setFeedback('Solte o rascunho em um horário disponível.');
      setDrag(null);
    },
    onPanResponderTerminate: () => setDrag(null),
  })).current;
  const highlighted = drag || chosen;
  const height = coords(last);
  const hours = Array.from({ length: (last - first) / 60 }, (_, i) => first + i * 60);
  return <View style={{ gap: 8 }}>
    {onPick && <View accessible accessibilityLabel="Rascunho arrastável. Você também pode selecionar um horário por toque."
      {...responder.panHandlers} style={styles.draft}><Text style={styles.draftLabel}>{draftLabel || 'Arraste o rascunho'}</Text></View>}
    {feedback && <Body>{feedback}</Body>}
    <View ref={grid} collapsable={false}>
      <ScrollView ref={scroll} nestedScrollEnabled style={{ height: 390, backgroundColor: '#E7E8E4', borderRadius: 10 }}
        onScroll={event => { scrollY.current = event.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}>
        <View style={{ height }}>
          {windows.map(([start, end]) => <View key={start} style={[styles.block, { left: 51, top: coords(start), height: (end - start) * scale, backgroundColor: '#FAFAF7' }]} />)}
          {hours.map(hour => <View key={hour} pointerEvents="none" style={[styles.hour, { top: coords(hour) }]}><Text>{timeOf(hour)}</Text></View>)}
          {onPick && board.available.map(slot => <Pressable key={slot} accessibilityRole="button" accessibilityLabel={'Selecionar ' + shortTime(slot)}
            onPress={() => onPick(slot)} style={[styles.slot, { top: coords(minuteOf(slot)), height: board.slotMinutes * scale }]} />)}
          {board.reservations.map(item => {
            const start = minuteOf(item.startAt);
            const minutes = (+new Date(item.endAt) - +new Date(item.startAt)) / 60000;
            return <Pressable accessibilityRole={item.id ? 'button' : 'text'} key={item.id || item.startAt}
              onPress={item.id ? () => onOpen?.(item.id) : undefined}
              style={[styles.block, { top: coords(start), height: minutes * scale, backgroundColor: tones[item.status] }]}>
              <Text numberOfLines={2} style={styles.slotText}>{shortTime(item.startAt)}–{shortTime(item.endAt)} · {labels[item.status]}
                {item.owner ? ' · ' + item.owner.name : ''}</Text>
              {item.composition && minutes >= 20 && <Text numberOfLines={1} style={styles.slotText}>
                {item.composition.flatMap(person => person.services.map(service => service.name)).join(', ')} · {money(item.totalPriceCents)}
              </Text>}
            </Pressable>;
          })}
          {highlighted && <View pointerEvents="none" style={[styles.block, { top: coords(minuteOf(highlighted)),
            height: duration * scale, backgroundColor: '#174839' }]}><Text style={styles.draftLabel}>{shortTime(highlighted)}</Text></View>}
        </View>
      </ScrollView>
    </View>
    {onPick && <Row>{board.available.map(slot => <Button key={slot} title={shortTime(slot)}
      secondary={slot !== chosen} onPress={() => onPick(slot)} />)}</Row>}
    {onPick && !board.available.length && <Body>Sem horários disponíveis para essa duração.</Body>}
  </View>;
}

const styles = StyleSheet.create({
  block: { position: 'absolute', left: 54, right: 5, overflow: 'hidden', borderRadius: 5 },
  slot: { position: 'absolute', left: 54, right: 5, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#C7D9CB' },
  hour: { position: 'absolute', width: '100%', borderTopWidth: 1, borderTopColor: '#BFC9C0', paddingLeft: 4 },
  slotText: { color: colors.ink, fontSize: 12, paddingHorizontal: 5 },
  draft: { backgroundColor: colors.green, padding: 13, borderRadius: 7 },
  draftLabel: { color: colors.white, fontWeight: '700', paddingHorizontal: 5 },
});
