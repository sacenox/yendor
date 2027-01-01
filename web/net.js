const NET_WIRE_VERSION = 1;

const STATE_IDLE = 0;
const STATE_CREATING = 1;
const STATE_HOSTING = 2;
const STATE_JOINING = 3;
const STATE_CONNECTED = 4;
const STATE_ERROR = 5;

const EV_PEER_JOINED = 1;
const EV_PEER_LEFT = 2;
const EV_HOST_DISCONNECTED = 3;
const EV_LOBBY_META_UPDATED = 4;
const EV_CLIPBOARD_TEXT = 5;
const EV_ERROR_RAISED = 6;

const CMD_HOST_LOBBY = 1;
const CMD_JOIN_LOBBY = 2;
const CMD_LEAVE_LOBBY = 3;
const CMD_SET_LOBBY_META = 4;
const CMD_OPEN_INVITE_OVERLAY = 5;
const CMD_SEND_PACKET = 6;
const CMD_COPY_TO_CLIPBOARD = 7;
const CMD_REQUEST_CLIPBOARD = 8;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function utf8Bytes(str, maxLen) {
  if (!str) return new Uint8Array(0);
  const raw = encoder.encode(String(str));
  return raw.length > maxLen ? raw.subarray(0, maxLen) : raw;
}

function clampBytes(bytes, maxLen) {
  if (!bytes || bytes.length === 0) return new Uint8Array(0);
  return bytes.length > maxLen ? bytes.subarray(0, maxLen) : bytes;
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromBase64(str) {
  if (!str) return new Uint8Array(0);
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'GOTA-';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function extractRoomCode(input) {
  const trimmed = String(input || '').trim();
  const idx = trimmed.indexOf('join=');
  if (idx >= 0) {
    const rest = trimmed.slice(idx + 5);
    const end = rest.search(/[&#\s]/);
    return (end >= 0 ? rest.slice(0, end) : rest).trim();
  }
  return trimmed;
}

function buildInviteUrl(code) {
  if (!code) return '';
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('join', code);
    return url.toString();
  } catch {
    return `?join=${encodeURIComponent(code)}`;
  }
}

export function readStartupInvite() {
  try {
    const params = new URLSearchParams(window.location.search);
    return (params.get('join') || '').trim();
  } catch {
    return '';
  }
}

export function createNetShell(options = {}) {
  const cfg = options && typeof options === 'object' ? options : {};
  const mode = cfg.mode || (cfg.signalingUrl ? 'webrtc' : cfg.relayUrl ? 'ws' : 'broadcast');
  const iceServers = cfg.iceServers || [{ urls: 'stun:stun.l.google.com:19302' }];
  const channelPrefix = cfg.channelPrefix || 'gota-net-room-';

  let state = STATE_IDLE;
  let isHost = false;
  let lobbyOpen = false;
  let localPeerId = 0;
  let hostPeerId = 0;
  let maxPlayers = 4;
  let roomCode = '';
  let inviteUrl = '';
  let startupInvite = cfg.startupInvite != null ? String(cfg.startupInvite) : readStartupInvite();
  let lobbyMeta = new Uint8Array(0);
  let localName = 'Player';
  let lastClipboard = '';

  const peers = new Map();
  const pendingEvents = [];
  const pendingPackets = [];
  const rtcPeers = new Map();

  let bc = null;
  let ws = null;
  let nextPeerId = 2;
  let pingTimer = null;
  let clientSessionId = `p_${Math.random().toString(36).slice(2, 10)}`;

  function pushEvent(ev) {
    if (pendingEvents.length < 32) pendingEvents.push(ev);
  }

  function pushPacket(fromPeer, channel, payload) {
    if (pendingPackets.length < 64) {
      pendingPackets.push({ fromPeer: fromPeer >>> 0, channel: channel ? 1 : 0, payload: new Uint8Array(payload) });
    }
  }

  function setError(code, detail) {
    state = STATE_ERROR;
    pushEvent({ tag: EV_ERROR_RAISED, code: code & 0xffff, detail: String(detail || 'Network error') });
  }

  function clearTransport() {
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (bc) {
      const oldBc = bc;
      bc = null;
      oldBc.onmessage = null;
      try { oldBc.close(); } catch {}
    }
    if (ws) {
      const oldWs = ws;
      ws = null;
      oldWs.onopen = null;
      oldWs.onmessage = null;
      oldWs.onerror = null;
      oldWs.onclose = null;
      try { oldWs.close(); } catch {}
    }
    for (const entry of rtcPeers.values()) {
      if (entry.reliable) entry.reliable.onmessage = null;
      if (entry.unreliable) entry.unreliable.onmessage = null;
      if (entry.pc) {
        entry.pc.onicecandidate = null;
        entry.pc.ondatachannel = null;
      }
      try { entry.reliable?.close(); } catch {}
      try { entry.unreliable?.close(); } catch {}
      try { entry.pc?.close(); } catch {}
    }
    rtcPeers.clear();
  }

  function resetLobbyState() {
    state = STATE_IDLE;
    isHost = false;
    lobbyOpen = false;
    localPeerId = 0;
    hostPeerId = 0;
    roomCode = '';
    inviteUrl = '';
    lobbyMeta = new Uint8Array(0);
    peers.clear();
  }

  function currentPlayerCount() {
    let n = 0;
    for (const p of peers.values()) {
      if (p.connected) n++;
    }
    return n;
  }

  function startHeartbeat(sendPingFn) {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (state !== STATE_HOSTING && state !== STATE_CONNECTED) return;
      const now = performance.now();
      sendPingFn(now);
      for (const [pid, info] of peers.entries()) {
        if (pid === localPeerId || !info.connected) continue;
        if (info.lastSeen && now - info.lastSeen > 6000) {
          peers.delete(pid);
          if (pid === hostPeerId && !isHost) {
            clearTransport();
            resetLobbyState();
            pushEvent({ tag: EV_HOST_DISCONNECTED });
            break;
          }
          pushEvent({ tag: EV_PEER_LEFT, peerId: pid, reason: 1 });
        }
      }
    }, 500);
  }

  function openBroadcastChannel(code) {
    if (typeof BroadcastChannel === 'undefined') {
      setError(501, 'BroadcastChannel unavailable');
      return null;
    }
    const ch = new BroadcastChannel(`${channelPrefix}${code}`);
    ch.onmessage = e => {
      const msg = e.data;
      if (!msg || msg.fromSession === clientSessionId) return;
      const now = performance.now();
      if (msg.toSession && msg.toSession !== clientSessionId) return;
      if (msg.toPeer && msg.toPeer !== localPeerId) return;

      if (msg.type === 'join_req' && isHost) {
        if (!lobbyOpen || currentPlayerCount() >= maxPlayers) {
          ch.postMessage({ type: 'join_err', fromSession: clientSessionId, toSession: msg.fromSession, code: 403, detail: 'Lobby full or closed' });
          return;
        }
        const assignedId = nextPeerId++;
        const joinName = String(msg.name || 'Guest');
        peers.set(assignedId, { peerId: assignedId, isHost: false, name: joinName, connected: true, rttMs: 1, lossPctX10: 0, lastSeen: now, session: msg.fromSession });
        const peerList = Array.from(peers.values()).map(p => ({ peerId: p.peerId, isHost: p.isHost, name: p.name }));
        ch.postMessage({
          type: 'welcome',
          fromSession: clientSessionId,
          toSession: msg.fromSession,
          peerId: assignedId,
          hostPeerId: localPeerId,
          roomCode,
          lobbyOpen,
          maxPlayers,
          meta: toBase64(lobbyMeta),
          peers: peerList,
        });
        ch.postMessage({
          type: 'peer_joined',
          fromSession: clientSessionId,
          peerId: assignedId,
          isHost: false,
          name: joinName,
        });
        pushEvent({ tag: EV_PEER_JOINED, peerId: assignedId, isHost: false, name: joinName });
      } else if (msg.type === 'welcome' && state === STATE_JOINING) {
        localPeerId = msg.peerId >>> 0;
        hostPeerId = msg.hostPeerId >>> 0;
        roomCode = msg.roomCode || roomCode;
        inviteUrl = buildInviteUrl(roomCode);
        lobbyOpen = Boolean(msg.lobbyOpen);
        maxPlayers = msg.maxPlayers || 4;
        lobbyMeta = fromBase64(msg.meta || '');
        state = STATE_CONNECTED;
        peers.clear();
        for (const p of msg.peers || []) {
          peers.set(p.peerId, { peerId: p.peerId, isHost: Boolean(p.isHost), name: p.name || '', connected: true, rttMs: p.peerId === localPeerId ? 0 : 1, lossPctX10: 0, lastSeen: now });
          pushEvent({ tag: EV_PEER_JOINED, peerId: p.peerId, isHost: Boolean(p.isHost), name: p.name || '' });
        }
      } else if (msg.type === 'join_err' && state === STATE_JOINING) {
        clearTransport();
        setError(msg.code || 403, msg.detail || 'Join rejected');
      } else if (msg.type === 'peer_joined' && (state === STATE_CONNECTED || state === STATE_HOSTING)) {
        if (!peers.has(msg.peerId)) {
          peers.set(msg.peerId, { peerId: msg.peerId, isHost: Boolean(msg.isHost), name: msg.name || '', connected: true, rttMs: 1, lossPctX10: 0, lastSeen: now });
          pushEvent({ tag: EV_PEER_JOINED, peerId: msg.peerId, isHost: Boolean(msg.isHost), name: msg.name || '' });
        }
      } else if (msg.type === 'peer_left') {
        if (peers.has(msg.peerId)) {
          peers.delete(msg.peerId);
          pushEvent({ tag: EV_PEER_LEFT, peerId: msg.peerId, reason: msg.reason || 0 });
        }
      } else if (msg.type === 'host_closed' && !isHost) {
        clearTransport();
        resetLobbyState();
        pushEvent({ tag: EV_HOST_DISCONNECTED });
      } else if (msg.type === 'lobby_meta') {
        lobbyOpen = Boolean(msg.open);
        lobbyMeta = fromBase64(msg.meta || '');
        pushEvent({ tag: EV_LOBBY_META_UPDATED, state, open: lobbyOpen, playerCount: msg.playerCount || currentPlayerCount(), maxPlayers, meta: lobbyMeta });
      } else if (msg.type === 'pkt') {
        const pinfo = peers.get(msg.fromPeer);
        if (pinfo) pinfo.lastSeen = now;
        const payload = msg.payload instanceof Uint8Array ? msg.payload : new Uint8Array(msg.payload || []);
        pushPacket(msg.fromPeer, msg.channel, payload);
      } else if (msg.type === 'ping') {
        const pinfo = peers.get(msg.fromPeer);
        if (pinfo) pinfo.lastSeen = now;
        ch.postMessage({ type: 'pong', fromSession: clientSessionId, toSession: msg.fromSession, fromPeer: localPeerId, ts: msg.ts });
      } else if (msg.type === 'pong') {
        const pinfo = peers.get(msg.fromPeer);
        if (pinfo) {
          pinfo.lastSeen = now;
          pinfo.rttMs = Math.max(1, Math.round(now - msg.ts));
        }
      }
    };
    return ch;
  }

  function setupRtcConnection(remotePeerId, initiator, sigSend) {
    if (typeof RTCPeerConnection === 'undefined') return null;
    const pc = new RTCPeerConnection({ iceServers });
    const entry = { pc, reliable: null, unreliable: null };
    rtcPeers.set(remotePeerId, entry);

    function wireDataChannel(dc, channelId) {
      dc.binaryType = 'arraybuffer';
      if (channelId === 0) entry.reliable = dc;
      else entry.unreliable = dc;
      dc.onmessage = e => {
        const pinfo = peers.get(remotePeerId);
        if (pinfo) pinfo.lastSeen = performance.now();
        if (typeof e.data === 'string') {
          try {
            const ctrl = JSON.parse(e.data);
            if (ctrl.pingTs != null) {
              dc.send(JSON.stringify({ pongTs: ctrl.pingTs }));
            } else if (ctrl.pongTs != null && pinfo) {
              pinfo.rttMs = Math.max(1, Math.round(performance.now() - ctrl.pongTs));
            }
          } catch {}
          return;
        }
        pushPacket(remotePeerId, channelId, new Uint8Array(e.data));
      };
    }

    pc.onicecandidate = e => {
      if (e.candidate) {
        sigSend({ type: 'ice', toPeer: remotePeerId, candidate: e.candidate });
      }
    };

    pc.ondatachannel = e => {
      wireDataChannel(e.channel, e.channel.label === 'unreliable' ? 1 : 0);
    };

    if (initiator) {
      wireDataChannel(pc.createDataChannel('reliable', { ordered: true }), 0);
      wireDataChannel(pc.createDataChannel('unreliable', { ordered: false, maxRetransmits: 0 }), 1);
      pc.createOffer().then(offer => pc.setLocalDescription(offer)).then(() => {
        sigSend({ type: 'offer', toPeer: remotePeerId, sdp: pc.localDescription });
      }).catch(() => {});
    }
    return entry;
  }

  function connectWebSocket(url, initialMsg) {
    if (typeof WebSocket === 'undefined') {
      setError(501, 'WebSocket unavailable');
      return;
    }
    const socket = new WebSocket(url);
    ws = socket;

    function wsSend(obj) {
      if (ws === socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(obj));
      }
    }

    socket.onopen = () => {
      if (ws !== socket) return;
      wsSend(initialMsg);
      startHeartbeat(now => {
        if (ws !== socket) return;
        if (mode === 'webrtc') {
          for (const entry of rtcPeers.values()) {
            if (entry.reliable && entry.reliable.readyState === 'open') {
              try { entry.reliable.send(JSON.stringify({ pingTs: now })); } catch {}
            }
          }
        }
        wsSend({ type: 'ping', ts: now });
      });
    };

    socket.onmessage = async e => {
      if (ws !== socket) return;
      let msg = null;
      try { msg = JSON.parse(typeof e.data === 'string' ? e.data : ''); } catch { return; }
      if (!msg) return;
      const now = performance.now();

      if (msg.type === 'hosted') {
        localPeerId = (msg.peerId || 1) >>> 0;
        hostPeerId = localPeerId;
        roomCode = msg.roomCode || makeRoomCode();
        inviteUrl = buildInviteUrl(roomCode);
        state = STATE_HOSTING;
        isHost = true;
        lobbyOpen = true;
        peers.clear();
        peers.set(localPeerId, { peerId: localPeerId, isHost: true, name: localName, connected: true, rttMs: 0, lossPctX10: 0, lastSeen: now });
        pushEvent({ tag: EV_PEER_JOINED, peerId: localPeerId, isHost: true, name: localName });
      } else if (msg.type === 'welcome') {
        localPeerId = msg.peerId >>> 0;
        hostPeerId = msg.hostPeerId >>> 0;
        roomCode = msg.roomCode || roomCode;
        inviteUrl = buildInviteUrl(roomCode);
        lobbyOpen = Boolean(msg.lobbyOpen);
        maxPlayers = msg.maxPlayers || 4;
        lobbyMeta = fromBase64(msg.meta || '');
        state = STATE_CONNECTED;
        peers.clear();
        for (const p of msg.peers || []) {
          peers.set(p.peerId, { peerId: p.peerId, isHost: Boolean(p.isHost), name: p.name || '', connected: true, rttMs: p.peerId === localPeerId ? 0 : 1, lossPctX10: 0, lastSeen: now });
          pushEvent({ tag: EV_PEER_JOINED, peerId: p.peerId, isHost: Boolean(p.isHost), name: p.name || '' });
        }
      } else if (msg.type === 'peer_joined') {
        peers.set(msg.peerId, { peerId: msg.peerId, isHost: Boolean(msg.isHost), name: msg.name || '', connected: true, rttMs: 1, lossPctX10: 0, lastSeen: now });
        pushEvent({ tag: EV_PEER_JOINED, peerId: msg.peerId, isHost: Boolean(msg.isHost), name: msg.name || '' });
        if (mode === 'webrtc' && isHost && msg.peerId !== localPeerId) {
          setupRtcConnection(msg.peerId, true, wsSend);
        }
      } else if (msg.type === 'peer_left') {
        peers.delete(msg.peerId);
        const entry = rtcPeers.get(msg.peerId);
        if (entry) {
          try { entry.pc?.close(); } catch {}
          rtcPeers.delete(msg.peerId);
        }
        pushEvent({ tag: EV_PEER_LEFT, peerId: msg.peerId, reason: msg.reason || 0 });
      } else if (msg.type === 'host_closed') {
        clearTransport();
        resetLobbyState();
        pushEvent({ tag: EV_HOST_DISCONNECTED });
      } else if (msg.type === 'lobby_meta') {
        lobbyOpen = Boolean(msg.open);
        lobbyMeta = fromBase64(msg.meta || '');
        pushEvent({ tag: EV_LOBBY_META_UPDATED, state, open: lobbyOpen, playerCount: msg.playerCount || currentPlayerCount(), maxPlayers, meta: lobbyMeta });
      } else if (msg.type === 'offer' && mode === 'webrtc') {
        const entry = setupRtcConnection(msg.fromPeer, false, wsSend);
        if (entry) {
          await entry.pc.setRemoteDescription(msg.sdp);
          if (ws !== socket) return;
          const ans = await entry.pc.createAnswer();
          if (ws !== socket) return;
          await entry.pc.setLocalDescription(ans);
          if (ws !== socket) return;
          wsSend({ type: 'answer', toPeer: msg.fromPeer, sdp: entry.pc.localDescription });
        }
      } else if (msg.type === 'answer' && mode === 'webrtc') {
        const entry = rtcPeers.get(msg.fromPeer);
        if (entry) await entry.pc.setRemoteDescription(msg.sdp);
      } else if (msg.type === 'ice' && mode === 'webrtc') {
        const entry = rtcPeers.get(msg.fromPeer);
        if (entry && msg.candidate) {
          try { await entry.pc.addIceCandidate(msg.candidate); } catch {}
        }
      } else if (msg.type === 'pkt') {
        const pinfo = peers.get(msg.fromPeer);
        if (pinfo) pinfo.lastSeen = now;
        pushPacket(msg.fromPeer, msg.channel, fromBase64(msg.payload || ''));
      } else if (msg.type === 'pong') {
        const rtt = Math.max(1, Math.round(now - (msg.ts || now)));
        for (const [pid, info] of peers.entries()) {
          if (pid !== localPeerId) {
            info.lastSeen = now;
            if (!rtcPeers.has(pid)) info.rttMs = rtt;
          }
        }
      } else if (msg.type === 'error') {
        setError(msg.code || 500, msg.detail || 'Signaling error');
      }
    };

    socket.onerror = () => {
      if (ws !== socket) return;
      setError(503, 'WebSocket transport error');
    };

    socket.onclose = () => {
      if (ws !== socket) return;
      const prevState = state;
      const wasHost = isHost;
      clearTransport();
      if (prevState === STATE_CONNECTED && !wasHost) {
        resetLobbyState();
        pushEvent({ tag: EV_HOST_DISCONNECTED });
      } else if (prevState === STATE_HOSTING || prevState === STATE_CREATING) {
        resetLobbyState();
        setError(503, 'Host signaling connection closed');
      } else if (prevState === STATE_JOINING) {
        resetLobbyState();
        setError(503, 'Connection closed while joining lobby');
      }
    };
  }

  function handleHostLobby(cmd) {
    clearTransport();
    resetLobbyState();
    maxPlayers = Math.max(2, Math.min(8, cmd.maxPlayers || 4));
    localName = cmd.name || 'Host';
    lobbyMeta = cmd.meta || new Uint8Array(0);

    if (mode === 'broadcast') {
      localPeerId = 1;
      hostPeerId = 1;
      isHost = true;
      lobbyOpen = true;
      roomCode = cfg.roomCode || makeRoomCode();
      inviteUrl = buildInviteUrl(roomCode);
      state = STATE_HOSTING;
      peers.set(1, { peerId: 1, isHost: true, name: localName, connected: true, rttMs: 0, lossPctX10: 0, lastSeen: performance.now() });
      bc = openBroadcastChannel(roomCode);
      if (bc) {
        pushEvent({ tag: EV_PEER_JOINED, peerId: 1, isHost: true, name: localName });
        startHeartbeat(now => {
          bc?.postMessage({ type: 'ping', fromSession: clientSessionId, fromPeer: localPeerId, ts: now });
        });
      }
    } else {
      state = STATE_CREATING;
      const url = mode === 'webrtc' ? cfg.signalingUrl : cfg.relayUrl;
      connectWebSocket(url, { type: 'host', maxPlayers, name: localName, meta: toBase64(lobbyMeta) });
    }
  }

  function handleJoinLobby(cmd) {
    clearTransport();
    resetLobbyState();
    localName = cmd.name || 'Guest';
    const code = extractRoomCode(cmd.codeOrUrl);
    if (!code) {
      setError(400, 'Empty room code');
      return;
    }
    roomCode = code;
    inviteUrl = buildInviteUrl(code);
    state = STATE_JOINING;

    if (mode === 'broadcast') {
      bc = openBroadcastChannel(code);
      if (bc) {
        bc.postMessage({ type: 'join_req', fromSession: clientSessionId, name: localName });
        startHeartbeat(now => {
          bc?.postMessage({ type: 'ping', fromSession: clientSessionId, fromPeer: localPeerId, ts: now });
        });
      }
    } else {
      const url = mode === 'webrtc' ? cfg.signalingUrl : cfg.relayUrl;
      connectWebSocket(url, { type: 'join', roomCode: code, name: localName });
    }
  }

  function handleLeaveLobby() {
    if (bc) {
      if (isHost) {
        bc.postMessage({ type: 'host_closed', fromSession: clientSessionId });
      } else if (localPeerId) {
        bc.postMessage({ type: 'peer_left', fromSession: clientSessionId, peerId: localPeerId, reason: 0 });
      }
    }
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'leave', peerId: localPeerId }));
    }
    clearTransport();
    resetLobbyState();
  }

  function handleSetLobbyMeta(cmd) {
    if (!isHost) return;
    lobbyOpen = Boolean(cmd.open);
    lobbyMeta = cmd.meta || new Uint8Array(0);
    const pcount = cmd.playerCount || currentPlayerCount();
    if (bc) {
      bc.postMessage({ type: 'lobby_meta', fromSession: clientSessionId, open: lobbyOpen, playerCount: pcount, meta: toBase64(lobbyMeta) });
    }
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'meta', open: lobbyOpen, playerCount: pcount, meta: toBase64(lobbyMeta) }));
    }
    pushEvent({ tag: EV_LOBBY_META_UPDATED, state, open: lobbyOpen, playerCount: pcount, maxPlayers, meta: lobbyMeta });
  }

  function handleSendPacket(cmd) {
    if (state !== STATE_HOSTING && state !== STATE_CONNECTED) return;
    const targetPeer = cmd.targetKind === 0 ? cmd.targetPeer : cmd.targetKind === 2 ? hostPeerId : 0;
    if (cmd.targetKind === 2 && isHost) return;

    if (mode === 'broadcast' && bc) {
      bc.postMessage({
        type: 'pkt',
        fromSession: clientSessionId,
        fromPeer: localPeerId,
        toPeer: targetPeer || 0,
        channel: cmd.channel,
        payload: cmd.payload,
      });
      return;
    }

    if (mode === 'webrtc') {
      const targets = targetPeer
        ? [targetPeer]
        : Array.from(peers.keys()).filter(pid => pid !== localPeerId);
      for (const pid of targets) {
        const entry = rtcPeers.get(pid);
        const dc = cmd.channel === 1 ? entry?.unreliable : entry?.reliable;
        if (dc && dc.readyState === 'open') {
          dc.send(cmd.payload);
        } else if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'pkt', targetKind: 0, targetPeer: pid, channel: cmd.channel, payload: toBase64(cmd.payload) }));
        }
      }
      return;
    }

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'pkt',
        targetKind: cmd.targetKind,
        targetPeer,
        channel: cmd.channel,
        payload: toBase64(cmd.payload),
      }));
    }
  }

  function handleCopyToClipboard(text) {
    lastClipboard = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(lastClipboard).catch(() => {});
    }
  }

  function handleRequestClipboard() {
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      navigator.clipboard.readText().then(
        txt => {
          lastClipboard = txt || '';
          pushEvent({ tag: EV_CLIPBOARD_TEXT, text: lastClipboard });
        },
        () => {
          pushEvent({ tag: EV_CLIPBOARD_TEXT, text: lastClipboard });
        },
      );
    } else {
      pushEvent({ tag: EV_CLIPBOARD_TEXT, text: lastClipboard });
    }
  }

  function handleOpenInviteOverlay() {
    const share = inviteUrl || roomCode;
    if (share) handleCopyToClipboard(share);
    if (typeof cfg.onInviteOverlay === 'function') {
      cfg.onInviteOverlay({ roomCode, inviteUrl });
    }
  }

  function writeInboxWire(dstBytes) {
    const dv = new DataView(dstBytes.buffer, dstBytes.byteOffset, dstBytes.byteLength);
    let pos = 0;
    const cap = dstBytes.byteLength;

    function putU8(v) {
      if (pos + 1 > cap) return false;
      dv.setUint8(pos, v & 0xff);
      pos += 1;
      return true;
    }
    function putU16(v) {
      if (pos + 2 > cap) return false;
      dv.setUint16(pos, v & 0xffff, true);
      pos += 2;
      return true;
    }
    function putU32(v) {
      if (pos + 4 > cap) return false;
      dv.setUint32(pos, v >>> 0, true);
      pos += 4;
      return true;
    }
    function putU8Bytes(arr, maxLen) {
      const b = clampBytes(arr, maxLen);
      if (pos + 1 + b.length > cap) return false;
      putU8(b.length);
      dstBytes.set(b, pos);
      pos += b.length;
      return true;
    }

    putU8(NET_WIRE_VERSION);
    putU8(state);
    putU8((isHost ? 1 : 0) | (lobbyOpen ? 2 : 0));
    putU8(currentPlayerCount());
    putU8(maxPlayers);
    putU32(localPeerId);
    putU32(hostPeerId);
    putU8Bytes(utf8Bytes(roomCode, 64), 64);
    putU8Bytes(utf8Bytes(inviteUrl, 192), 192);
    putU8Bytes(utf8Bytes(startupInvite, 192), 192);
    startupInvite = '';
    putU8Bytes(lobbyMeta, 128);

    const peerList = Array.from(peers.values()).slice(0, 8);
    putU8(peerList.length);
    for (const p of peerList) {
      putU32(p.peerId);
      putU8((p.connected ? 1 : 0) | (p.isHost ? 2 : 0));
      putU16(p.rttMs || 0);
      putU16(p.lossPctX10 || 0);
    }

    const evs = pendingEvents.splice(0, 32);
    putU16(evs.length);
    for (const ev of evs) {
      putU8(ev.tag);
      if (ev.tag === EV_PEER_JOINED) {
        putU32(ev.peerId);
        putU8(ev.isHost ? 1 : 0);
        putU8Bytes(utf8Bytes(ev.name, 32), 32);
      } else if (ev.tag === EV_PEER_LEFT) {
        putU32(ev.peerId);
        putU8(ev.reason || 0);
      } else if (ev.tag === EV_LOBBY_META_UPDATED) {
        putU8(ev.state || state);
        putU8(ev.open ? 1 : 0);
        putU8(ev.playerCount || 0);
        putU8(ev.maxPlayers || maxPlayers);
        putU8Bytes(ev.meta || new Uint8Array(0), 128);
      } else if (ev.tag === EV_CLIPBOARD_TEXT) {
        putU8Bytes(utf8Bytes(ev.text, 192), 192);
      } else if (ev.tag === EV_ERROR_RAISED) {
        putU16(ev.code || 0);
        putU8Bytes(utf8Bytes(ev.detail, 64), 64);
      }
    }

    const pkts = pendingPackets.splice(0, 64);
    putU16(pkts.length);
    for (const pkt of pkts) {
      if (pos + 7 + pkt.payload.length > cap) break;
      putU32(pkt.fromPeer);
      putU8(pkt.channel);
      putU16(pkt.payload.length);
      dstBytes.set(pkt.payload, pos);
      pos += pkt.payload.length;
    }

    return pos;
  }

  function consumeOutboxWire(srcBytes, byteLen) {
    if (!byteLen || byteLen < 3) return;
    const dv = new DataView(srcBytes.buffer, srcBytes.byteOffset, byteLen);
    let pos = 0;
    const readU8 = () => (pos + 1 <= byteLen ? dv.getUint8(pos++) : 0);
    const readU16 = () => {
      if (pos + 2 > byteLen) return 0;
      const v = dv.getUint16(pos, true);
      pos += 2;
      return v;
    };
    const readU32 = () => {
      if (pos + 4 > byteLen) return 0;
      const v = dv.getUint32(pos, true);
      pos += 4;
      return v;
    };
    const readU8Slice = () => {
      const n = readU8();
      if (pos + n > byteLen) return new Uint8Array(0);
      const out = srcBytes.slice(pos, pos + n);
      pos += n;
      return out;
    };

    const ver = readU8();
    if (ver !== NET_WIRE_VERSION) return;
    const count = readU16();

    for (let i = 0; i < count && pos < byteLen; i++) {
      const tag = readU8();
      if (tag === CMD_HOST_LOBBY) {
        const mp = readU8();
        const name = decoder.decode(readU8Slice());
        const meta = readU8Slice();
        handleHostLobby({ maxPlayers: mp, name, meta });
      } else if (tag === CMD_JOIN_LOBBY) {
        const codeOrUrl = decoder.decode(readU8Slice());
        const name = decoder.decode(readU8Slice());
        handleJoinLobby({ codeOrUrl, name });
      } else if (tag === CMD_LEAVE_LOBBY) {
        handleLeaveLobby();
      } else if (tag === CMD_SET_LOBBY_META) {
        const open = readU8() !== 0;
        const playerCount = readU8();
        const meta = readU8Slice();
        handleSetLobbyMeta({ open, playerCount, meta });
      } else if (tag === CMD_OPEN_INVITE_OVERLAY) {
        handleOpenInviteOverlay();
      } else if (tag === CMD_SEND_PACKET) {
        const targetKind = readU8();
        const targetPeer = readU32();
        const channel = readU8();
        const plen = readU16();
        if (pos + plen > byteLen) break;
        const payload = srcBytes.slice(pos, pos + plen);
        pos += plen;
        handleSendPacket({ targetKind, targetPeer, channel, payload });
      } else if (tag === CMD_COPY_TO_CLIPBOARD) {
        handleCopyToClipboard(decoder.decode(readU8Slice()));
      } else if (tag === CMD_REQUEST_CLIPBOARD) {
        handleRequestClipboard();
      }
    }
  }

  return {
    mode,
    writeInboxWire,
    consumeOutboxWire,
    state: () => state,
    roomCode: () => roomCode,
    inviteUrl: () => inviteUrl,
    peers: () => Array.from(peers.values()),
    close: () => handleLeaveLobby(),
  };
}
