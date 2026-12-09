/**
 * Text import and export of sequences.
 *
 * The format is the one both legacy apps write: entries separated by ";",
 * parts separated by "|", and "{* ... *}" comments anywhere. What one entry
 * means is left to the step kind's text codec; this module only finds the
 * entries, so it serves chords and single notes alike.
 */

import type {
  ParsedSequenceText,
  Sequence,
  Step,
  StepDraft,
  StepKind,
  TextIssue,
} from './types.ts';

const ENTRY_SEPARATOR = ';';
const PART_SEPARATOR = '|';
const WHITESPACE_RUN = /\s+/g;
const COMMENT_OPEN = '{*';
const COMMENT_CLOSE = '*}';

/** A stretch of a text, from start up to but not including end. */
interface Stretch {
  readonly start: number;
  readonly end: number;
}

/** How a sequence is written out. */
export interface FormatTextOptions {
  /** Written first as "{*comment*}". A blank comment is left out. */
  readonly comment?: string;
}

/**
 * Reads the text of one sequence. Entries the kind cannot read are reported as
 * issues and left out; no input makes this throw. A "|" has no meaning here:
 * use parsePartsText for text that holds several parts.
 */
export function parseSequenceText<P>(text: string, kind: StepKind<P>): ParsedSequenceText<P> {
  return parsePart(text, 0, kind);
}

/** Writes steps as "entry; entry; entry", after the comment when one is given. */
export function formatSequenceText<P>(
  steps: readonly Step<P>[],
  kind: StepKind<P>,
  options?: FormatTextOptions,
): string {
  return commentPrefix(options) + formatEntries(steps, kind);
}

/**
 * Reads text that holds several parts separated by "|". There is always at
 * least one part, and a part may be empty. Each part carries its own comments
 * and its own issues.
 */
export function parsePartsText<P>(
  text: string,
  kind: StepKind<P>,
): readonly ParsedSequenceText<P>[] {
  return splitIntoParts(text).map((partText, partIndex) => parsePart(partText, partIndex, kind));
}

/** Writes sequences as "part | part | part", after the comment when one is given. */
export function formatPartsText<P>(
  sequences: readonly Sequence<P>[],
  kind: StepKind<P>,
  options?: FormatTextOptions,
): string {
  const parts = sequences.map((sequence) => formatEntries(sequence.steps, kind));
  return commentPrefix(options) + parts.join(` ${PART_SEPARATOR} `);
}

function parsePart<P>(
  partText: string,
  partIndex: number,
  kind: StepKind<P>,
): ParsedSequenceText<P> {
  const comments = findComments(partText);
  const drafts: StepDraft<P>[] = [];
  const issues: TextIssue[] = [];
  for (const [entryIndex, entry] of entriesOf(partText, comments).entries()) {
    const parsed = kind.textCodec.parseEntry(entry.split(' '));
    if (parsed.ok) {
      drafts.push(parsed.value);
    } else {
      issues.push({ partIndex, entryIndex, text: entry, message: parsed.message });
    }
  }
  return { drafts, comments: comments.map((comment) => contentOf(partText, comment)), issues };
}

/**
 * Every comment of a text, each from its "{*" to the first "*}" after it, so
 * two comments stay two. A "{*" that is never closed is not a comment. Found
 * in one pass over the text: the search never goes back, however the markers
 * are piled up.
 */
function findComments(text: string): Stretch[] {
  const comments: Stretch[] = [];
  let open = text.indexOf(COMMENT_OPEN);
  while (open !== -1) {
    const close = text.indexOf(COMMENT_CLOSE, open + COMMENT_OPEN.length);
    if (close === -1) {
      // Nothing closes this one, so nothing closes a later one either.
      break;
    }
    const end = close + COMMENT_CLOSE.length;
    comments.push({ start: open, end });
    open = text.indexOf(COMMENT_OPEN, end);
  }
  return comments;
}

/** What stands between the markers of a comment, trimmed. */
function contentOf(text: string, comment: Stretch): string {
  return text.slice(comment.start + COMMENT_OPEN.length, comment.end - COMMENT_CLOSE.length).trim();
}

/** The stretches of a text that lie outside its comments, in order. */
function outsideOf(text: string, comments: readonly Stretch[]): Stretch[] {
  const outside: Stretch[] = [];
  let start = 0;
  for (const comment of comments) {
    outside.push({ start, end: comment.start });
    start = comment.end;
  }
  outside.push({ start, end: text.length });
  return outside;
}

/** Cuts at every "|" that is not inside a comment. */
function splitIntoParts(text: string): string[] {
  const parts: string[] = [];
  let partStart = 0;
  for (const outside of outsideOf(text, findComments(text))) {
    for (let index = outside.start; index < outside.end; index += 1) {
      if (text.charAt(index) === PART_SEPARATOR) {
        parts.push(text.slice(partStart, index));
        partStart = index + PART_SEPARATOR.length;
      }
    }
  }
  parts.push(text.slice(partStart));
  return parts;
}

/** The entries of one part without its comments, each with single spaces; empty entries are dropped. */
function entriesOf(partText: string, comments: readonly Stretch[]): string[] {
  return outsideOf(partText, comments)
    .map((outside) => partText.slice(outside.start, outside.end))
    .join('')
    .split(ENTRY_SEPARATOR)
    .map(collapseWhitespace)
    .filter((entry) => entry !== '');
}

function collapseWhitespace(text: string): string {
  return text.trim().replace(WHITESPACE_RUN, ' ');
}

function formatEntries<P>(steps: readonly Step<P>[], kind: StepKind<P>): string {
  return steps.map((step) => kind.textCodec.formatEntry(step)).join(`${ENTRY_SEPARATOR} `);
}

function commentPrefix(options: FormatTextOptions | undefined): string {
  const comment = withoutCommentClosers(options?.comment ?? '');
  return comment.trim() === '' ? '' : `${COMMENT_OPEN}${comment}${COMMENT_CLOSE} `;
}

/**
 * A "*}" inside a comment would end it early and turn the rest into entries.
 * Taking one out can join the characters around it into another ("**}}"), so
 * the text is built up character by character and a "}" cancels a "*" that
 * has come to stand right before it.
 */
function withoutCommentClosers(comment: string): string {
  const kept: string[] = [];
  for (const character of comment) {
    if (character === '}' && kept.at(-1) === '*') {
      kept.pop();
    } else {
      kept.push(character);
    }
  }
  return kept.join('');
}
