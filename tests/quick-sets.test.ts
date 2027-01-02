import { describe, expect, it } from 'vitest';
import { COUCH_P1, COUCH_P2, InputManager, KEY_BINDINGS, P1_KEYS, P2_KEYS } from '../src/game/input/InputManager';
import { QuickSets, SET_HOLD_MS } from '../src/game/input/QuickSets';
import { TECHNIQUE_SET_IDS } from '../src/game/input/techniqueSets';

describe('live technique switching', () => {
  it('selects direct slots, wraps both ways and leaves held actions and latched attacks intact', () => {
    const input = new InputManager();
    input.sets.enabled = true;
    input.touch.guard = true;
    input.touch.moveX = 1;
    input.press(KEY_BINDINGS.Digit3);
    input.press('front');
    input.press(KEY_BINDINGS.KeyR);
    expect(input.techniqueSet).toBe('combination');
    expect(input.poll()).toMatchObject({ guard: true, moveX: 1, attack: 'tornado', dash: false });
    input.consumeEdges();
    input.sets.cycle();
    expect(input.techniqueSet).toBe('core');
    input.sets.cycle(-1);
    input.press('front');
    expect(input.poll().attack).toBe('questionMark');
  });

  it('retains the wheel binding captured on touch down', () => {
    const input = new InputManager();
    input.sets.enabled = true;
    const held = input.techniqueSet;
    input.sets.choose('precision');
    input.press('front', 'head', held);
    expect(input.poll()).toMatchObject({attack: 'front', attackHeight: 'head'});
    input.consumeEdges();
    input.press('front');
    expect(input.poll().attack).toBe('axe');
  });

  it('preserves the double follow-up only in the original window', () => {
    const input = new InputManager();
    input.sets.enabled = true;
    input.techniqueSet = 'combination';
    input.press('back');
    input.consumeEdges();
    input.sets.choose('rotation');
    input.inDoubleWindow = () => true;
    input.press('back');
    expect(input.poll().attack).toBe('doubleRound');
    input.consumeEdges();
    input.inDoubleWindow = () => false;
    input.press('back');
    expect(input.poll().attack).toBe('jumpBack');
  });

  it('keeps couch bindings independent without consuming numpad attacks', () => {
    const a = new InputManager(COUCH_P1), b = new InputManager(COUCH_P2);
    a.sets.enabled = b.sets.enabled = true;
    a.press(P1_KEYS.Digit2);
    b.press(P2_KEYS.Digit9);
    a.press(P1_KEYS.KeyK);
    b.press(P2_KEYS.Numpad2);
    expect(a.poll().attack).toBe('axe');
    expect(b.poll().attack).toBe('tornado');
    expect(Object.keys(P2_KEYS).filter(key => key in P1_KEYS)).toEqual([]);
  });

  it('cycles once on release and cancels holds on pause or disconnect', () => {
    const s = new QuickSets();
    s.enabled = true;
    s.pad(true,true,0,0,0);
    s.pad(false,false,0,0,80);
    s.pad(false,false,0,0,120);
    expect(s.snapshot().id).toBe('precision');
    s.pad(true,true,0,0,140);
    s.pad(true,false,0,1,500);
    s.cancel();
    s.pad(false,false,0,0,600);
    s.blocked = () => true;
    s.cycle();
    expect(s.snapshot()).toEqual({id:'precision', preview:null, revision:1});
    s.reset('core');
    expect(s.snapshot().revision).toBe(0);
  });

  it.each([[0,-1],[1,0],[0,1],[-1,0]])('uses stick direction %i,%i without moving the camera', (x,y) => {
    const s = new QuickSets();
    s.enabled = true;
    expect(s.pad(true,true,0,0,0)).toBe(true);
    expect(s.pad(true,false,x,y,SET_HOLD_MS)).toBe(true);
    const expected = TECHNIQUE_SET_IDS[y === -1 ? 0 : x === 1 ? 1 : y === 1 ? 2 : 3];
    expect(s.snapshot()).toMatchObject({id:'core', preview:expected});
    expect(s.pad(false,false,x,y,400)).toBe(true);
    expect(s.snapshot().id).toBe(expected);
    expect(s.pad(false,false,x,y,410)).toBe(true);
    expect(s.pad(false,false,0,0,420)).toBe(false);
  });
});
