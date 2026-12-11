const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const PROTOCOL = 'karobar-support-v1';
const clientsByBusiness = new Map();

function removeSocket(businessId, socket) {
  const clients = clientsByBusiness.get(businessId);
  if (!clients) return;
  clients.delete(socket);
  if (!clients.size) clientsByBusiness.delete(businessId);
}

function makeFrame(opcode, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload || '');
  let header;
  if (body.length < 126) {
    header = Buffer.from([0x80 | opcode, body.length]);
  } else if (body.length <= 65535) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(body.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(body.length), 2);
  }
  return Buffer.concat([header, body]);
}

function handleClientFrames(socket, onClose) {
  let buffered = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    while (buffered.length >= 2) {
      const second = buffered[1];
      const opcode = buffered[0] & 0x0f;
      const masked = Boolean(second & 0x80);
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffered.length < 4) return;
        length = buffered.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffered.length < 10) return;
        const large = buffered.readBigUInt64BE(2);
        if (large > 65536n) { socket.destroy(); return; }
        length = Number(large);
        offset = 10;
      }
      if (!masked || length > 65536) { socket.destroy(); return; }
      if (buffered.length < offset + 4 + length) return;
      const mask = buffered.subarray(offset, offset + 4);
      offset += 4;
      const payload = Buffer.from(buffered.subarray(offset, offset + length));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      buffered = buffered.subarray(offset + length);
      if (opcode === 0x8) {
        socket.write(makeFrame(0x8, payload.subarray(0, 125)));
        socket.end();
        onClose();
        return;
      }
      if (opcode === 0x9) socket.write(makeFrame(0x0a, payload.subarray(0, 125)));
    }
  });
}

function attachSupportWebSocket(server, pool) {
  server.on('upgrade', async (req, socket) => {
    let businessId = null;
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/api/support/events') { socket.destroy(); return; }
      businessId = String(url.searchParams.get('business_id') || '').toLowerCase();
      if (!/^[0-9a-f-]{36}$/i.test(businessId)) { socket.destroy(); return; }

      const protocols = String(req.headers['sec-websocket-protocol'] || '')
        .split(',').map((part) => part.trim()).filter(Boolean);
      const authProtocol = protocols.find((part) => part.startsWith('auth.'));
      const token = authProtocol ? authProtocol.slice(5) : '';
      if (!protocols.includes(PROTOCOL) || !token) { socket.destroy(); return; }

      const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (payload.account_role && payload.account_role !== 'BUSINESS') { socket.destroy(); return; }
      const key = req.headers['sec-websocket-key'];
      if (!key || req.headers['sec-websocket-version'] !== '13') { socket.destroy(); return; }

      const sql = [
        'SELECT u.id FROM app_users u',
        'JOIN business_memberships m ON m.user_id = u.id',
        'JOIN businesses b ON b.id = m.business_id',
        "WHERE u.auth_subject = $1 AND u.status = 'ACTIVE'",
        "AND m.business_id = $2 AND m.status = 'ACTIVE' AND b.status = 'ACTIVE' LIMIT 1",
      ].join(' ');
      const membership = await pool.query(sql, [String(payload.sub), businessId]);
      if (!membership.rowCount) { socket.destroy(); return; }

      const accept = crypto.createHash('sha1')
        .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
        .digest('base64');
      socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        'Sec-WebSocket-Accept: ' + accept,
        'Sec-WebSocket-Protocol: ' + PROTOCOL,
        '',
        '',
      ].join('\r\n'));

      if (!clientsByBusiness.has(businessId)) clientsByBusiness.set(businessId, new Set());
      clientsByBusiness.get(businessId).add(socket);
      socket.setKeepAlive(true, 30000);
      const cleanup = () => removeSocket(businessId, socket);
      socket.on('close', cleanup);
      socket.on('error', cleanup);
      handleClientFrames(socket, cleanup);
    } catch {
      socket.destroy();
    }
  });
}

function publishSupportEvent(businessId, event) {
  const key = String(businessId);
  const clients = clientsByBusiness.get(key);
  if (!clients?.size) return;
  const frame = makeFrame(0x1, JSON.stringify(event));
  for (const socket of clients) {
    if (socket.destroyed || !socket.writable) {
      removeSocket(key, socket);
      continue;
    }
    try { socket.write(frame); } catch { removeSocket(key, socket); }
  }
}

module.exports = { attachSupportWebSocket, publishSupportEvent };
