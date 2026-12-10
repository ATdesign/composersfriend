import { html } from 'lit';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createPlayer,
  createRecorder,
  createSession,
  createStore,
  duration,
  type NotePayload,
  noteKind,
  noteSequencerConfig,
  parsePartsText,
  type Recorder,
  type Session,
  type Store,
} from '../../core/index.ts';
import { createFakeTransport, createRecordingSink } from '../../core/testing/index.ts';
import type { CfSequencer, SequenceImportDetail } from '../index.ts';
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
  readonly sequencer: CfSequencer<NotePayload>;
  readonly store: Store<NotePayload>;
  readonly session: Session;
  readonly recorder: Recorder<NotePayload>;
  /** The time the sequencer reads for a take, in milliseconds. A test sets it. */
  readonly clock: { ms: number };
  /** Every part of the store as text, one entry per step. */
  parts(): string[][];
  /** The names on the cards that are shown. */
  cards(): string[];
}

/**
 * A sequencer of single notes on the page, with a recorder and a clock a test
 * sets by hand. The text may hold several parts.
 */
async function createRig(text: string = '', attributes: string = 'parts rests'): Promise<Rig> {
  const store = createStore(noteSequencerConfig());
  if (text !== '') {
    store.dispatch({
      type: 'replaceSequences',
      sequences: parsePartsText(text, noteKind).map((part) => ({ drafts: part.drafts })),
    });
  }
  const player = createPlayer({
    store,
    transport: createFakeTransport(),
    sinks: [createRecordingSink()],
  });
  const recorder = createRecorder({ store, grid: duration(1, 16) });
  const session = createSession(player, recorder);
  const clock = { ms: 0 };
  await mount(`<cf-sequencer ${attributes}></cf-sequencer>`);
  const sequencer = the<CfSequencer<NotePayload>>('cf-sequencer');
  sequencer.store = store;
  sequencer.session = session;
  sequencer.recorder = recorder;
  sequencer.clock = () => clock.ms;
  await settled();
  return {
    sequencer,
    store,
    session,
    recorder,
    clock,
    parts: () =>
      store
        .getState()
        .sequences.map((sequence) =>
          sequence.steps.map((step) => noteKind.textCodec.formatEntry(step)),
        ),
    cards: () =>
      allInside<HTMLElement>(sequencer, '.card .name').map(
        (name) => name.textContent?.trim() ?? '',
      ),
  };
}

function text(of: Element, selector: string): string {
  return inside<HTMLElement>(of, selector).textContent?.trim().replace(/\s+/g, ' ') ?? '';
}

async function choosePart(sequencer: Element, index: number): Promise<void> {
  const menu = inside<HTMLSelectElement>(sequencer, '.part');
  menu.value = menu.options[index]?.value ?? '';
  menu.dispatchEvent(new Event('change'));
  await settled();
}

async function typeText(sequencer: Element, value: string): Promise<void> {
  const field = inside<HTMLTextAreaElement>(sequencer, 'dialog textarea');
  field.value = value;
  field.dispatchEvent(new Event('input'));
  await settled();
}

const TWO_PARTS = 'C4 1/4; D4 1/4 | E4 1/2';

describe('<cf-sequencer> without the extras', () => {
  it('has no controls for parts, no rest switch and no Record button unless asked', async () => {
    const { sequencer } = await createRig('C4 1/4', '');
    sequencer.recorder = null;
    await settled();

    expect(allInside(sequencer, '.part, .add-part, .rest-switch, .record')).toHaveLength(0);
  });

  it('writes out and takes in the one part it shows', async () => {
    const { sequencer, parts } = await createRig(TWO_PARTS, '');

    await click(inside(sequencer, '.export'));
    expect(inside<HTMLTextAreaElement>(sequencer, 'dialog textarea').value).toBe('C4 1/4; D4 1/4');
    await click(inside(sequencer, 'dialog .close'));
    await click(inside(sequencer, '.import'));
    await typeText(sequencer, 'G4 1/8');
    await click(inside(sequencer, '.apply'));

    expect(parts()).toEqual([['G4 1/8'], ['E4 1/2']]);
  });
});

describe('<cf-sequencer parts>', () => {
  it('lists the parts by their place and shows the cards of the one in use', async () => {
    const { sequencer, cards } = await createRig(TWO_PARTS);
    const menu = inside<HTMLSelectElement>(sequencer, '.part');

    expect([...menu.options].map((option) => option.textContent?.trim())).toEqual(['1', '2']);
    expect(menu.selectedIndex).toBe(0);
    expect(cards()).toEqual(['C4', 'D4']);
  });

  it('shows another part when it is chosen in the menu', async () => {
    const { sequencer, store, cards } = await createRig(TWO_PARTS);

    await choosePart(sequencer, 1);

    expect(cards()).toEqual(['E4']);
    expect(store.getState().activeSequenceId).toBe(store.getState().sequences[1]?.id);
  });

  it('adds an empty part and shows it', async () => {
    const { sequencer, parts, cards } = await createRig(TWO_PARTS);

    await click(inside(sequencer, '.add-part'));

    expect(parts()).toEqual([['C4 1/4', 'D4 1/4'], ['E4 1/2'], []]);
    expect(inside<HTMLSelectElement>(sequencer, '.part').selectedIndex).toBe(2);
    expect(cards()).toEqual([]);
    expect(text(sequencer, '.empty')).toBe('No steps yet.');
  });

  it('copies the part in use, and shows the copy', async () => {
    const { sequencer, parts } = await createRig(TWO_PARTS);

    await click(inside(sequencer, '.duplicate-part'));

    expect(parts()).toContainEqual(['C4 1/4', 'D4 1/4']);
    expect(parts().filter((part) => part.join() === 'C4 1/4,D4 1/4')).toHaveLength(2);
    expect(inside<HTMLSelectElement>(sequencer, '.part').options).toHaveLength(3);
  });

  it('removes the part in use, and only empties the last one', async () => {
    const { sequencer, parts } = await createRig(TWO_PARTS);

    await click(inside(sequencer, '.remove-part'));
    expect(parts()).toEqual([['E4 1/2']]);

    await click(inside(sequencer, '.remove-part'));
    expect(parts()).toEqual([[]]);
    expect(inside<HTMLSelectElement>(sequencer, '.part').options).toHaveLength(1);
  });

  it('writes out all the parts, with a bar between them', async () => {
    const { sequencer } = await createRig(TWO_PARTS);
    sequencer.comment = 'Key: C major';
    await choosePart(sequencer, 1);

    await click(inside(sequencer, '.export'));

    expect(inside<HTMLTextAreaElement>(sequencer, 'dialog textarea').value).toBe(
      '{*Key: C major*} C4 1/4; D4 1/4 | E4 1/2',
    );
  });

  it('takes in text of several parts in place of all the parts it had', async () => {
    const { sequencer, parts, cards } = await createRig(TWO_PARTS);
    const imports = heard<SequenceImportDetail>('cf-sequence-import');

    await click(inside(sequencer, '.import'));
    await typeText(sequencer, '{*one*} A4 1/8; B4 1/8 rest | {*two*} C5 1/4 | D5 1/4 sus');

    expect(text(sequencer, '.apply')).toBe('Import 4 steps in 3 parts');
    await click(inside(sequencer, '.apply'));

    expect(parts()).toEqual([['A4 1/8', 'B4 1/8 rest'], ['C5 1/4'], ['D5 1/4 sus']]);
    expect(cards()).toEqual(['A4', 'B4']);
    expect(imports).toEqual([{ steps: 4, parts: 3, comments: ['one', 'two'] }]);
    expect(allInside(sequencer, 'dialog')).toHaveLength(0);
  });

  it('says in which part an entry could not be read, and takes in the rest', async () => {
    const { sequencer, parts } = await createRig(TWO_PARTS);

    await click(inside(sequencer, '.import'));
    await typeText(sequencer, 'A4 1/8 | H9 1/4; C5 1/4');

    expect(text(sequencer, '.issues li')).toContain('Part 2, “H9 1/4”');
    expect(text(sequencer, '.apply')).toBe('Import 2 steps in 2 parts');
    await click(inside(sequencer, '.apply'));
    expect(parts()).toEqual([['A4 1/8'], ['C5 1/4']]);
  });

  it('does not name the part of a mistake in text that has only one', async () => {
    const { sequencer } = await createRig();

    await click(inside(sequencer, '.import'));
    await typeText(sequencer, 'H9 1/4; C5 1/4');

    expect(text(sequencer, '.issues li')).toMatch(/^“H9 1\/4”/);
    expect(text(sequencer, '.apply')).toBe('Import 1 step');
  });

  it('takes in nothing from text without a step, however many bars it has', async () => {
    const { sequencer, parts } = await createRig(TWO_PARTS);

    await click(inside(sequencer, '.import'));
    await typeText(sequencer, ' | | ');

    expect(inside<HTMLButtonElement>(sequencer, '.apply').disabled).toBe(true);
    expect(text(sequencer, '.apply')).toBe('Nothing to import');
    expect(parts()).toEqual([['C4 1/4', 'D4 1/4'], ['E4 1/2']]);
  });
});

describe('<cf-sequencer> with a picture for its cards', () => {
  it('has no picture on a card unless the page gives one', async () => {
    const { sequencer } = await createRig('C4 1/4');

    expect(allInside(sequencer, '.picture')).toHaveLength(0);
    expect(inside<HTMLElement>(sequencer, '.cards').classList.contains('pictured')).toBe(false);
  });

  it('draws the page’s picture of each step on its card, between the name and the length', async () => {
    const { sequencer, store } = await createRig('C4 1/4; D4 1/8 rest');
    sequencer.cardPicture = (step) =>
      html`<b class="drawn">${step.payload.pitch} ${step.duration.num}/${step.duration.den} ${step.rest ? 'rest' : 'note'}</b>`;
    await settled();
    const drawn = (): string[] =>
      allInside<HTMLElement>(sequencer, '.card .picture .drawn').map(
        (each) => each.textContent ?? '',
      );

    expect(drawn()).toEqual(['60 1/4 note', '62 1/8 rest']);
    expect(inside<HTMLElement>(sequencer, '.cards').classList.contains('pictured')).toBe(true);
    // Under the head of the card, above its fields.
    const card = inside<HTMLElement>(sequencer, '.card');
    expect([...card.children].map((child) => child.className.split(' ')[0])).toEqual([
      'head',
      'picture',
      'field',
      'actions',
    ]);

    // The picture is drawn again when its step changes.
    const first = store.getState().sequences[0]?.steps[0];
    store.dispatch({ type: 'toggleRest', stepId: first?.id ?? '' });
    await settled();
    expect(drawn()).toEqual(['60 1/4 rest', '62 1/8 rest']);
  });

  it('keeps the picture small and in the middle of the card, however wide the card is', async () => {
    const { sequencer } = await createRig('C4 1/4');
    sequencer.cardPicture = () =>
      html`<div class="drawn" style="height: 20px; background: silver"></div>`;
    await settled();
    const card = inside<HTMLElement>(sequencer, '.card').getBoundingClientRect();
    const picture = inside<HTMLElement>(sequencer, '.picture').getBoundingClientRect();

    expect(picture.width).toBe(130);
    expect(picture.left + picture.width / 2).toBeCloseTo(card.left + card.width / 2, 0);

    // A page whose picture is a wide one says how wide.
    sequencer.style.setProperty('--cf-card-picture-width', '180px');
    await settled();
    expect(inside<HTMLElement>(sequencer, '.picture').getBoundingClientRect().width).toBe(180);
  });

  it('gives cards with a picture more room, so that fewer stand in a row', async () => {
    const { sequencer } = await createRig('C4 1/4; D4 1/4');
    const width = (): number =>
      inside<HTMLElement>(sequencer, '.card').getBoundingClientRect().width;
    const plain = width();

    sequencer.cardPicture = () => html`<i></i>`;
    await settled();

    expect(width()).toBeGreaterThanOrEqual(200);
    expect(width()).toBeGreaterThanOrEqual(plain);
  });
});

describe('<cf-sequencer rests>', () => {
  it('turns a step into a rest and back with the switch on its card', async () => {
    const { sequencer, parts } = await createRig('C4 1/4; D4 1/4');
    const firstSwitch = (): HTMLElement => inside<HTMLElement>(sequencer, '.card .rest-switch');

    expect(firstSwitch().getAttribute('aria-pressed')).toBe('false');
    await click(firstSwitch());

    expect(parts()[0]).toEqual(['C4 1/4 rest', 'D4 1/4']);
    expect(firstSwitch().getAttribute('aria-pressed')).toBe('true');
    expect(inside<HTMLElement>(sequencer, '.card').classList.contains('rest')).toBe(true);
    expect(inside(sequencer, '.block').classList.contains('rest')).toBe(true);
    expect(allInside(sequencer, '.card.rest')).toHaveLength(1);

    await click(firstSwitch());
    expect(parts()[0]).toEqual(['C4 1/4', 'D4 1/4']);
    expect(allInside(sequencer, '.card.rest')).toHaveLength(0);
  });
});

describe('<cf-sequencer> with a recorder', () => {
  it('starts a take with the Record button, and holds Play back while it runs', async () => {
    const { sequencer, session } = await createRig();
    const record = (): HTMLButtonElement => inside<HTMLButtonElement>(sequencer, '.record');

    expect(text(sequencer, '.record')).toBe('Record');
    expect(record().getAttribute('aria-pressed')).toBe('false');
    await click(record());

    expect(session.getState().status).toBe('recording');
    expect(text(sequencer, '.record')).toBe('Stop recording');
    expect(record().getAttribute('aria-pressed')).toBe('true');
    expect(inside<HTMLButtonElement>(sequencer, '.play').disabled).toBe(true);
    expect(text(sequencer, '.recording')).toBe('Recording: 0 notes so far.');
  });

  it('shows the take while it is played, as it would be written down at that moment', async () => {
    const { sequencer, recorder, clock, parts } = await createRig();
    const take = (): string[] =>
      allInside<HTMLElement>(sequencer, '.take li').map(
        (step) => step.textContent?.trim().replace(/\s+/g, ' ') ?? '',
      );
    await click(inside(sequencer, '.record'));

    // At 120 beats a minute a quarter note lasts 500 ms.
    recorder.noteOn(60, 1000);
    clock.ms = 1500;
    recorder.noteOff(60, 1500);
    await settled();
    expect(take()).toEqual(['C4 1/4']);
    expect(text(sequencer, '.recording')).toBe('Recording: 1 note so far.');

    recorder.noteOn(62, 1500);
    recorder.noteOff(62, 1750);
    recorder.noteOn(64, 2000);
    clock.ms = 2500;
    await settled();

    // The last key is still down: it is as long as the clock says by now.
    expect(take()).toEqual(['C4 1/4', 'D4 1/8', 'rest 1/8', 'E4 1/4']);
    expect(allInside(sequencer, '.take li.rest')).toHaveLength(1);
    expect(parts()).toEqual([[]]);
  });

  it('writes the take into the part when Record is pressed again, timed by its clock', async () => {
    const { sequencer, recorder, session, clock, parts, cards } = await createRig('G4 1/4');
    await click(inside(sequencer, '.record'));
    recorder.noteOn(60, 1000);
    recorder.noteOff(60, 1250);
    recorder.noteOn(62, 1500);

    clock.ms = 2500;
    await click(inside(sequencer, '.record'));

    expect(session.getState().status).toBe('stopped');
    expect(parts()).toEqual([['G4 1/4', 'C4 1/8', 'B4 1/8 rest', 'D4 1/2']]);
    expect(cards()).toEqual(['G4', 'C4', 'B4', 'D4']);
    expect(allInside(sequencer, '.take, .recording')).toHaveLength(0);
    expect(text(sequencer, '.record')).toBe('Record');
  });

  it('marks a tied step of the take', async () => {
    const { sequencer, recorder, clock } = await createRig();
    await click(inside(sequencer, '.record'));

    // Five sixteenths are no length of their own: a quarter and a tied sixteenth.
    recorder.noteOn(60, 0);
    recorder.noteOff(60, 625);
    clock.ms = 625;
    await settled();

    expect(
      allInside<HTMLElement>(sequencer, '.take li').map((step) =>
        step.textContent?.trim().replace(/\s+/g, ' '),
      ),
    ).toEqual(['C4 1/4', 'C4 1/16 sus.']);
  });

  it('draws the take of any recorder: a step that says nothing but its note is shown by its name', async () => {
    const { sequencer, recorder } = await createRig();
    // A recorder of another make: its steps carry no length, tie or rest of their own.
    sequencer.recorder = {
      ...recorder,
      getState: () => ({ status: 'recording', capturedNotes: 1, heldNotes: 0 }),
      takeSoFar: () => [{ payload: { pitch: 67 } }],
    };
    await settled();

    expect(
      allInside<HTMLElement>(sequencer, '.take li').map((step) => step.textContent?.trim()),
    ).toEqual(['G4']);
    expect(allInside(sequencer, '.take li.rest')).toHaveLength(0);
  });

  it('says what stands in the way of a take in place of starting one', async () => {
    const { sequencer, session } = await createRig();
    sequencer.recordBlocked = 'Turn MIDI input on first.';
    await settled();

    await click(inside(sequencer, '.record'));

    expect(session.getState().status).toBe('stopped');
    expect(text(sequencer, '.notice')).toBe('Turn MIDI input on first.');

    sequencer.recordBlocked = null;
    await settled();
    expect(allInside(sequencer, '.notice')).toHaveLength(0);
    await click(inside(sequencer, '.record'));
    expect(session.getState().status).toBe('recording');
  });

  it('reads the reason from an attribute too', async () => {
    const { sequencer } = await createRig('', 'record-blocked="No input."');

    await click(inside(sequencer, '.record'));

    expect(text(sequencer, '.notice')).toBe('No input.');
  });

  it('still ends a take that runs when a new one could not be started', async () => {
    const { sequencer, session } = await createRig();
    await click(inside(sequencer, '.record'));
    sequencer.recordBlocked = 'The input was turned off.';
    await settled();

    await click(inside(sequencer, '.record'));

    expect(session.getState().status).toBe('stopped');
    expect(allInside(sequencer, '.notice')).toHaveLength(0);
  });

  it('holds Record back while the sequence plays', async () => {
    const { sequencer, session } = await createRig('C4 1/4');

    session.play();
    await settled();

    expect(inside<HTMLButtonElement>(sequencer, '.record').disabled).toBe(true);
    expect(inside<HTMLButtonElement>(sequencer, '.play').disabled).toBe(false);
  });

  it('says so when a take is too long to be written down, and keeps the part as it was', async () => {
    const { sequencer, recorder, session, clock, parts } = await createRig('G4 1/4');
    await click(inside(sequencer, '.record'));
    recorder.noteOn(60, 0);

    // Days later by the clock: no take, but two clocks mixed up.
    clock.ms = 1e9;
    await settled();
    expect(allInside(sequencer, '.take li')).toHaveLength(0);
    await click(inside(sequencer, '.record'));

    expect(text(sequencer, '.notice')).toContain('too long');
    expect(session.getState().status).toBe('stopped');
    expect(parts()).toEqual([['G4 1/4']]);

    await click(inside(sequencer, '.record'));
    expect(allInside(sequencer, '.notice')).toHaveLength(0);
    expect(session.getState().status).toBe('recording');
  });

  it('times a take on the clock of the page unless it is given another', async () => {
    await mount('<cf-sequencer></cf-sequencer>');
    const before = performance.now();

    const read = the<CfSequencer>('cf-sequencer').clock();

    expect(read).toBeGreaterThanOrEqual(before);
    expect(read).toBeLessThanOrEqual(performance.now());
  });
});
