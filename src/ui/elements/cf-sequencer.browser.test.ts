import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import {
  activeSequence,
  type ChordPayload,
  chordKind,
  chordSequencerConfig,
  createPlayer,
  createSession,
  createStore,
  formatFraction,
  parseSequenceText,
  type Session,
  type Store,
} from '../../core/index.ts';
import {
  createFakeTransport,
  createRecordingSink,
  type FakeTransport,
  type RecordingSink,
} from '../../core/testing/index.ts';
import { type CfSequencer, CHORD_OCTAVE_FIELD, type SequenceImportDetail } from '../index.ts';
import {
  allInside,
  clearPage,
  click,
  heard,
  inside,
  mount,
  settled,
  stopAllHearing,
  the,
} from '../testing/mount.ts';

afterEach(() => {
  clearPage();
  stopAllHearing();
});

interface Rig {
  readonly sequencer: CfSequencer<ChordPayload>;
  readonly store: Store<ChordPayload>;
  readonly session: Session;
  readonly transport: FakeTransport;
  readonly sink: RecordingSink;
  /** The steps of the store as text, one entry per step. */
  entries(): string[];
  /** The ids of the steps, in order. */
  ids(): string[];
}

/** A sequencer on the page with a store of chords, playing through a transport a test cranks by hand. */
async function createRig(text: string = '', id: string = 'sequencer'): Promise<Rig> {
  const store = createStore(chordSequencerConfig());
  if (text !== '') {
    store.dispatch({ type: 'replaceSteps', drafts: parseSequenceText(text, chordKind).drafts });
  }
  const transport = createFakeTransport();
  const sink = createRecordingSink();
  const session = createSession(createPlayer({ store, transport, sinks: [sink] }), null);
  await mount(`<cf-sequencer id="${id}"></cf-sequencer>`);
  const sequencer = the<CfSequencer<ChordPayload>>(`#${id}`);
  sequencer.store = store;
  sequencer.session = session;
  sequencer.fields = [CHORD_OCTAVE_FIELD];
  await settled();
  const steps = () => activeSequence(store.getState()).steps;
  return {
    sequencer,
    store,
    session,
    transport,
    sink,
    entries: () => steps().map((step) => chordKind.textCodec.formatEntry(step)),
    ids: () => steps().map((step) => step.id),
  };
}

const THREE = 'C maj 1/2 3; F maj 1/4 3; G dom7 1/4 3';

function card(sequencer: Element, index: number): HTMLElement {
  const found = allInside<HTMLElement>(sequencer, '.card')[index];
  if (found === undefined) {
    throw new Error(`the sequencer has no card number ${index + 1}`);
  }
  return found;
}

function part<E extends Element = HTMLElement>(of: Element, selector: string): E {
  const found = of.querySelector<E>(selector);
  if (found === null) {
    throw new Error(`nothing matches "${selector}" there`);
  }
  return found;
}

/** Types into a field and leaves it, as a user does. */
async function typeInto(
  input: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): Promise<void> {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  await settled();
}

describe('<cf-sequencer>', () => {
  it('says so when it has no store', async () => {
    await mount('<cf-sequencer></cf-sequencer>');

    expect(inside<HTMLElement>(the('cf-sequencer'), '.problem').textContent).toContain('store');
  });

  it('shows its controls and an empty timeline for a sequence without steps', async () => {
    const { sequencer } = await createRig();

    expect(inside<HTMLElement>(sequencer, '.play').textContent?.trim()).toBe('Play');
    expect(inside<HTMLInputElement>(sequencer, '.tempo').value).toBe('120');
    expect(allInside(sequencer, '.card')).toHaveLength(0);
    expect(allInside(sequencer, '.block')).toHaveLength(0);
    expect(inside<HTMLElement>(sequencer, '.empty').textContent).toContain('No steps');
  });

  it('draws a card and a timeline block for every step, with name, length and octave', async () => {
    const { sequencer } = await createRig(THREE);

    expect(allInside(sequencer, '.card')).toHaveLength(3);
    expect(allInside(sequencer, '.block')).toHaveLength(3);
    expect(
      allInside<HTMLElement>(sequencer, '.name').map((name) => name.textContent?.trim()),
    ).toEqual(['C maj', 'F maj', 'G dom7']);
    expect(part<HTMLInputElement>(card(sequencer, 0), '[data-field="Length"] input').value).toBe(
      '1/2',
    );
    expect(part<HTMLInputElement>(card(sequencer, 0), '[data-field="Octave"] input').value).toBe(
      '3',
    );
    const widths = allInside(sequencer, '.block').map((block) =>
      Number(block.getAttribute('width')),
    );
    expect(widths[0]).toBeCloseTo(2 * (widths[1] ?? Number.NaN), 6);
  });

  it('names a step as the page asks, when it gives a way to', async () => {
    const { sequencer } = await createRig('A# maj 1/2 3');

    sequencer.labelOf = (payload) => `chord on ${payload.root}`;
    await settled();

    expect(inside<HTMLElement>(sequencer, '.name').textContent?.trim()).toBe('chord on 10');
  });

  describe('selecting', () => {
    it('selects the step whose name is clicked, on its card and on the timeline, and sounds it once', async () => {
      const { sequencer, store, sink, ids } = await createRig(THREE);

      await click(part(card(sequencer, 1), '.name'));

      expect(store.getState().selectedStepId).toBe(ids()[1]);
      expect(card(sequencer, 1).classList.contains('selected')).toBe(true);
      expect(allInside(sequencer, '.block.selected').map((block) => block.dataset.event)).toEqual([
        '1',
      ]);
      expect(sink.events.map((event) => event.type)).toEqual(['on', 'off']);
      expect(sink.events[0]?.pitches).toEqual([53, 57, 60]);
    });

    it('lets go of the selection on a second click, without sounding the step again', async () => {
      const { sequencer, store, sink } = await createRig(THREE);

      await click(part(card(sequencer, 1), '.name'));
      sink.clear();
      await click(part(card(sequencer, 1), '.name'));

      expect(store.getState().selectedStepId).toBeNull();
      expect(allInside(sequencer, '.card.selected')).toHaveLength(0);
      expect(sink.events.filter((event) => event.type === 'on')).toEqual([]);
    });

    it('selects a step from its block on the timeline as well', async () => {
      const { sequencer, store, ids } = await createRig(THREE);

      await click(inside(sequencer, '.block[data-event="2"]'));

      expect(store.getState().selectedStepId).toBe(ids()[2]);
    });

    it('keeps the selected block right when the selected step is moved to the end (SEQ-14)', async () => {
      const { sequencer, store, ids } = await createRig(THREE);
      await click(part(card(sequencer, 0), '.name'));
      const selected = ids()[0] ?? '';

      store.dispatch({ type: 'moveStep', stepId: selected, toIndex: 2 });
      store.dispatch({ type: 'setDuration', stepId: selected, duration: { num: 1, den: 1 } });
      await settled();

      expect(allInside(sequencer, '.block.selected').map((block) => block.dataset.event)).toEqual([
        '2',
      ]);
      expect(card(sequencer, 2).classList.contains('selected')).toBe(true);
    });
  });

  describe('length and other fields', () => {
    it('steps the length along the ladder with the buttons', async () => {
      const { sequencer, entries } = await createRig(THREE);

      await click(part(card(sequencer, 0), '[data-field="Length"] .more'));
      expect(entries()[0]).toBe('C maj 1 3');

      await click(part(card(sequencer, 0), '[data-field="Length"] .less'));
      await click(part(card(sequencer, 0), '[data-field="Length"] .less'));
      expect(entries()[0]).toBe('C maj 1/3 3');
      expect(part<HTMLInputElement>(card(sequencer, 0), '[data-field="Length"] input').value).toBe(
        '1/3',
      );
    });

    it('takes a typed length that is valid, also one off the ladder (SEQ-08)', async () => {
      const { sequencer, entries } = await createRig(THREE);

      await typeInto(
        part<HTMLInputElement>(card(sequencer, 1), '[data-field="Length"] input'),
        '3/8',
      );

      expect(entries()[1]).toBe('F maj 3/8 3');
    });

    it('puts the length back when what was typed is not one (SEQ-08)', async () => {
      const { sequencer, entries } = await createRig(THREE);
      const input = part<HTMLInputElement>(card(sequencer, 1), '[data-field="Length"] input');

      await typeInto(input, 'soon');

      expect(input.value).toBe('1/4');
      expect(entries()[1]).toBe('F maj 1/4 3');
    });

    it('follows the buttons again after something was typed (SEQ-08)', async () => {
      const { sequencer } = await createRig(THREE);
      const input = part<HTMLInputElement>(card(sequencer, 1), '[data-field="Length"] input');
      await typeInto(input, 'junk');

      await click(part(card(sequencer, 1), '[data-field="Length"] .more'));

      expect(input.value).toBe('1/3');
    });

    it('steps and types the octave of a chord, within the octaves the sequencer allows', async () => {
      const { sequencer, entries } = await createRig(THREE);
      const input = part<HTMLInputElement>(card(sequencer, 0), '[data-field="Octave"] input');

      await click(part(card(sequencer, 0), '[data-field="Octave"] .more'));
      expect(entries()[0]).toBe('C maj 1/2 4');

      await typeInto(input, '2');
      expect(entries()[0]).toBe('C maj 1/2 2');

      await typeInto(input, '9');
      expect(input.value).toBe('2');

      await typeInto(input, 'two');
      expect(input.value).toBe('2');

      await click(part(card(sequencer, 0), '[data-field="Octave"] .less'));
      await click(part(card(sequencer, 0), '[data-field="Octave"] .less'));
      expect(entries()[0]).toBe('C maj 1/2 1');
    });
  });

  describe('ties', () => {
    it('ties a step to the one before with "sus.", and the two share one block', async () => {
      const { sequencer, entries } = await createRig('C maj 1/2 3; C maj 1/2 3; G maj 1/2 3');

      await click(part(card(sequencer, 1), '.tie'));

      expect(entries()[1]).toBe('C maj 1/2 3 sus');
      expect(part(card(sequencer, 1), '.tie').getAttribute('aria-pressed')).toBe('true');
      expect(allInside(sequencer, '.block')).toHaveLength(2);
    });

    it('shows a tie that cannot take effect as struck out, and keeps it', async () => {
      const { sequencer, entries } = await createRig('C maj 1/2 3; G maj 1/2 3');

      await click(part(card(sequencer, 1), '.tie'));

      expect(entries()[1]).toBe('G maj 1/2 3 sus');
      expect(part(card(sequencer, 1), '.tie').classList.contains('ignored')).toBe(true);
      expect(allInside(sequencer, '.block')).toHaveLength(2);
    });
  });

  describe('duplicate and delete', () => {
    it('puts a copy right after the step, tie and all', async () => {
      const { sequencer, entries } = await createRig('C maj 1/2 3; C maj 1/4 4 sus; G maj 1/2 3');

      await click(part(card(sequencer, 1), '.duplicate'));

      expect(entries()).toEqual([
        'C maj 1/2 3',
        'C maj 1/4 4 sus',
        'C maj 1/4 4 sus',
        'G maj 1/2 3',
      ]);
      expect(allInside(sequencer, '.card')).toHaveLength(4);
    });

    it('removes the step, and the selection with it when it was selected', async () => {
      const { sequencer, store, entries } = await createRig(THREE);
      await click(part(card(sequencer, 1), '.name'));

      await click(part(card(sequencer, 1), '.delete'));

      expect(entries()).toEqual(['C maj 1/2 3', 'G dom7 1/4 3']);
      expect(store.getState().selectedStepId).toBeNull();
      expect(allInside(sequencer, '.block.selected')).toHaveLength(0);
    });
  });

  describe('tempo', () => {
    it('sets the tempo that is typed, within the range the sequencer allows', async () => {
      const { sequencer, store } = await createRig(THREE);
      const tempo = inside<HTMLInputElement>(sequencer, '.tempo');

      await typeInto(tempo, '92.5');
      expect(store.getState().tempoBpm).toBe(92.5);

      await typeInto(tempo, '900');
      expect(store.getState().tempoBpm).toBe(400);
      expect(tempo.value).toBe('400');
    });

    it('puts the tempo back when what was typed is not one', async () => {
      const { sequencer, store } = await createRig(THREE);
      const tempo = inside<HTMLInputElement>(sequencer, '.tempo');

      await typeInto(tempo, 'fast');

      expect(tempo.value).toBe('120');
      expect(store.getState().tempoBpm).toBe(120);
    });
  });

  describe('playing', () => {
    it('starts and stops through its session, and the button says which', async () => {
      const { sequencer, session } = await createRig(THREE);
      const play = inside<HTMLElement>(sequencer, '.play');

      await click(play);
      expect(session.getState().status).toBe('playing');
      expect(play.textContent?.trim()).toBe('Stop');
      expect(play.getAttribute('aria-pressed')).toBe('true');

      await click(play);
      expect(session.getState().status).toBe('stopped');
      expect(play.textContent?.trim()).toBe('Play');
    });

    it('marks the step that plays on its card and on the timeline, and leaves the selection alone', async () => {
      const { sequencer, store, transport, ids } = await createRig(THREE);
      await click(part(card(sequencer, 2), '.name'));
      store.dispatch({ type: 'selectStep', stepId: ids()[0] ?? null });

      await click(inside(sequencer, '.play'));
      transport.advance(0.6);
      await settled();

      expect(
        allInside<HTMLElement>(sequencer, '.card.playing').map((item) => item.dataset.step),
      ).toEqual([ids()[1]]);
      expect(allInside(sequencer, '.block.playing').map((block) => block.dataset.event)).toEqual([
        '1',
      ]);
      expect(store.getState().selectedStepId).toBe(ids()[0]);
    });

    it('cannot play without a session, and can still be edited', async () => {
      const { sequencer, entries } = await createRig(THREE);

      sequencer.session = null;
      await settled();

      expect(inside<HTMLButtonElement>(sequencer, '.play').disabled).toBe(true);
      await click(part(card(sequencer, 0), '.delete'));
      expect(entries()).toHaveLength(2);
    });
  });

  describe('moving a card', () => {
    it('moves a step with the arrow keys on its handle, and the handle keeps the focus', async () => {
      const { sequencer, entries, ids } = await createRig(THREE);
      const moved = ids()[0];
      const handle = part(card(sequencer, 0), '.handle');

      handle.focus();
      await userEvent.keyboard('{ArrowRight}');
      await settled();
      expect(entries()).toEqual(['F maj 1/4 3', 'C maj 1/2 3', 'G dom7 1/4 3']);
      expect(sequencer.shadowRoot?.activeElement?.closest<HTMLElement>('.card')?.dataset.step).toBe(
        moved,
      );

      await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowLeft}x');
      await settled();
      expect(entries()).toEqual(['F maj 1/4 3', 'C maj 1/2 3', 'G dom7 1/4 3']);
    });

    function drag(from: Element, onto: Element, side: 'before' | 'after'): void {
      const data = new DataTransfer();
      const box = onto.getBoundingClientRect();
      const at = {
        clientX: side === 'before' ? box.left + 3 : box.right - 3,
        clientY: box.top + 5,
        dataTransfer: data,
        bubbles: true,
        composed: true,
        cancelable: true,
      };
      part(from, '.handle').dispatchEvent(new DragEvent('dragstart', at));
      onto.dispatchEvent(new DragEvent('dragover', at));
      onto.dispatchEvent(new DragEvent('drop', at));
      part(from, '.handle').dispatchEvent(new DragEvent('dragend', at));
    }

    it('moves a dragged card to the side of the card it is dropped on', async () => {
      const { sequencer, entries } = await createRig(THREE);

      drag(card(sequencer, 0), card(sequencer, 2), 'after');
      await settled();
      expect(entries()).toEqual(['F maj 1/4 3', 'G dom7 1/4 3', 'C maj 1/2 3']);

      drag(card(sequencer, 2), card(sequencer, 0), 'before');
      await settled();
      expect(entries()).toEqual(['C maj 1/2 3', 'F maj 1/4 3', 'G dom7 1/4 3']);

      drag(card(sequencer, 0), card(sequencer, 2), 'before');
      await settled();
      expect(entries()).toEqual(['F maj 1/4 3', 'C maj 1/2 3', 'G dom7 1/4 3']);
    });

    it('shows where the card would land while it is dragged, and nothing once it is dropped', async () => {
      const { sequencer } = await createRig(THREE);
      const data = new DataTransfer();
      const target = card(sequencer, 2);
      const box = target.getBoundingClientRect();
      const at = {
        clientX: box.right - 3,
        clientY: box.top + 5,
        dataTransfer: data,
        bubbles: true,
        composed: true,
        cancelable: true,
      };

      part(card(sequencer, 0), '.handle').dispatchEvent(new DragEvent('dragstart', at));
      target.dispatchEvent(new DragEvent('dragover', at));
      await settled();
      expect(card(sequencer, 2).classList.contains('drop-after')).toBe(true);

      part(card(sequencer, 0), '.handle').dispatchEvent(new DragEvent('dragend', at));
      await settled();
      expect(allInside(sequencer, '.drop-after, .drop-before')).toHaveLength(0);
    });

    it('leaves the order alone when a card is dropped on itself, or something else is dragged over', async () => {
      const { sequencer, entries } = await createRig(THREE);

      drag(card(sequencer, 1), card(sequencer, 1), 'after');
      card(sequencer, 0).dispatchEvent(
        new DragEvent('dragover', {
          dataTransfer: new DataTransfer(),
          bubbles: true,
          cancelable: true,
        }),
      );
      await settled();

      expect(entries()).toEqual(['C maj 1/2 3', 'F maj 1/4 3', 'G dom7 1/4 3']);
      expect(allInside(sequencer, '.drop-after, .drop-before')).toHaveLength(0);
    });
  });

  describe('text in and out', () => {
    it('shows the sequence as text for export, after the comment the page gave', async () => {
      const { sequencer } = await createRig(THREE);
      sequencer.comment = 'Scale: C major';

      await click(inside(sequencer, '.export'));

      const dialog = inside<HTMLDialogElement>(sequencer, 'dialog');
      expect(dialog.open).toBe(true);
      expect(part<HTMLTextAreaElement>(dialog, 'textarea').value).toBe(
        `{*Scale: C major*} ${THREE}`,
      );

      await click(part(dialog, '.copy'));
      await click(part(dialog, '.close'));
      expect(allInside(sequencer, 'dialog')).toHaveLength(0);
    });

    it('writes no comment when the page gave none', async () => {
      const { sequencer } = await createRig(THREE);

      await click(inside(sequencer, '.export'));

      expect(inside<HTMLTextAreaElement>(sequencer, 'dialog textarea').value).toBe(THREE);
    });

    it('replaces the steps with the text that is pasted, and tells the page what it read', async () => {
      const { sequencer, entries } = await createRig(THREE);
      const imports = heard<SequenceImportDetail>('cf-sequence-import');

      await click(inside(sequencer, '.import'));
      const dialog = inside<HTMLDialogElement>(sequencer, 'dialog');
      await typeInto(
        part<HTMLTextAreaElement>(dialog, 'textarea'),
        '{*Scale: A minor*} A min 1/2 3; E dom7 1/2 3 sus',
      );
      expect(part(dialog, '.apply').textContent?.trim()).toBe('Import 2 steps');

      await click(part(dialog, '.apply'));

      expect(entries()).toEqual(['A min 1/2 3', 'E dom7 1/2 3 sus']);
      expect(imports).toEqual([{ steps: 2, parts: 1, comments: ['Scale: A minor'] }]);
      expect(allInside(sequencer, 'dialog')).toHaveLength(0);
    });

    it('names every entry it cannot read, and imports the ones it can', async () => {
      const { sequencer, entries } = await createRig(THREE);

      await click(inside(sequencer, '.import'));
      const dialog = inside<HTMLDialogElement>(sequencer, 'dialog');
      await typeInto(
        part<HTMLTextAreaElement>(dialog, 'textarea'),
        'A min 1/2 3; H7 whatever; D min 1/2 3',
      );

      expect(allInside<HTMLElement>(sequencer, '.issues li')).toHaveLength(1);
      expect(inside<HTMLElement>(sequencer, '.issues li').textContent).toContain('H7 whatever');
      expect(part(dialog, '.apply').textContent?.trim()).toBe('Import 2 steps');

      await click(part(dialog, '.apply'));
      expect(entries()).toEqual(['A min 1/2 3', 'D min 1/2 3']);
    });

    it('erases nothing when the text is empty or unreadable, or the dialog is cancelled', async () => {
      const { sequencer, entries } = await createRig(THREE);

      await click(inside(sequencer, '.import'));
      const dialog = inside<HTMLDialogElement>(sequencer, 'dialog');
      expect(part<HTMLButtonElement>(dialog, '.apply').disabled).toBe(true);
      expect(part(dialog, '.apply').textContent?.trim()).toBe('Nothing to import');

      await typeInto(part<HTMLTextAreaElement>(dialog, 'textarea'), 'not a chord at all');
      expect(part<HTMLButtonElement>(dialog, '.apply').disabled).toBe(true);
      await click(part(dialog, '.apply'));
      await click(part(dialog, '.close'));

      expect(entries()).toEqual(['C maj 1/2 3', 'F maj 1/4 3', 'G dom7 1/4 3']);
      expect(allInside(sequencer, 'dialog')).toHaveLength(0);
    });

    it('says "1 step" for one', async () => {
      const { sequencer } = await createRig();

      await click(inside(sequencer, '.import'));
      await typeInto(inside<HTMLTextAreaElement>(sequencer, 'dialog textarea'), 'C maj 1/2 3');

      expect(inside<HTMLElement>(sequencer, '.apply').textContent?.trim()).toBe('Import 1 step');
    });
  });

  it('follows another store when it is given one, and no longer the first', async () => {
    const { sequencer, store } = await createRig(THREE);
    const other = createStore(chordSequencerConfig());
    other.dispatch({
      type: 'replaceSteps',
      drafts: parseSequenceText('D min 1/1 3', chordKind).drafts,
    });

    sequencer.store = other;
    await settled();
    store.dispatch({ type: 'clearSteps' });
    await settled();

    expect(
      allInside<HTMLElement>(sequencer, '.name').map((name) => name.textContent?.trim()),
    ).toEqual(['D min']);
  });

  it('shares nothing with a second sequencer on the page (SEQ-06)', async () => {
    const one = await createRig(THREE, 'one');
    const two = await createRig('A min 1/1 3', 'two');

    await click(part(card(one.sequencer, 0), '.delete'));
    await click(part(card(two.sequencer, 0), '.name'));
    await click(inside(two.sequencer, '.play'));

    expect(one.entries()).toEqual(['F maj 1/4 3', 'G dom7 1/4 3']);
    expect(two.entries()).toEqual(['A min 1 3']);
    expect(one.store.getState().selectedStepId).toBeNull();
    expect(one.session.getState().status).toBe('stopped');
    expect(two.session.getState().status).toBe('playing');
    expect(
      formatFraction(activeSequence(two.store.getState()).steps[0]?.duration ?? { num: 0, den: 1 }),
    ).toBe('1');
  });
});
