// An import failure worded for the member who caused it: a file that isn't the
// export, a zip that doesn't read, a Letterboxd or Steam profile that is private.
// The import pages show the message as it stands, as with GenerationError.
//
// Anything else (a database error, a missing API key, a parser bug) is a plain
// Error whose message is for the log; the controllers show generic wording
// instead. A class rather than a result type because the parsers fail from deep
// inside (`openZip` reading an entry three calls down), where threading a result
// out would make every function in between repeat itself.
//
// Imports nothing, so the database-free parsers can throw it without dragging
// anything in.
export class ImportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImportError'
  }
}

// The message for the page, or null when the error isn't one written for it —
// in which case the caller logs it and shows its own fallback.
export function memberFacingMessage(error: unknown): string | null {
  return error instanceof ImportError ? error.message : null
}
