/**
 * Minimal, standards-compliant RFC 6455 WebSocket Server (Zero Dependencies)
 * Supports text/binary frames, fragmented messages, ping/pong, and clean teardown.
 */
const crypto = require('crypto');
const EventEmitter = require('events');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

class WSConnection extends EventEmitter {
  constructor(socket, req) {
    super();
    this.socket = socket;
    this.req = req;
    this.isOpen = true;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = null;

    try {
      socket.setKeepAlive(true, 10000);
      socket.setNoDelay(true);
    } catch (_) {}

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._handleClose());
    socket.on('error', (err) => {
      if (this.listenerCount('error') > 0) {
        this.emit('error', err);
      }
      this._handleClose();
    });
  }

  _handleClose() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.emit('close');
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const firstByte = this.buffer[0];
      const secondByte = this.buffer[1];
      const fin = (firstByte & 0x80) !== 0;
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      const totalFrameLen = offset + maskLen + payloadLen;
      if (this.buffer.length < totalFrameLen) return;

      let payload = this.buffer.subarray(offset + maskLen, totalFrameLen);
      if (masked) {
        const maskKey = this.buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i] ^ maskKey[i & 3];
        }
        payload = unmasked;
      } else {
        payload = Buffer.from(payload);
      }

      this.buffer = this.buffer.subarray(totalFrameLen);

      if (opcode === 0x8) {
        // Close frame
        this.close();
        return;
      } else if (opcode === 0x9) {
        // Ping -> reply with Pong
        this._sendFrame(0xA, payload);
      } else if (opcode === 0xA) {
        // Pong
        this.emit('pong', payload);
      } else if (opcode === 0x0) {
        // Continuation frame
        if (this.fragmentOpcode !== null) {
          this.fragments.push(payload);
          if (fin) {
            const full = Buffer.concat(this.fragments);
            const finalOpcode = this.fragmentOpcode;
            this.fragments = [];
            this.fragmentOpcode = null;
            this._dispatchMessage(finalOpcode, full);
          }
        }
      } else if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          this._dispatchMessage(opcode, payload);
        } else {
          this.fragmentOpcode = opcode;
          this.fragments = [payload];
        }
      }
    }
  }

  _dispatchMessage(opcode, payload) {
    if (opcode === 0x1) {
      this.emit('message', payload.toString('utf8'));
    } else {
      this.emit('message', payload);
    }
  }

  _sendFrame(opcode, dataBuffer) {
    if (!this.isOpen || !this.socket || this.socket.destroyed || !this.socket.writable) return;
    const len = dataBuffer.length;
    let header;
    if (len < 126) {
      header = Buffer.allocUnsafe(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.allocUnsafe(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, dataBuffer]), (err) => {
        if (err) this._handleClose();
      });
    } catch (_) {
      this._handleClose();
    }
  }

  send(data) {
    if (typeof data === 'string') {
      this._sendFrame(0x1, Buffer.from(data, 'utf8'));
    } else if (Buffer.isBuffer(data)) {
      this._sendFrame(0x2, data);
    } else {
      this._sendFrame(0x1, Buffer.from(JSON.stringify(data), 'utf8'));
    }
  }

  ping() {
    this._sendFrame(0x9, Buffer.alloc(0));
  }

  close() {
    if (!this.isOpen) return;
    try {
      this._sendFrame(0x8, Buffer.alloc(0));
      this.socket.end();
    } catch (_) {}
    this._handleClose();
  }
}

class SimpleWSServer extends EventEmitter {
  constructor(httpServer) {
    super();
    this.clients = new Set();
    httpServer.on('upgrade', (req, socket) => this._handleUpgrade(req, socket));
  }

  _handleUpgrade(req, socket) {
    const key = req.headers['sec-websocket-key'];
    const upgrade = (req.headers['upgrade'] || '').toLowerCase();
    if (!key || upgrade !== 'websocket') {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');

    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ];
    socket.write(headers.join('\r\n'));

    const conn = new WSConnection(socket, req);
    this.clients.add(conn);
    conn.on('close', () => this.clients.delete(conn));
    this.emit('connection', conn, req);
  }
}

module.exports = { SimpleWSServer, WSConnection };
