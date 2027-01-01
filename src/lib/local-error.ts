import { raw, render, type MessageDescriptor, type RawText } from "~/lib/i18n";

/** An error with words for the screen: `text` follows the language, `message` is
 * how it read when it was thrown. */
export class LocalError extends Error {
  readonly text: MessageDescriptor | RawText;
  constructor(text: MessageDescriptor | RawText) {
    super(render(text));
    this.name = "LocalError";
    this.text = text;
  }
}

/** Whatever was caught, in words for the screen. */
export const errorText = (error: unknown): MessageDescriptor | RawText =>
  error instanceof LocalError
    ? error.text
    : raw(error instanceof Error ? error.message : String(error));
