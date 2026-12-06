import test from 'node:test';
import assert from 'node:assert/strict';
import { SerialConnection } from './serial.mjs';

const encoder = new TextEncoder();
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(predicate) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (predicate()) return;
    await tick();
  }
  assert.ok(predicate(), 'Expected asynchronous serial operation to complete.');
}

function fakePort({ openError = null, beforeOpen = null } = {}) {
  const result = { openCalls: 0, closeCalls: 0, cancellations: 0, controller: null };
  result.open = async options => {
    result.openCalls++;
    assert.deepEqual(options, { baudRate: 9600 });
    if (beforeOpen) await beforeOpen;
    if (openError) throw openError;
    result.readable = new ReadableStream({
      start(controller) { result.controller = controller; },
      cancel() { result.cancellations++; },
    });
  };
  result.close = async () => {
    assert.equal(result.readable.locked, false, 'Reader must be unlocked before port.close().');
    result.closeCalls++;
  };
  result.send = text => result.controller.enqueue(encoder.encode(text));
  return result;
}

test('reassembles arbitrary chunks, preserves CRLF for parser, and closes on EOF', async () => {
  const port = fakePort();
  const lines = [], errors = [], closes = [];
  const connection = new SerialConnection(port, {
    onLine: line => lines.push(line),
    onError: (error, fatal) => errors.push({ error, fatal }),
    onClose: reason => closes.push(reason),
  });
  await connection.open();
  port.send('{"one":');
  port.send('1}\r');
  port.send('\n\n{"two":2}\npartial');
  port.controller.close();
  await until(() => connection.state === 'closed');
  assert.deepEqual(lines, ['{"one":1}\r', '{"two":2}']);
  assert.deepEqual(errors, []);
  assert.deepEqual(closes, ['eof']);
  assert.equal(port.closeCalls, 1);
});

test('keeps UTF-8 characters intact across byte boundaries', async () => {
  const port = fakePort();
  const lines = [];
  const connection = new SerialConnection(port, { onLine: line => lines.push(line) });
  await connection.open();
  const bytes = encoder.encode('动物\n');
  port.controller.enqueue(bytes.slice(0, 1));
  port.controller.enqueue(bytes.slice(1, 4));
  port.controller.enqueue(bytes.slice(4));
  await until(() => lines.length === 1);
  assert.deepEqual(lines, ['动物']);
  await connection.close();
});

test('discards the entire oversized line, then resumes at the next newline', async () => {
  const port = fakePort();
  const lines = [], errors = [];
  const connection = new SerialConnection(port, {
    onLine: line => lines.push(line),
    onError: (error, fatal) => errors.push({ error, fatal }),
  });
  await connection.open();
  port.send('x'.repeat(4096));
  port.send('x'.repeat(20000));
  port.send('tail must not be parsed\nvalid\n');
  await until(() => lines.length === 1);
  assert.deepEqual(lines, ['valid']);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].fatal, false);
  assert.match(errors[0].error.message, /4096/);
  await connection.close();
});

test('manual close cancels a pending read; repeated close returns the same promise', async () => {
  const port = fakePort();
  const closes = [];
  const connection = new SerialConnection(port, { onClose: reason => closes.push(reason) });
  await connection.open();
  const first = connection.close();
  assert.equal(connection.close(), first);
  await first;
  assert.equal(port.cancellations, 1);
  assert.equal(port.closeCalls, 1);
  assert.deepEqual(closes, ['requested']);
  assert.equal(connection.state, 'closed');
  await assert.rejects(connection.open(), /already been used/);
  assert.equal(port.openCalls, 1);
});

test('fatal read errors release locks, close the port, and notify once', async () => {
  const port = fakePort();
  const errors = [], closes = [];
  const connection = new SerialConnection(port, {
    onError: (error, fatal) => errors.push({ error, fatal }),
    onClose: reason => closes.push(reason),
  });
  await connection.open();
  port.controller.error(new Error('Device unplugged'));
  await until(() => connection.state === 'closed');
  assert.equal(port.closeCalls, 1);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].fatal, true);
  assert.match(errors[0].error.message, /unplugged/);
  assert.deepEqual(closes, ['read-error']);
});

test('open failure rejects to caller and reports a closed lifecycle without closing unopened port', async () => {
  const port = fakePort({ openError: new Error('Port is busy') });
  const errors = [], closes = [];
  const connection = new SerialConnection(port, {
    onError: (error, fatal) => errors.push({ error, fatal }),
    onClose: reason => closes.push(reason),
  });
  await assert.rejects(connection.open(), /busy/);
  await until(() => connection.state === 'closed');
  assert.equal(port.closeCalls, 0);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].fatal, true);
  assert.deepEqual(closes, ['open-error']);
});

test('close during open waits and closes once without starting a reader', async () => {
  let release;
  const beforeOpen = new Promise(resolve => { release = resolve; });
  const port = fakePort({ beforeOpen });
  const closes = [];
  const connection = new SerialConnection(port, { onClose: reason => closes.push(reason) });
  const opening = connection.open();
  const closing = connection.close();
  release();
  await Promise.all([opening, closing]);
  assert.equal(port.closeCalls, 1);
  assert.equal(port.cancellations, 0);
  assert.deepEqual(closes, ['requested']);
});

test('onLine may close the connection without deadlocking or consuming later lines', async () => {
  const port = fakePort();
  const lines = [], closes = [];
  let closing;
  const connection = new SerialConnection(port, {
    onLine: line => {
      lines.push(line);
      closing = connection.close();
      return closing;
    },
    onClose: reason => closes.push(reason),
  });
  await connection.open();
  port.send('first\nsecond\n');
  await until(() => closing);
  await closing;
  assert.deepEqual(lines, ['first']);
  assert.deepEqual(closes, ['requested']);
});

test('callback exceptions are reported as nonfatal and do not lose subsequent lines', async () => {
  const port = fakePort();
  const lines = [], errors = [];
  const connection = new SerialConnection(port, {
    onLine: line => {
      if (line === 'bad') throw new Error('Rendering error');
      lines.push(line);
    },
    onError: (error, fatal) => errors.push({ error, fatal }),
  });
  await connection.open();
  port.send('bad\ngood\n');
  await until(() => lines.length === 1);
  assert.deepEqual(lines, ['good']);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].fatal, false);
  await connection.close();
});
