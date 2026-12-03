import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Board } from '../src/board';
import { AppointmentSummary, Composition } from '../src/booking';
jest.mock('../src/api', () => ({ useSession: jest.fn() }));

test('seleciona horário livre pela alternativa acessível ao gesto', () => {
  const slot = '2026-01-12T16:00:00Z';
  const onPick = jest.fn();
  render(<Board board={{ windows: [['2026-01-12T12:00Z', '2026-01-12T22:00Z']],
    reservations: [{ startAt: '2026-01-12T15:00Z', endAt: '2026-01-12T16:00Z', status: 'OCUPADO' }],
    available: [slot], slotMinutes: 5 }} onPick={onPick} duration={30} />);
  fireEvent.press(screen.getByRole('button', { name: '13:00' }), {});
  expect(onPick).toHaveBeenCalledWith(slot);
  expect(screen.getByText(/Ocupado/)).toBeTruthy();
});

test('monta composição com serviço e acompanhante e permite remover serviço', () => {
  function Harness() {
    const [people, setPeople] = useState([{ isOwner: true, serviceIds: [] }]);
    return <Composition people={people} setPeople={setPeople}
      services={[{ id: 'corte', name: 'Corte', durationMinutes: 30, priceCents: 3500 }]} />;
  }
  render(<Harness />);
  fireEvent.press(screen.getByRole('button', { name: /Corte · 30 min/ }));
  expect(screen.getByText('1. Corte')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Adicionar participante' }));
  expect(screen.getByLabelText('Apelido opcional')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Remover serviço' }));
  expect(screen.queryByText('1. Corte')).toBeNull();
});

test('detalhe apresenta estado, preço e presença de cada participante', () => {
  render(<AppointmentSummary item={{ startAt: '2026-01-12T16:00Z', status: 'FINALIZADO',
    totalDurationMinutes: 50, totalPriceCents: 6000, composition: [
      { isOwner: true, attended: true, services: [{ name: 'Corte' }] },
      { displayName: 'Filho', attended: false, services: [{ name: 'Barba' }] },
    ] }} />);
  expect(screen.getByText(/Finalizado/)).toBeTruthy();
  expect(screen.getByText(/50 min · R\$\s60,00/)).toBeTruthy();
  expect(screen.getByText(/Filho · Barba · Ausente/)).toBeTruthy();
});
