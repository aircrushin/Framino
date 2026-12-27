// @ts-check
/**
 * Zero-dependency PostgreSQL Wire Protocol v3.0 executor + optional `pg` Pool loader.
 *
 * Supports standard `postgres://` / `postgresql://` connection URLs (Neon, Supabase, RDS, local Postgres),
 * TLS upgrade (`sslmode`), cleartext / MD5 / SCRAM-SHA-256 authentication, and parameterized queries.
 * Never logs passwords or connection URLs.
 */
import { createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

/**
 * @typedef {{ rows: Record<string, any>[], rowCount: number }} PgQueryResult
 *
 * @typedef {object} PgQueryExecutor
 * @property {(sql: string, params?: unknown[]) => Promise<PgQueryResult>} query
 * @property {(sql: string) => Promise<void>} [exec]
 * @property {() => Promise<void>} [close]
 */

/**
 * Parse a PostgreSQL connection URL without retaining raw secrets in error messages.
 * @param {string} connectionString
 * @param {{ sslMode?: string }} [options]
 */
export function parsePostgresUrl(connectionString, options = {}) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new TypeError('Invalid DATABASE_URL: expected a postgres:// or postgresql:// URL.');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new TypeError('Invalid DATABASE_URL protocol: expected postgres:// or postgresql://.');
  }
  const host = parsed.hostname || '127.0.0.1';
  const port = parsed.port ? Number(parsed.port) : 5432;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new RangeError('Invalid DATABASE_URL port.');
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, '')) || 'postgres';
  const user = decodeURIComponent(parsed.username || 'postgres');
  const password = decodeURIComponent(parsed.password || '');
  const querySsl = (parsed.searchParams.get('sslmode') ?? options.sslMode ?? '').trim().toLowerCase();
  const sslMode = querySsl || (host === '127.0.0.1' || host === 'localhost' ? 'disable' : 'require');
  return { host, port, database, user, password, sslMode };
}

/** @param {string} type @param {Buffer} payload */
function frameMessage(type, payload) {
  const out = Buffer.alloc(1 + 4 + payload.length);
  out.write(type, 0, 1, 'ascii');
  out.writeInt32BE(4 + payload.length, 1);
  payload.copy(out, 5);
  return out;
}

/** @param {Record<string, string>} params */
function buildStartupMessage(params) {
  const chunks = [Buffer.from([0, 3, 0, 0])]; // Protocol 3.0
  for (const [k, v] of Object.entries(params)) {
    chunks.push(Buffer.from(k, 'utf8'), Buffer.from([0]), Buffer.from(v, 'utf8'), Buffer.from([0]));
  }
  chunks.push(Buffer.from([0]));
  const body = Buffer.concat(chunks);
  const out = Buffer.alloc(4 + body.length);
  out.writeInt32BE(4 + body.length, 0);
  body.copy(out, 4);
  return out;
}

/** @param {Buffer} buf */
function parseErrorFields(buf) {
  /** @type {Record<string, string>} */
  const fields = {};
  let offset = 0;
  while (offset < buf.length) {
    const code = buf[offset];
    offset += 1;
    if (code === 0) break;
    const end = buf.indexOf(0, offset);
    if (end === -1) break;
    fields[String.fromCharCode(code)] = buf.subarray(offset, end).toString('utf8');
    offset = end + 1;
  }
  const err = new Error(`PostgreSQL error (${fields.C ?? 'unknown'}): ${fields.M ?? 'Query failed'}`);
  /** @type {any} */ (err).code = fields.C ?? '';
  return err;
}

/** @param {Buffer} buf */
function parseRowDescription(buf) {
  const count = buf.readInt16BE(0);
  let offset = 2;
  /** @type {Array<{ name: string, typeOid: number }>} */
  const cols = [];
  for (let i = 0; i < count; i += 1) {
    const end = buf.indexOf(0, offset);
    const name = buf.subarray(offset, end).toString('utf8');
    offset = end + 1;
    // tableOid(4), attrNum(2), typeOid(4), typeSize(2), typeMod(4), formatCode(2)
    const typeOid = buf.readInt32BE(offset + 6);
    offset += 18;
    cols.push({ name, typeOid });
  }
  return cols;
}

/** @param {string} raw @param {number} typeOid */
function decodePgValue(raw, typeOid) {
  if (typeOid === 16) return raw === 't' || raw === 'true'; // bool
  if (typeOid === 20 || typeOid === 21 || typeOid === 23) return Number(raw); // int8/int2/int4
  if (typeOid === 700 || typeOid === 701) return Number(raw); // float4/float8
  if (typeOid === 114 || typeOid === 3802) { // json / jsonb
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

/** @param {Buffer} buf @param {Array<{ name: string, typeOid: number }>} cols */
function parseDataRow(buf, cols) {
  const count = buf.readInt16BE(0);
  let offset = 2;
  /** @type {Record<string, any>} */
  const row = {};
  for (let i = 0; i < count; i += 1) {
    const len = buf.readInt32BE(offset);
    offset += 4;
    const col = cols[i];
    if (len === -1) {
      row[col.name] = null;
    } else {
      const raw = buf.subarray(offset, offset + len).toString('utf8');
      offset += len;
      row[col.name] = decodePgValue(raw, col.typeOid);
    }
  }
  return row;
}

/** @param {unknown} value @returns {Buffer | null} */
function encodeParam(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return Buffer.from(value ? 't' : 'f', 'utf8');
  if (typeof value === 'number') return Buffer.from(String(value), 'utf8');
  if (value instanceof Date) return Buffer.from(value.toISOString(), 'utf8');
  if (typeof value === 'object') return Buffer.from(JSON.stringify(value), 'utf8');
  return Buffer.from(String(value), 'utf8');
}

/** @param {Buffer} a @param {Buffer} b */
function xorBuffers(a, b) {
  const out = Buffer.alloc(a.length);
  for (let i = 0; i < a.length; i += 1) out[i] = a[i] ^ b[i];
  return out;
}

/**
 * Single-connection PostgreSQL Wire Protocol v3 client with automatic serialized queue.
 * Designed as a zero-dependency production fallback when `pg` is not installed.
 */
export class PgWireClient {
  /** @param {string} connectionString @param {{ sslMode?: string, connectTimeoutMs?: number }} [options] */
  constructor(connectionString, options = {}) {
    this.cfg = parsePostgresUrl(connectionString, options);
    this.connectTimeoutMs = options.connectTimeoutMs ?? 10_000;
    /** @type {net.Socket | tls.TLSSocket | null} */
    this.socket = null;
    /** @type {Buffer} */
    this.buffer = Buffer.alloc(0);
    /** @type {Array<{ type: string, payload: Buffer }>} */
    this.messages = [];
    /** @type {Array<() => void>} */
    this.waiters = [];
    /** @type {Error | null} */
    this.fatalError = null;
    /** @type {Promise<any>} */
    this.queue = Promise.resolve();
  }

  #notify() {
    while (this.waiters.length > 0) {
      const fn = this.waiters.shift();
      fn?.();
    }
  }

  /** @param {Buffer} chunk */
  #onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 5) {
      const type = String.fromCharCode(this.buffer[0]);
      const len = this.buffer.readInt32BE(1);
      if (len < 4 || this.buffer.length < 1 + len) break;
      const payload = Buffer.from(this.buffer.subarray(5, 1 + len));
      this.buffer = this.buffer.subarray(1 + len);
      this.messages.push({ type, payload });
    }
    this.#notify();
  }

  /** @returns {Promise<{ type: string, payload: Buffer }>} */
  async #nextMessage() {
    while (this.messages.length === 0) {
      if (this.fatalError) throw this.fatalError;
      await new Promise((resolve) => this.waiters.push(() => resolve(undefined)));
    }
    return /** @type {{ type: string, payload: Buffer }} */ (this.messages.shift());
  }

  async #connect() {
    if (this.socket && !this.socket.destroyed && !this.fatalError) return;
    this.buffer = Buffer.alloc(0);
    this.messages = [];
    this.fatalError = null;

    /** @type {net.Socket | tls.TLSSocket} */
    let sock = await new Promise((resolve, reject) => {
      const s = net.createConnection({ host: this.cfg.host, port: this.cfg.port });
      const timer = setTimeout(() => {
        s.destroy();
        reject(new Error('PostgreSQL TCP connection timed out.'));
      }, this.connectTimeoutMs);
      s.once('connect', () => {
        clearTimeout(timer);
        resolve(s);
      });
      s.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    if (this.cfg.sslMode !== 'disable') {
      // Send PostgreSQL SSLRequest: Int32(8), Int32(80877103)
      const sslReq = Buffer.alloc(8);
      sslReq.writeInt32BE(8, 0);
      sslReq.writeInt32BE(80877103, 4);
      sock.write(sslReq);
      const replyByte = await new Promise((resolve, reject) => {
        sock.once('data', (chunk) => resolve(chunk[0]));
        sock.once('error', reject);
        sock.once('close', () => reject(new Error('PostgreSQL closed connection during SSL handshake.')));
      });
      if (replyByte === 0x53) { // 'S'
        const verifyCert = this.cfg.sslMode === 'verify-ca' || this.cfg.sslMode === 'verify-full';
        sock = await new Promise((resolve, reject) => {
          const tlsSock = tls.connect({
            socket: sock,
            servername: this.cfg.host,
            rejectUnauthorized: verifyCert,
          });
          tlsSock.once('secureConnect', () => resolve(tlsSock));
          tlsSock.once('error', reject);
        });
      } else if (this.cfg.sslMode !== 'prefer') {
        sock.destroy();
        throw new Error('PostgreSQL server does not support SSL/TLS required by sslmode.');
      }
    }

    this.socket = sock;
    sock.on('data', (chunk) => this.#onData(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    sock.on('error', (err) => {
      this.fatalError = err;
      this.#notify();
    });
    sock.on('close', () => {
      if (!this.fatalError) this.fatalError = new Error('PostgreSQL connection closed.');
      this.#notify();
    });

    sock.write(buildStartupMessage({ user: this.cfg.user, database: this.cfg.database }));

    /** @type {{ clientNonce: string, clientFirstBare: string, serverSignature: Buffer | null } | null} */
    let scramState = null;
    while (true) {
      const msg = await this.#nextMessage();
      if (msg.type === 'E') {
        throw parseErrorFields(msg.payload);
      }
      if (msg.type === 'R') {
        const authType = msg.payload.readInt32BE(0);
        if (authType === 0) continue; // AuthenticationOk
        if (authType === 3) { // Cleartext
          sock.write(frameMessage('p', Buffer.concat([Buffer.from(this.cfg.password, 'utf8'), Buffer.from([0])])));
        } else if (authType === 5) { // MD5
          const salt = msg.payload.subarray(4, 8);
          const inner = createHash('md5').update(this.cfg.password + this.cfg.user, 'utf8').digest('hex');
          const outer = createHash('md5').update(Buffer.concat([Buffer.from(inner, 'utf8'), salt])).digest('hex');
          sock.write(frameMessage('p', Buffer.concat([Buffer.from(`md5${outer}`, 'utf8'), Buffer.from([0])])));
        } else if (authType === 10) { // SASL
          const mechList = msg.payload.subarray(4).toString('utf8').split('\0').filter(Boolean);
          if (!mechList.includes('SCRAM-SHA-256')) {
            throw new Error(`Unsupported PostgreSQL SASL mechanism: ${mechList.join(', ')}`);
          }
          const clientNonce = randomBytes(18).toString('base64');
          const clientFirstBare = `n=,r=${clientNonce}`;
          const clientFirst = `n,,${clientFirstBare}`;
          scramState = { clientNonce, clientFirstBare, serverSignature: null };
          const mechBuf = Buffer.from('SCRAM-SHA-256\0', 'utf8');
          const firstBuf = Buffer.from(clientFirst, 'utf8');
          const lenBuf = Buffer.alloc(4);
          lenBuf.writeInt32BE(firstBuf.length, 0);
          sock.write(frameMessage('p', Buffer.concat([mechBuf, lenBuf, firstBuf])));
        } else if (authType === 11 && scramState) { // SASLContinue
          const serverFirst = msg.payload.subarray(4).toString('utf8');
          /** @type {Record<string, string>} */
          const parts = {};
          for (const kv of serverFirst.split(',')) {
            const eq = kv.indexOf('=');
            if (eq > 0) parts[kv.slice(0, eq)] = kv.slice(eq + 1);
          }
          const serverNonce = parts.r ?? '';
          if (!serverNonce.startsWith(scramState.clientNonce)) {
            throw new Error('Invalid PostgreSQL SCRAM server nonce.');
          }
          const salt = Buffer.from(parts.s ?? '', 'base64');
          const iterations = Number(parts.i ?? 4096);
          const saltedPassword = pbkdf2Sync(this.cfg.password, salt, iterations, 32, 'sha256');
          const clientKey = createHmac('sha256', saltedPassword).update('Client Key').digest();
          const storedKey = createHash('sha256').update(clientKey).digest();
          const clientFinalWithoutProof = `c=biws,r=${serverNonce}`;
          const authMessage = `${scramState.clientFirstBare},${serverFirst},${clientFinalWithoutProof}`;
          const clientSig = createHmac('sha256', storedKey).update(authMessage).digest();
          const clientProof = xorBuffers(clientKey, clientSig).toString('base64');
          const serverKey = createHmac('sha256', saltedPassword).update('Server Key').digest();
          scramState.serverSignature = createHmac('sha256', serverKey).update(authMessage).digest();
          const clientFinal = `${clientFinalWithoutProof},p=${clientProof}`;
          sock.write(frameMessage('p', Buffer.from(clientFinal, 'utf8')));
        } else if (authType === 12 && scramState?.serverSignature) { // SASLFinal
          const serverFinal = msg.payload.subarray(4).toString('utf8');
          const match = /^v=([^,]+)/.exec(serverFinal);
          const received = match ? Buffer.from(match[1], 'base64') : Buffer.alloc(0);
          if (received.length !== scramState.serverSignature.length || !timingSafeEqual(received, scramState.serverSignature)) {
            throw new Error('PostgreSQL SCRAM-SHA-256 server signature mismatch.');
          }
        } else {
          throw new Error(`Unsupported PostgreSQL auth method: ${authType}`);
        }
      } else if (msg.type === 'Z') { // ReadyForQuery
        break;
      }
    }
  }

  /**
   * Execute a single parameterized SQL query ($1, $2, ...).
   * @param {string} sql
   * @param {unknown[]} [params]
   * @returns {Promise<PgQueryResult>}
   */
  query(sql, params = []) {
    const run = async () => {
      await this.#connect();
      const sock = /** @type {net.Socket | tls.TLSSocket} */ (this.socket);

      // Parse message: empty statement name + SQL + 0 param types
      const parsePayload = Buffer.concat([Buffer.from([0]), Buffer.from(sql, 'utf8'), Buffer.from([0, 0, 0])]);
      // Bind message: empty portal, empty stmt, 0 format codes, N params, 0 result format codes
      /** @type {Uint8Array[]} */
      const bindChunks = [Buffer.from([0, 0, 0, 0])];
      const countBuf = Buffer.alloc(2);
      countBuf.writeInt16BE(params.length, 0);
      bindChunks.push(countBuf);
      for (const p of params) {
        const encoded = encodeParam(p);
        const lenBuf = Buffer.alloc(4);
        if (encoded === null) {
          lenBuf.writeInt32BE(-1, 0);
          bindChunks.push(lenBuf);
        } else {
          lenBuf.writeInt32BE(encoded.length, 0);
          bindChunks.push(lenBuf, encoded);
        }
      }
      bindChunks.push(Buffer.from([0, 0])); // text result format
      const describePayload = Buffer.from([0x50, 0x00]); // 'P' portal ''
      const executePayload = Buffer.from([0x00, 0, 0, 0, 0]); // portal '', max rows 0 (all)

      sock.write(Buffer.concat([
        frameMessage('P', parsePayload),
        frameMessage('B', Buffer.concat(bindChunks)),
        frameMessage('D', describePayload),
        frameMessage('E', executePayload),
        frameMessage('S', Buffer.alloc(0)),
      ]));

      /** @type {Array<{ name: string, typeOid: number }>} */
      let cols = [];
      /** @type {Record<string, any>[]} */
      const rows = [];
      let rowCount = 0;
      /** @type {Error | null} */
      let queryErr = null;

      while (true) {
        const msg = await this.#nextMessage();
        if (msg.type === 'T') {
          cols = parseRowDescription(msg.payload);
        } else if (msg.type === 'D') {
          rows.push(parseDataRow(msg.payload, cols));
        } else if (msg.type === 'C') {
          const tag = msg.payload.toString('utf8').replace(/\0$/, '');
          const parts = tag.split(' ');
          const lastNum = Number(parts[parts.length - 1]);
          if (Number.isInteger(lastNum)) rowCount = lastNum;
        } else if (msg.type === 'E') {
          queryErr = parseErrorFields(msg.payload);
        } else if (msg.type === 'Z') {
          break;
        }
      }
      if (queryErr) throw queryErr;
      return { rows, rowCount: rowCount || rows.length };
    };
    const result = this.queue.then(run, run);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  /**
   * Execute multi-statement DDL using PostgreSQL simple query protocol (used for migrations).
   * @param {string} sql
   */
  exec(sql) {
    const run = async () => {
      await this.#connect();
      const sock = /** @type {net.Socket | tls.TLSSocket} */ (this.socket);
      sock.write(frameMessage('Q', Buffer.concat([Buffer.from(sql, 'utf8'), Buffer.from([0])])));
      /** @type {Error | null} */
      let queryErr = null;
      while (true) {
        const msg = await this.#nextMessage();
        if (msg.type === 'E') queryErr = parseErrorFields(msg.payload);
        if (msg.type === 'Z') break;
      }
      if (queryErr) throw queryErr;
    };
    const result = this.queue.then(run, run);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  async close() {
    if (this.socket && !this.socket.destroyed) {
      try {
        this.socket.write(frameMessage('X', Buffer.alloc(0)));
      } catch {
        // Ignore write error on closing socket.
      }
      this.socket.end();
      this.socket.destroy();
    }
    this.socket = null;
  }
}

/**
 * Build a PostgreSQL query executor from DATABASE_URL.
 * Uses `pg.Pool` automatically if `pg` is installed in the host environment; otherwise uses
 * the built-in zero-dependency `PgWireClient`.
 * @param {string} databaseUrl
 * @param {{ sslMode?: string }} [options]
 * @returns {PgQueryExecutor}
 */
export function createPgExecutor(databaseUrl, options = {}) {
  const parsed = parsePostgresUrl(databaseUrl, options);
  /** @type {Promise<PgQueryExecutor> | null} */
  let innerPromise = null;

  async function resolveInner() {
    if (innerPromise) return innerPromise;
    innerPromise = (async () => {
      try {
        const pgName = 'pg';
        const pgMod = /** @type {any} */ (await import(pgName));
        const PoolCtor = pgMod.Pool ?? pgMod.default?.Pool;
        if (typeof PoolCtor === 'function') {
          const ssl = parsed.sslMode === 'disable'
            ? false
            : { rejectUnauthorized: parsed.sslMode === 'verify-ca' || parsed.sslMode === 'verify-full' };
          const pool = new PoolCtor({ connectionString: databaseUrl, ssl });
          return {
            /** @param {string} sql @param {unknown[]} [params] */
            async query(sql, params = []) {
              const res = await pool.query(sql, params);
              return { rows: res.rows ?? [], rowCount: res.rowCount ?? (res.rows?.length ?? 0) };
            },
            /** @param {string} sql */
            async exec(sql) {
              await pool.query(sql);
            },
            async close() {
              await pool.end();
            },
          };
        }
      } catch {
        // Optional `pg` package not installed; fall back to built-in PgWireClient.
      }
      return new PgWireClient(databaseUrl, options);
    })();
    return innerPromise;
  }

  return {
    async query(sql, params = []) {
      const inner = await resolveInner();
      return inner.query(sql, params);
    },
    async exec(sql) {
      const inner = await resolveInner();
      if (inner.exec) return inner.exec(sql);
      await inner.query(sql);
    },
    async close() {
      if (!innerPromise) return;
      const inner = await innerPromise;
      await inner.close?.();
    },
  };
}
