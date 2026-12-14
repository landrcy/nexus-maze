/* ==========================================================================
   js/net.js — Zero-Backend Single Global Server Transport (Trystero 0.27)
   Connects every player automatically to the single shared Nexus Maze server
   using parallel decentralized WebRTC relays (Nostr + MQTT + Torrent) plus
   BroadcastChannel for instant same-browser multi-tab testing/play.
   ========================================================================== */

window.NM = window.NM || {};

window.NM.Net = (() => {
  const APP_ID = 'landrcy.github.io/nexus-maze';
  const GLOBAL_ROOM = 'nexus-maze-global-v3';

  const RTC_CONFIG = {
    iceServers: [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
      { urls: 'stun:stun.cloudflare.com:3478' },
      { urls: 'stun:global.stun.twilio.com:3478' },
    ],
  };

  const STRATEGIES = [
    {
      id: 'nostr',
      label: 'Nostr',
      urls: [
        'https://esm.sh/@trystero-p2p/nostr@0.27.0',
        'https://cdn.jsdelivr.net/npm/@trystero-p2p/nostr@0.27.0/+esm',
      ],
    },
    {
      id: 'mqtt',
      label: 'MQTT',
      urls: [
        'https://esm.sh/@trystero-p2p/mqtt@0.27.0',
        'https://cdn.jsdelivr.net/npm/@trystero-p2p/mqtt@0.27.0/+esm',
      ],
    },
    {
      id: 'torrent',
      label: 'Torrent',
      urls: [
        'https://esm.sh/@trystero-p2p/torrent@0.27.0',
        'https://cdn.jsdelivr.net/npm/@trystero-p2p/torrent@0.27.0/+esm',
      ],
    },
  ];

  const modCache = new Map();
  function loadStrategy(strat) {
    if (modCache.has(strat.id)) return modCache.get(strat.id);
    const p = (async () => {
      for (const url of strat.urls) {
        try {
          const mod = await import(url);
          if (mod && typeof mod.joinRoom === 'function') return mod;
        } catch (_) {}
      }
      return null;
    })();
    modCache.set(strat.id, p);
    return p;
  }

  function makePeerId() {
    // Lexicographically sortable timestamp + random suffix for deterministic Host election
    const ts = Date.now().toString(36).padStart(9, '0');
    const rnd = Math.random().toString(36).slice(2, 7).padEnd(5, '0');
    return `nm_${ts}_${rnd}`;
  }

  class GlobalServer {
    constructor() {
      this.selfId = makePeerId();
      this.connected = false;
      this.bc = null;
      this.transports = [];
      this.activeStrategies = [];
      this.peerLinks = new Map(); // logicalId -> Map<stratId, { transport, rtcId }>
      this.rtcToLogical = new Map();
      this.bcPeers = new Set();
      this.seenMsgs = new Set();
      this.retryTimers = new Set();
      this.nonce = 0;
      this._msgSeq = 0;

      this.onMessage = null; // (fromId, type, payload)
      this.onPeerJoinSignal = null; // ()
      this.onPeerDisconnect = null; // (peerId)
      this.onStatusChange = null; // (label, online)

      window.addEventListener('beforeunload', () => {
        if (this.connected) {
          this.broadcast('bye', { id: this.selfId });
        }
      });
    }

    _schedule(fn, ms) {
      const tid = setTimeout(() => {
        this.retryTimers.delete(tid);
        fn();
      }, ms);
      this.retryTimers.add(tid);
    }

    _clearTimers() {
      for (const tid of this.retryTimers) clearTimeout(tid);
      this.retryTimers.clear();
    }

    join() {
      if (this.connected) return;
      this.nonce++;
      const myNonce = this.nonce;
      this.connected = true;
      this._emitStatus('Connecting…', false);

      // 1) Local BroadcastChannel for zero-latency same-browser tabs
      if (typeof BroadcastChannel !== 'undefined') {
        try {
          this.bc = new BroadcastChannel(`nm-bc-${GLOBAL_ROOM}`);
          this.bc.onmessage = (ev) => {
            const env = ev.data;
            if (!env || env.from === this.selfId) return;
            if (env.from) this.bcPeers.add(env.from);
            if (env.to && env.to !== this.selfId) return;
            this._handleEnvelope(env);
          };
        } catch (_) {}
      }

      // 2) Parallel decentralized Trystero 0.27 WebRTC relays
      this._connectWebRTC(myNonce);
    }

    leave() {
      if (!this.connected) return;
      this.nonce++;
      this._clearTimers();
      try { this.broadcast('bye', { id: this.selfId }); } catch (_) {}
      if (this.bc) {
        try { this.bc.close(); } catch (_) {}
        this.bc = null;
      }
      const old = this.transports.splice(0, this.transports.length);
      for (const t of old) {
        try { t.room.leave(); } catch (_) {}
      }
      this.activeStrategies = [];
      this.peerLinks.clear();
      this.rtcToLogical.clear();
      this.bcPeers.clear();
      this.seenMsgs.clear();
      this.connected = false;
      this._emitStatus('Offline', false);
    }

    async _connectWebRTC(myNonce) {
      await Promise.allSettled(
        STRATEGIES.map((strat) => this._attachStrategy(strat, myNonce))
      );
      if (myNonce !== this.nonce || !this.connected) return;
      if (this.transports.length === 0) {
        this._emitStatus('Local Only', false);
      } else {
        this._emitStatus();
      }
    }

    async _attachStrategy(strat, myNonce) {
      const mod = await loadStrategy(strat);
      if (!mod || myNonce !== this.nonce || !this.connected) return;

      let room = null;
      try {
        room = mod.joinRoom(
          {
            appId: APP_ID,
            identity: 'none',
            trickleIce: true,
            rtcConfig: RTC_CONFIG,
          },
          GLOBAL_ROOM
        );
      } catch (_) {
        return;
      }

      if (myNonce !== this.nonce || !this.connected) {
        try { room.leave(); } catch (_) {}
        return;
      }

      const rawAction = room.makeAction('nmmsg');
      const sendFn = Array.isArray(rawAction) ? rawAction[0] : rawAction?.send;
      const onMsgFn = Array.isArray(rawAction) ? rawAction[1] : rawAction?.onMessage;
      const isModern = !Array.isArray(rawAction);
      if (typeof sendFn !== 'function' || typeof onMsgFn !== 'function') {
        try { room.leave(); } catch (_) {}
        return;
      }

      const send = (env, rtcPeerId = null) => {
        try {
          const res = rtcPeerId
            ? (isModern ? sendFn(env, { target: rtcPeerId }) : sendFn(env, rtcPeerId))
            : sendFn(env);
          if (res && typeof res.catch === 'function') res.catch(() => {});
        } catch (_) {}
      };

      const entry = { id: strat.id, label: strat.label, room, send, peers: new Set() };
      this.transports.push(entry);
      if (!this.activeStrategies.includes(strat.label)) {
        this.activeStrategies.push(strat.label);
      }
      this._emitStatus();

      onMsgFn((env, ctx) => {
        if (myNonce !== this.nonce || !env || env.from === this.selfId) return;
        const rtcId = typeof ctx === 'string' ? ctx : ctx?.peerId;
        if (env.from && rtcId) {
          entry.peers.add(rtcId);
          this.rtcToLogical.set(`${strat.id}:${rtcId}`, env.from);
          let links = this.peerLinks.get(env.from);
          if (!links) {
            links = new Map();
            this.peerLinks.set(env.from, links);
          }
          links.set(strat.id, { transport: entry, rtcId });
        }
        if (env.to && env.to !== this.selfId) return;
        this._handleEnvelope(env);
      });

      const signalJoin = () => {
        if (myNonce !== this.nonce) return;
        if (this.onPeerJoinSignal) this.onPeerJoinSignal();
      };

      room.onPeerJoin((info) => {
        if (myNonce !== this.nonce) return;
        const rtcId = typeof info === 'string' ? info : info?.peerId;
        if (!rtcId) return;
        entry.peers.add(rtcId);
        signalJoin();
        const mapKey = `${strat.id}:${rtcId}`;
        this._schedule(() => { if (!this.rtcToLogical.has(mapKey)) signalJoin(); }, 450);
        this._schedule(() => { if (!this.rtcToLogical.has(mapKey)) signalJoin(); }, 1400);
      }, { replay: true });

      room.onPeerLeave((info) => {
        const rtcId = typeof info === 'string' ? info : info?.peerId;
        if (!rtcId) return;
        entry.peers.delete(rtcId);
        const mapKey = `${strat.id}:${rtcId}`;
        const logicalId = this.rtcToLogical.get(mapKey);
        this.rtcToLogical.delete(mapKey);
        if (!logicalId) return;
        const links = this.peerLinks.get(logicalId);
        if (links) {
          links.delete(strat.id);
          if (links.size === 0) {
            this.peerLinks.delete(logicalId);
            if (!this.bcPeers.has(logicalId) && this.onPeerDisconnect) {
              this.onPeerDisconnect(logicalId);
            }
          }
        }
      });
    }

    _emitStatus(override = null, onlineFlag = null) {
      if (!this.onStatusChange) return;
      if (override !== null) {
        this.onStatusChange(override, !!onlineFlag);
        return;
      }
      if (this.activeStrategies.length > 0) {
        this.onStatusChange(`Online (${this.activeStrategies.join('+')})`, true);
      } else {
        this.onStatusChange('Connecting…', false);
      }
    }

    _handleEnvelope(env) {
      if (!env || !env.type) return;
      if (env.mid) {
        if (this.seenMsgs.has(env.mid)) return;
        this.seenMsgs.add(env.mid);
        if (this.seenMsgs.size > 1600) {
          let drop = 400;
          for (const k of this.seenMsgs) {
            this.seenMsgs.delete(k);
            if (--drop <= 0) break;
          }
        }
      }
      if (env.type === 'bye') {
        const pid = env.from;
        this.bcPeers.delete(pid);
        this.peerLinks.delete(pid);
        if (this.onPeerDisconnect) this.onPeerDisconnect(pid);
        return;
      }
      if (this.onMessage) {
        this.onMessage(env.from, env.type, env.p);
      }
    }

    _makeEnv(type, payload, to = null) {
      this._msgSeq = (this._msgSeq + 1) & 0xfffff;
      return {
        mid: `${this.selfId.slice(-6)}_${this._msgSeq}`,
        from: this.selfId,
        to,
        type,
        p: payload,
      };
    }

    broadcast(type, payload) {
      if (!this.connected) return;
      const env = this._makeEnv(type, payload, null);
      if (this.bc) {
        try { this.bc.postMessage(env); } catch (_) {}
      }
      for (let i = 0; i < this.transports.length; i++) {
        this.transports[i].send(env);
      }
    }

    sendTo(peerId, type, payload) {
      if (!this.connected || !peerId) return;
      const env = this._makeEnv(type, payload, peerId);
      if (this.bc && this.bcPeers.has(peerId)) {
        try { this.bc.postMessage(env); } catch (_) {}
      }
      const links = this.peerLinks.get(peerId);
      if (links && links.size > 0) {
        links.forEach((lnk) => lnk.transport.send(env, lnk.rtcId));
      } else {
        for (let i = 0; i < this.transports.length; i++) {
          this.transports[i].send(env);
        }
      }
    }
  }

  return { GlobalServer, GLOBAL_ROOM };
})();
