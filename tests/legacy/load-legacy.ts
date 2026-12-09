/**
 * Runs the frozen legacy script (js/composer-tools.js) without a browser, so a
 * test can ask it what it would have done and compare that with the new core.
 *
 * The script is loaded into a node:vm context of its own; its top-level `var`
 * and `function` declarations become properties of that context. The legacy
 * code tests `x.constructor !== Array`, which only holds for arrays made in
 * the same context, so nothing but text crosses the border: a request goes in
 * as JSON and is parsed there, and the answer is written as JSON there and
 * parsed here.
 *
 * The legacy chord player keeps its data in the global `chord_list` but reads
 * the order of the chords, the selection and the tempo from the page through
 * d3. PAGE_STUB_SOURCE is the smallest page that answers those questions.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const LEGACY_SCRIPT_PATH: string = fileURLToPath(
  new URL('../../js/composer-tools.js', import.meta.url),
);

/**
 * Runs inside the legacy context, after the legacy script. Written as raw text
 * because it must be evaluated there, not here.
 */
const PAGE_STUB_SOURCE: string = String.raw`
(() => {
  // All the legacy code can learn about the page.
  const page = { order: [], selectedId: null, highlighted: [], tempoText: '120', log: [] };

  // What Tone.Transport was last told, and what the synth was asked to play.
  const transport = { position: 0, loopEnd: 0, scheduled: [] };
  const synth = { now: 0, attacks: [] };

  // The click handlers the legacy code hung on the page, by selector.
  const clickHandlers = new Map();

  const CHORD_LIST = '#chord-list';
  const CHORD_ITEMS = '#chord-list .chord-list-element';
  const EVERY_CARD = /^\.chord-list-element (?:div)?\.uk-card$/;
  const ONE_CARD = /^(?:#chord-list )?#(\S+) div\.uk-card$/;
  const TEMPO_FIELD = '.chord-player .chord-bpm';
  const SELECTED = 'chord-selected';

  // Where the buttons of a card are, below the card's list item.
  const CARD_BUTTONS = {
    select: '.chord-header .chord-text',
    sustain: '.chord-sustain',
    longer: '.chord-length .chord-add-value',
    shorter: '.chord-length .chord-reduce-value',
    higher: '.chord-octave .chord-add-value',
    lower: '.chord-octave .chord-reduce-value',
    duplicate: '.chord-actions .chord-duplicate',
    delete: '.chord-actions .chord-delete',
  };

  // A d3 selection of nothing: setters chain, getters answer with an empty text.
  const nothing = () => {
    const selection = {
      each: () => selection,
      on: () => selection,
      remove: () => selection,
      append: () => nothing(),
      html: (...given) => (given.length === 0 ? '' : selection),
      text: (...given) => (given.length === 0 ? '' : selection),
      attr: (...given) => (given.length < 2 ? '' : selection),
      style: (...given) => (given.length < 2 ? '' : selection),
      property: (...given) => (given.length < 2 ? '' : selection),
      classed: (...given) => (given.length < 2 ? false : selection),
    };
    return selection;
  };

  // The <ul> of chord cards: an appended item joins the order once it has an id.
  const chordList = () => ({
    ...nothing(),
    append: () => {
      const item = nothing();
      let id = null;
      item.attr = (name, value) => {
        if (name === 'id') {
          id = value;
          page.order.push(id);
        }
        return item;
      };
      item.remove = () => {
        page.order = page.order.filter((other) => other !== id);
        return item;
      };
      return item;
    },
  });

  // One card. Its "chord-selected" class is both the selection and the playback highlight.
  const card = (id) => ({
    ...nothing(),
    classed: (name, ...given) => {
      if (name !== SELECTED) {
        return nothing();
      }
      if (given.length === 0) {
        return page.selectedId === id;
      }
      if (given[0]) {
        page.selectedId = id;
        page.highlighted.push(id);
      } else if (page.selectedId === id) {
        page.selectedId = null;
      }
      return nothing();
    },
  });

  const everyCard = () => ({
    ...nothing(),
    classed: (name, ...given) => {
      if (name === SELECTED && given[0] === false) {
        page.selectedId = null;
      }
      return nothing();
    },
  });

  // Any other element: it keeps the click handler it is given, so that it can be pressed.
  const button = (selector) => ({
    ...nothing(),
    on: (eventName, handler) => {
      clickHandlers.set(selector, handler);
      return nothing();
    },
  });

  // What a click handler finds in "this": the chord name sits two levels inside
  // its card, and the card inside its list item.
  const clickedIn = (id) => {
    const listItem = { chordItemId: id };
    const cardElement = { cardId: id, parentElement: listItem };
    return { parentElement: { parentElement: cardElement } };
  };

  const press = (id, buttonName) => {
    clickHandlers.get('#' + id + ' ' + CARD_BUTTONS[buttonName]).call(clickedIn(id));
  };

  globalThis.d3 = {
    selectAll: (selector) => {
      if (selector === CHORD_ITEMS) {
        return { each: (visit) => page.order.forEach((id) => visit.call({ chordItemId: id })) };
      }
      return EVERY_CARD.test(selector) ? everyCard() : nothing();
    },
    select: (target) => {
      if (typeof target !== 'string') {
        return target.cardId === undefined
          ? { ...nothing(), attr: () => target.chordItemId }
          : card(target.cardId);
      }
      if (target === CHORD_LIST) {
        return chordList();
      }
      if (target === TEMPO_FIELD) {
        return { ...nothing(), property: () => page.tempoText };
      }
      const oneCard = ONE_CARD.exec(target);
      return oneCard === null ? button(target) : card(oneCard[1]);
    },
  };

  globalThis.console = { log: (...parts) => page.log.push(parts.join(' ')) };
  globalThis.window = {};
  globalThis.Mousetrap = { bind: () => undefined };
  globalThis.comptools_midi_player = { ready: false };
  globalThis.comptools_sound_player = {
    triggerAttackRelease: (notes, seconds) => {
      synth.attacks.push({ at: synth.now, notes: notes.slice(), seconds });
    },
  };
  globalThis.Tone = {
    Transport: {
      start: () => undefined,
      stop: () => undefined,
      cancel: () => {
        transport.scheduled = [];
      },
      schedule: (callback, at) => {
        transport.scheduled.push({ callback, at });
      },
      set position(seconds) {
        transport.position = seconds;
      },
      set loopEnd(seconds) {
        transport.loopEnd = seconds;
      },
      set loopStart(seconds) {},
      set loop(enabled) {},
    },
  };

  // A chord with exactly the members parse_chord_player and export_chords read.
  const plainChord = (chord) => ({
    elem_id: chord.id,
    my_root: chord.root,
    my_chord: chord.quality,
    sustain: chord.sustain,
    get_dur: () => chord.duration,
    get_oct: () => chord.octave,
  });

  const showChords = (chords, selectedId) => {
    globalThis.chord_list = chords.map(plainChord);
    page.order = chords.map((chord) => chord.id);
    page.selectedId = selectedId;
    page.highlighted = [];
    page.log = [];
  };

  const describeChords = () =>
    page.order.map((id) => {
      const chord = chord_list.get_obj_by_prop('elem_id', id);
      return {
        id,
        root: chord.my_root,
        quality: chord.my_chord,
        duration: chord.get_dur(),
        octave: chord.get_oct(),
        sustain: chord.sustain,
      };
    });

  const describeSchedule = (parsed) => ({
    events: parsed.events.map((event) => ({
      id: event.highlight_id,
      chordNotes: event.chord_notes,
      highlightNotes: event.highlight_notes,
      duration: event.duration,
      interval: event.interval,
      sustain: event.sustain,
    })),
    selectedChord: parsed.selected_chord,
    startPosition: parsed.start_position,
    totalDuration: parsed.total_duration,
  });

  // The real legacy player, wired the way index.html wires it.
  let chordPlayer = null;
  const player = () => {
    if (chordPlayer === null) {
      chordPlayer = new comptoolsChordPlayer('.chord-player');
      comptools_config.chord_player = chordPlayer;
      comptools_config.chord_builder = { set_note_chord: () => undefined };
      comptools_config.instrument_glue = {
        objArray: [],
        funHighlightChordListElementNotes: () => null,
      };
    }
    return chordPlayer;
  };

  // Seconds from the start position to a scheduled point, going round the loop.
  const waitFor = (at) => {
    const ahead = at - transport.position;
    return ahead < 0 ? ahead + transport.loopEnd : ahead;
  };

  // Presses play, lets the transport go round the loop once, and presses stop.
  const playOneLoop = (tempo) => {
    const legacyPlayer = player();
    page.tempoText = String(tempo);
    synth.attacks = [];
    transport.position = 0;
    transport.loopEnd = 0;
    transport.scheduled = [];
    legacyPlayer.playing = false;
    legacyPlayer.togglePlay();
    const playingFlag = legacyPlayer.playing;
    const scheduledAt = transport.scheduled.map((scheduled) => scheduled.at);
    const inPlayingOrder = transport.scheduled
      .map((scheduled) => ({ callback: scheduled.callback, wait: waitFor(scheduled.at) }))
      .sort((a, b) => a.wait - b.wait);
    for (const scheduled of inPlayingOrder) {
      synth.now = scheduled.wait;
      scheduled.callback(scheduled.wait);
    }
    if (legacyPlayer.playing) {
      legacyPlayer.togglePlay();
    }
    return {
      playingFlag,
      startPosition: transport.position,
      loopLength: transport.loopEnd,
      scheduledAt,
      attacks: synth.attacks,
      highlighted: page.highlighted,
      selectedAfterwards: page.selectedId,
    };
  };

  const requests = {
    read: ({ name }) => globalThis[name],

    chordNotes: ({ root, quality, octave }) => get_chord_notes(root, quality, octave),

    chordNoteNames: ({ root, quality }) => get_chord(root, quality),

    // What comptoolsTheory.get_scale_data puts on the page: get_scale, then flats where the circle asks for them.
    theoryScale: ({ root, scale, useFlats }) => {
      const data = get_scale(root, scale);
      return {
        notes: useFlats ? sharps2flats(data.notes) : data.notes,
        missingDegrees: data.missing_degrees,
      };
    },

    // What processTuningString makes of a tuning, as the MIDI notes of its strings in the order written.
    tuningNotes: ({ tuning }) => {
      const notes = [];
      // The legacy loop leaves this shared pattern half-way through a text when it throws.
      note_tuning_parser_g.lastIndex = 0;
      let match = note_tuning_parser_g.exec(tuning);
      while (match !== null) {
        notes.push(get_semitone_distance(flats2sharps(match[0])) + 11);
        match = note_tuning_parser_g.exec(tuning);
      }
      return notes;
    },

    // The expression the legacy MIDI player uses in sendOnOffMessage and its siblings.
    midiByte: ({ note }) => get_semitone_distance(note) + 11,

    durationInSeconds: ({ text, tempo }) => {
      comptools_config.tempo = tempo;
      return get_duration_in_seconds(text);
    },

    schedule: ({ chords, selectedId, tempo }) => {
      comptools_config.tempo = tempo;
      showChords(chords, selectedId);
      return describeSchedule(parse_chord_player());
    },

    exportText: ({ chords, theory }) => {
      showChords(chords, null);
      comptools_config.theory = theory;
      return player().export_chords();
    },

    importText: ({ text }) => {
      showChords([], null);
      player().import_chords(text);
      return { chords: describeChords(), log: page.log };
    },

    stepDuration: ({ duration, direction }) => {
      showChords([], null);
      player().import_chords('C maj ' + duration + ' 3');
      chord_list[0].updateDuration(direction);
      return chord_list[0].get_dur();
    },

    playLoop: ({ chords, selectedId, tempo }) => {
      showChords(chords, selectedId);
      return playOneLoop(tempo);
    },

    // Imports the text, so that the cards are real legacy objects, then presses buttons.
    edit: ({ text, edits }) => {
      showChords([], null);
      player().import_chords(text);
      for (const edit of edits) {
        if (edit.button === 'add') {
          add_chord_to_player(edit.root, edit.quality);
        } else {
          press(page.order[edit.index], edit.button);
        }
      }
      return { chords: describeChords(), selectedIndex: parse_chord_player().selected_chord };
    },

    // The tempo is read from the page each time play is pressed, before anything else.
    tempoField: ({ text }) => {
      showChords([], null);
      playOneLoop(text);
      return comptools_config.tempo;
    },
  };

  globalThis.legacyRequest = (kind, requestJson) => {
    try {
      return JSON.stringify({ value: requests[kind](JSON.parse(requestJson)) });
    } catch (error) {
      return JSON.stringify({ error: String(error) });
    }
  };
})();
`;

/** One chord card of the legacy chord player. */
export interface LegacyChord {
  /** The id of the card's list item, e.g. "chord-list-item-3". */
  readonly id: string;
  /** The root written with sharps, e.g. "C#". */
  readonly root: string;
  /** A key of the legacy chord_structures table, e.g. "min7". */
  readonly quality: string;
  /** One of the legacy CHORD_LENGTHS, e.g. "1/4". */
  readonly duration: string;
  readonly octave: number;
  /** The "sus." switch of the card. */
  readonly sustain: boolean;
}

/** One entry of the list parse_chord_player returns: there is one per chord, in playing order. */
export interface LegacyPlayEvent {
  readonly id: string;
  /** What get_chord_notes gave, e.g. ["C3", "E3", "G3"]. */
  readonly chordNotes: readonly string[];
  /** What get_chord gave, e.g. ["C", "E", "G"]. */
  readonly highlightNotes: readonly string[];
  /** Seconds the chord sounds: its own length plus the chords sustained onto it. */
  readonly duration: number;
  /** Seconds until the next entry: the chord's own length. */
  readonly interval: number;
  /** True when the chord only extends the one before it and is not struck. */
  readonly sustain: boolean;
}

/** What parse_chord_player returns. */
export interface LegacySchedule {
  readonly events: readonly LegacyPlayEvent[];
  /** Index of the selected chord, or -1. */
  readonly selectedChord: number;
  /** Seconds from the start of the loop to the selected chord. */
  readonly startPosition: number;
  /** Length of the loop in seconds. */
  readonly totalDuration: number;
}

/** What import_chords made of a text. */
export interface LegacyImport {
  readonly chords: readonly LegacyChord[];
  /** What the legacy code wrote to the console while importing. */
  readonly log: readonly string[];
}

/** The scale the legacy theory widget holds; both are "none" until the user picks one. */
export interface LegacyScale {
  readonly root: string;
  readonly scale: string;
}

/** One chord the legacy player handed to the synth. */
export interface LegacyAttack {
  /** Seconds after playback started. */
  readonly at: number;
  readonly notes: readonly string[];
  /** Seconds the synth was asked to hold the chord. */
  readonly seconds: number;
}

/** One pass of the legacy player round its loop, from pressing play to pressing stop. */
export interface LegacyLoop {
  /** The player's own "playing" flag right after play was pressed. */
  readonly playingFlag: boolean;
  /** Where the transport was put, in seconds from the start of the loop. */
  readonly startPosition: number;
  readonly loopLength: number;
  /** The points of the loop, in seconds, at which a callback was scheduled, in scheduling order. */
  readonly scheduledAt: readonly number[];
  readonly attacks: readonly LegacyAttack[];
  /** The ids of the cards the playback highlight visited, in order. */
  readonly highlighted: readonly string[];
  /** The card left selected when playback stopped. */
  readonly selectedAfterwards: string | null;
}

/** The buttons of one chord card. */
export type LegacyCardButton =
  | 'select'
  | 'sustain'
  | 'longer'
  | 'shorter'
  | 'higher'
  | 'lower'
  | 'duplicate'
  | 'delete';

/** One press of a button: "add chord" of the chord builder, or a button of the card at an index. */
export type LegacyEdit =
  | { readonly button: 'add'; readonly root: string; readonly quality: string }
  | { readonly button: LegacyCardButton; readonly index: number };

/** The chord list after some buttons were pressed. */
export interface LegacyEdited {
  readonly chords: readonly LegacyChord[];
  /** Index of the selected card, or -1. */
  readonly selectedIndex: number;
}

/** Where a chord list is played from, and how fast. */
export interface LegacyPlayOptions {
  readonly selectedId: string | null;
  readonly tempoBpm: number;
}

/** A scale as the legacy theory widget holds it. */
export interface LegacyTheoryScale {
  readonly notes: readonly string[];
  /** The degrees a pentatonic scale leaves out, counted from 1. */
  readonly missingDegrees: readonly number[];
}

/** The legacy script, as far as the parity tests question it. */
export interface LegacyApp {
  /** A top-level variable of the script, e.g. "chord_structures". */
  read(name: string): unknown;
  /** get_chord_notes: the notes of a chord with octaves, e.g. ["C3", "E3", "G3"]. */
  chordNotes(root: string, quality: string, octave: number): readonly string[];
  /** get_chord: the notes of a chord without octaves, e.g. ["C", "E", "G"]. */
  chordNoteNames(root: string, quality: string): readonly string[];
  /**
   * The scale the legacy theory widget shows for a key of its circle of
   * fifths: get_scale, with sharps turned into flats for the keys the circle
   * marks as flat.
   */
  theoryScale(root: string, scale: string, useFlats: boolean): LegacyTheoryScale;
  /** The MIDI notes the legacy fretboard gives the strings of a tuning, in the order written. */
  tuningNotes(tuning: string): readonly number[];
  /** The note byte the legacy MIDI player sends for a name such as "C#3". */
  midiByte(note: string): number;
  /** get_duration_in_seconds for a length such as "1/4" at the given tempo. */
  durationInSeconds(text: string, tempoBpm: number): number;
  /** parse_chord_player for the given cards. */
  parseChordPlayer(chords: readonly LegacyChord[], options: LegacyPlayOptions): LegacySchedule;
  /** export_chords of the real legacy player for the given cards. */
  exportChords(chords: readonly LegacyChord[], scale: LegacyScale): string;
  /** import_chords of the real legacy player, and the cards it made. */
  importChords(text: string): LegacyImport;
  /** The length a real legacy card shows after one press of its longer (1) or shorter (-1) button. */
  stepChordDuration(duration: string, direction: 1 | -1): string;
  /** togglePlay of the real legacy player, with every scheduled callback fired once. */
  playOneLoop(chords: readonly LegacyChord[], options: LegacyPlayOptions): LegacyLoop;
  /** Imports the text into the real legacy player, then presses the given buttons in order. */
  editChords(text: string, edits: readonly LegacyEdit[]): LegacyEdited;
  /**
   * The tempo the legacy player works with after play is pressed with the given
   * text in its tempo field; null when it ends up with NaN.
   */
  tempoFromField(text: string): number | null;
}

type Reply = { readonly value?: unknown } | { readonly error: string };

/** Loads the legacy script into a fresh context. */
export function loadLegacy(): LegacyApp {
  const context = vm.createContext({});
  vm.runInContext(readFileSync(LEGACY_SCRIPT_PATH, 'utf8'), context, {
    filename: LEGACY_SCRIPT_PATH,
  });
  vm.runInContext(PAGE_STUB_SOURCE, context, { filename: 'legacy-page-stub.js' });

  function ask<T>(kind: string, request: object): T {
    const requestJson = JSON.stringify(request);
    const call = `legacyRequest(${JSON.stringify(kind)}, ${JSON.stringify(requestJson)})`;
    const replyJson: unknown = vm.runInContext(call, context);
    if (typeof replyJson !== 'string') {
      throw new Error(`The legacy context gave no answer to "${kind}"`);
    }
    const reply: Reply = JSON.parse(replyJson);
    if ('error' in reply) {
      throw new Error(`The legacy script failed on "${kind}": ${reply.error}`);
    }
    // JSON carries no types: the stub writes each answer in the shape its caller names.
    return reply.value as T;
  }

  return {
    read: (name) => ask('read', { name }),
    chordNotes: (root, quality, octave) => ask('chordNotes', { root, quality, octave }),
    chordNoteNames: (root, quality) => ask('chordNoteNames', { root, quality }),
    theoryScale: (root, scale, useFlats) => ask('theoryScale', { root, scale, useFlats }),
    tuningNotes: (tuning) => ask('tuningNotes', { tuning }),
    midiByte: (note) => ask('midiByte', { note }),
    durationInSeconds: (text, tempoBpm) => ask('durationInSeconds', { text, tempo: tempoBpm }),
    parseChordPlayer: (chords, options) =>
      ask('schedule', { chords, selectedId: options.selectedId, tempo: options.tempoBpm }),
    exportChords: (chords, scale) => ask('exportText', { chords, theory: scale }),
    importChords: (text) => ask('importText', { text }),
    stepChordDuration: (duration, direction) => ask('stepDuration', { duration, direction }),
    playOneLoop: (chords, options) =>
      ask('playLoop', { chords, selectedId: options.selectedId, tempo: options.tempoBpm }),
    editChords: (text, edits) => ask('edit', { text, edits }),
    tempoFromField: (text) => ask('tempoField', { text }),
  };
}
