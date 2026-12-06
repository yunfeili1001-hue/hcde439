/** A single-use, line-oriented Web Serial connection. No permissions or DOM access. */
export class SerialConnection {
  constructor(port, { onLine = () => {}, onError = () => {}, onClose = () => {} } = {}) {
    this.port = port;
    this.callbacks = { onLine, onError, onClose };
    this.state = 'idle';
    this._opened = false;
    this._stopping = false;
    this._reader = null;
    this._opening = null;
    this._reading = null;
    this._closing = null;
    this._notifiedClose = false;
    this._buffer = '';
    this._discarding = false;
    this.maxLineLength = 4096;
  }

  open() {
    if (this.state !== 'idle') {
      return Promise.reject(new Error('This serial connection has already been used.'));
    }
    this.state = 'opening';
    this._opening = (async () => {
      try {
        // Defer the call so close() can always await the assigned opening promise.
        await Promise.resolve().then(() => this.port.open({ baudRate: 9600 }));
        this._opened = true;
        if (this._stopping) return;
        if (!this.port.readable) throw new Error('The selected port has no readable stream.');
        this._reader = this.port.readable.getReader();
        this.state = 'open';
        this._reading = this._readLoop();
      } catch (error) {
        this._error(error, true);
        // Cleanup waits for this promise to settle; do not await it from here.
        this.close('open-error').catch(() => {});
        throw error;
      }
    })();
    return this._opening;
  }

  /** Idempotent; also safe while permission-approved port.open() is pending. */
  close(reason = 'requested') {
    if (this._closing) return this._closing;
    this._stopping = true;
    this.state = 'closing';
    this._closing = (async () => {
      try {
        if (this._opening) await this._opening.catch(() => {});
        if (this._reader) {
          try { await this._reader.cancel(); }
          catch (error) { this._error(error, false); }
        }
        if (this._reading) await this._reading;
        if (this._opened) {
          try { await this.port.close(); }
          catch (error) { this._error(error, true); }
        }
      } finally {
        this._opened = false;
        this._buffer = '';
        this._discarding = false;
        this.state = 'closed';
        if (!this._notifiedClose) {
          this._notifiedClose = true;
          this._callback('onClose', reason);
        }
      }
    })();
    return this._closing;
  }

  async _readLoop() {
    const reader = this._reader;
    const decoder = new TextDecoder();
    let reason = 'eof';
    try {
      while (!this._stopping) {
        const { value, done } = await reader.read();
        if (done) break;
        this._consume(decoder.decode(value, { stream: true }));
      }
      if (!this._stopping) this._consume(decoder.decode());
    } catch (error) {
      reason = 'read-error';
      if (!this._stopping) this._error(error, true);
    } finally {
      try { reader.releaseLock(); }
      catch (error) { this._error(error, false); }
      if (this._reader === reader) this._reader = null;
      // Do not await close(): it waits for this read task after cancelling it.
      this.close(reason).catch(() => {});
    }
  }

  _consume(text) {
    // Process incrementally: a large or corrupt chunk never grows the line buffer.
    for (const character of text) {
      if (this._stopping) break;
      if (character === '\n') {
        if (!this._discarding && this._buffer.trim()) {
          const line = this._buffer;
          this._buffer = '';
          this._callback('onLine', line);
        }
        this._buffer = '';
        this._discarding = false;
      } else if (!this._discarding) {
        if (this._buffer.length + character.length > this.maxLineLength) {
          this._buffer = '';
          this._discarding = true;
          this._error(new Error('A serial line exceeded 4096 characters and was discarded.'), false);
        } else {
          this._buffer += character;
        }
      }
    }
  }

  _callback(name, ...arguments_) {
    try {
      const result = this.callbacks[name](...arguments_);
      if (result && typeof result.then === 'function') {
        result.catch(error => {
          if (name !== 'onError') this._error(error, false);
        });
      }
    } catch (error) {
      if (name !== 'onError') this._error(error, false);
    }
  }

  /** onError(error, fatal): false means a skipped line/callback, true means connection failure. */
  _error(error, fatal) {
    this._callback('onError', error instanceof Error ? error : new Error(String(error)), fatal);
  }
}
