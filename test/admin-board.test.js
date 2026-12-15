import { describe, it, expect } from 'vitest';
import { lanes } from '../admin/board.js';

const NOW = Date.parse('2027-01-15T00:00:00Z');
const card = (id, o = {}) => ({ id, slots: ['sidebar'], url: `https://${id}.example/`, title: id.toUpperCase(), ...o });
const tile = (board, slot, id) => board.find((l) => l.slot === slot).tiles.find((t) => t.id === id);

describe('lanes', () => {
  it('makes one lane per slot, in order of first use, with each card in every slot it names', () => {
    const board = lanes([card('a'), card('b', { slots: ['inline', 'sidebar'] })], { now: NOW });
    expect(board.map((l) => l.slot)).toEqual(['sidebar', 'inline']);
    expect(board[0].tiles.map((t) => t.index)).toEqual([0, 1]);
    expect(board[1].tiles.map((t) => t.index)).toEqual([1]);
  });

  it('splits the top tier by weight, using the defaults tier 2 and weight 1', () => {
    const board = lanes([card('a'), card('b', { weight: 2 }), card('c', { weight: 1, tier: 2 })], { now: NOW });
    expect(tile(board, 'sidebar', 'a').share).toBeCloseTo(0.25);
    expect(tile(board, 'sidebar', 'b').share).toBeCloseTo(0.5);
    expect(tile(board, 'sidebar', 'c').share).toBeCloseTo(0.25);
  });

  it('gives a lower tier no share and marks it as fallback; the top tier comes first', () => {
    const board = lanes([card('house', { tier: 2 }), card('sponsor', { tier: 1, sponsored: true })], { now: NOW });
    expect(board[0].tiles.map((t) => t.id)).toEqual(['sponsor', 'house']);
    expect(tile(board, 'sidebar', 'sponsor')).toMatchObject({ share: 1, fallback: false, sponsored: true, status: 'live' });
    expect(tile(board, 'sidebar', 'house')).toMatchObject({ share: 0, fallback: true });
  });

  it('gives scheduled and expired cards no share and puts them last', () => {
    const board = lanes(
      [
        card('old', { end_at: '2027-01-01T00:00:00Z' }),
        card('soon', { start_at: '2027-02-01T00:00:00Z' }),
        card('now'),
      ],
      { now: NOW },
    );
    expect(board[0].tiles.map((t) => [t.id, t.status, t.share])).toEqual([
      ['now', 'live', 1],
      ['old', 'expired', 0],
      ['soon', 'scheduled', 0],
    ]);
  });

  it('marks a card limited to some sites or tags', () => {
    const board = lanes([card('a', { include_sites: ['x.dev'] }), card('b', { tags: ['go'] }), card('c')], { now: NOW });
    expect(tile(board, 'sidebar', 'a').limited).toBe(true);
    expect(tile(board, 'sidebar', 'b').limited).toBe(true);
    expect(tile(board, 'sidebar', 'c').limited).toBe(false);
  });

  it('gives an invalid card no share, keeps it on the board, and does not let it take share from others', () => {
    const board = lanes([card('a'), card('bad', { weight: 'lots' }), { id: 'noslot', title: 'X' }], {
      now: NOW,
      errorsByIndex: { 1: ['weight: must be a number above 0'], 2: ['slots: required'] },
    });
    expect(tile(board, 'sidebar', 'a').share).toBe(1);
    expect(tile(board, 'sidebar', 'bad')).toMatchObject({ share: 0, errors: 1, invalid: true });
    const none = board.find((l) => l.slot === null);
    expect(none.tiles.map((t) => t.index)).toEqual([2]);
  });

  it('treats a card with errors from the whole manifest (a duplicate id) as invalid', () => {
    const board = lanes([card('a'), card('a')], { now: NOW, errorsByIndex: { 1: ['id: duplicate'] } });
    expect(board[0].tiles.map((t) => t.share)).toEqual([1, 0]);
  });

  it('returns no lanes for no cards', () => {
    expect(lanes([], { now: NOW })).toEqual([]);
  });
});
