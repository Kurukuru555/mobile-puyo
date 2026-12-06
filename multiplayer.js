(() => {
  'use strict';

  const PEER_PREFIX = 'neopuyo-v1-';
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const MAX_PLAYERS = 4;

  function generateRoomCode() {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    return code;
  }

  function normalizeRoomCode(input) {
    return String(input || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
  }

  class PuyoMultiplayer {
    constructor(callbacks = {}) {
      this.cb = callbacks;
      this.peer = null;
      this.isHost = false;
      this.roomCode = '';
      this.myId = '';
      this.myName = 'P1';
      this.inRoom = false;

      // Host-only map: playerId -> { conn, id, name, wins, alive }
      this.clients = new Map();
      // Guest-only connection to host
      this.hostConn = null;
      // Shared roster: [{ id, name, wins, alive, isHost }]
      this.players = [];
      this.matchActive = false;
    }

    isAvailable() {
      return typeof window.Peer === 'function';
    }

    getInviteUrl() {
      const url = new URL(window.location.href);
      url.searchParams.set('room', this.roomCode);
      return url.toString();
    }

    createRoom(name = 'P1', retryCount = 0) {
      if (!this.isAvailable()) {
        this.cb.onError?.('通信ライブラリの読み込みに失敗しました。ネット接続を確認してください。');
        return;
      }
      this.disconnect(true);
      this.isHost = true;
      this.roomCode = generateRoomCode();
      this.myId = 'host';
      this.myName = (name || 'P1').trim().slice(0, 8) || 'P1';
      this.players = [{ id: this.myId, name: this.myName, wins: 0, alive: true, isHost: true }];

      this.cb.onStatus?.('ルームを作成中...');

      try {
        this.peer = new window.Peer(PEER_PREFIX + this.roomCode, { debug: 0 });
      } catch (_) {
        this.cb.onError?.('接続の初期化に失敗しました。');
        return;
      }

      this.peer.on('open', () => {
        this.inRoom = true;
        this.cb.onRoomReady?.({
          roomCode: this.roomCode,
          inviteUrl: this.getInviteUrl(),
          isHost: true,
          myId: this.myId,
          players: this._publicRoster(),
        });
      });

      this.peer.on('connection', (conn) => {
        this._handleIncomingClient(conn);
      });

      this.peer.on('error', (err) => {
        if (err.type === 'unavailable-id' && retryCount < 3) {
          this.createRoom(this.myName, retryCount + 1);
          return;
        }
        this._handlePeerError(err);
      });

      this.peer.on('disconnected', () => {
        if (this.inRoom) {
          this.peer?.reconnect();
        }
      });
    }

    joinRoom(rawCode, name = '') {
      if (!this.isAvailable()) {
        this.cb.onError?.('通信ライブラリの読み込みに失敗しました。ネット接続を確認してください。');
        return;
      }
      const code = normalizeRoomCode(rawCode);
      if (code.length < 4) {
        this.cb.onError?.('4文字のルームコードを入力してください。');
        return;
      }

      this.disconnect(true);
      this.isHost = false;
      this.roomCode = code;
      this.myName = (name || '').trim().slice(0, 8);
      this.cb.onStatus?.(`ルーム ${code} に接続中...`);

      try {
        this.peer = new window.Peer(undefined, { debug: 0 });
      } catch (_) {
        this.cb.onError?.('接続の初期化に失敗しました。');
        return;
      }

      this.peer.on('open', (id) => {
        this.myId = id;
        const conn = this.peer.connect(PEER_PREFIX + code, { reliable: true });
        this.hostConn = conn;

        conn.on('open', () => {
          conn.send({ type: 'join', name: this.myName });
        });

        conn.on('data', (data) => {
          if (!data || typeof data !== 'object') return;
          this._handleGuestMessage(data);
        });

        conn.on('close', () => {
          const wasIn = this.inRoom;
          this.inRoom = false;
          this.hostConn = null;
          if (wasIn) {
            this.cb.onDisconnect?.('ホストとの接続が切れました。');
          }
        });

        conn.on('error', () => {
          this.cb.onError?.('通信エラーが発生しました。');
        });
      });

      this.peer.on('error', (err) => {
        this._handlePeerError(err);
      });
    }

    // --- Host Logic ---
    _handleIncomingClient(conn) {
      conn.on('open', () => {
        if (this.players.length >= MAX_PLAYERS) {
          conn.send({ type: 'reject', reason: 'このルームは満員（4人）です。' });
          setTimeout(() => conn.close(), 150);
          return;
        }
        if (this.matchActive) {
          conn.send({ type: 'reject', reason: '現在対戦中のため参加できません。' });
          setTimeout(() => conn.close(), 150);
          return;
        }
      });

      conn.on('data', (data) => {
        if (!data || typeof data !== 'object') return;
        const senderId = conn.peer;

        if (data.type === 'join') {
          if (this.players.length >= MAX_PLAYERS) {
            conn.send({ type: 'reject', reason: 'このルームは満員（4人）です。' });
            setTimeout(() => conn.close(), 150);
            return;
          }
          const slotNum = this.players.length + 1;
          const cleanName = (data.name || '').trim().slice(0, 8) || `P${slotNum}`;
          const playerObj = { id: senderId, name: cleanName, wins: 0, alive: true, isHost: false };
          this.clients.set(senderId, { conn, player: playerObj });
          this.players.push(playerObj);

          conn.send({
            type: 'welcome',
            myId: senderId,
            roomCode: this.roomCode,
            players: this._publicRoster(),
          });
          this._broadcastRoster();
          return;
        }

        if (!this.clients.has(senderId)) return;

        if (data.type === 'state') {
          const msg = { type: 'state', from: senderId, grid: data.grid, chain: data.chain || 0 };
          this._relayFromHost(msg, senderId);
          this.cb.onMessage?.(msg);
        } else if (data.type === 'attack') {
          const count = Number(data.count) || 0;
          if (count > 0 && this.matchActive) {
            const msg = { type: 'attack', from: senderId, count };
            this._relayFromHost(msg, senderId);
            this.cb.onMessage?.(msg);
          }
        } else if (data.type === 'ko') {
          this._markPlayerKO(senderId);
        }
      });

      conn.on('close', () => {
        const senderId = conn.peer;
        if (!this.clients.has(senderId)) return;
        this.clients.delete(senderId);
        this.players = this.players.filter((p) => p.id !== senderId);
        this._broadcastRoster();
        if (this.matchActive) {
          this._checkWinner();
        }
      });
    }

    _publicRoster() {
      return this.players.map((p) => ({
        id: p.id,
        name: p.name,
        wins: p.wins,
        alive: p.alive,
        isHost: p.isHost,
      }));
    }

    _broadcastToAll(msg) {
      for (const { conn } of this.clients.values()) {
        try {
          conn.send(msg);
        } catch (_) {}
      }
    }

    _relayFromHost(msg, excludeId) {
      for (const [id, { conn }] of this.clients.entries()) {
        if (id === excludeId) continue;
        try {
          conn.send(msg);
        } catch (_) {}
      }
    }

    _broadcastRoster() {
      const roster = this._publicRoster();
      this._broadcastToAll({ type: 'roster', players: roster });
      this.cb.onRoster?.(roster);
    }

    startMatch() {
      if (!this.isHost || this.players.length < 2) return;
      this.matchActive = true;
      const seed = Math.floor(Math.random() * 1000000000);
      this.players.forEach((p) => { p.alive = true; });
      const roster = this._publicRoster();
      const msg = { type: 'start', seed, players: roster };
      this._broadcastToAll(msg);
      this.cb.onRoster?.(roster);
      this.cb.onMessage?.(msg);
    }

    _markPlayerKO(playerId) {
      if (!this.matchActive) return;
      const target = this.players.find((p) => p.id === playerId);
      if (!target || !target.alive) return;
      target.alive = false;
      const koMsg = { type: 'player_ko', id: playerId, players: this._publicRoster() };
      this._broadcastToAll(koMsg);
      this.cb.onMessage?.(koMsg);
      this._checkWinner();
    }

    _checkWinner() {
      if (!this.matchActive) return;
      const alivePlayers = this.players.filter((p) => p.alive);
      if (alivePlayers.length <= 1) {
        this.matchActive = false;
        const winner = alivePlayers[0] || null;
        if (winner) winner.wins += 1;
        const endMsg = {
          type: 'match_end',
          winnerId: winner ? winner.id : null,
          winnerName: winner ? winner.name : '引き分け',
          players: this._publicRoster(),
        };
        this._broadcastToAll(endMsg);
        this.cb.onMessage?.(endMsg);
      }
    }

    // --- Guest Logic ---
    _handleGuestMessage(data) {
      if (data.type === 'reject') {
        this.cb.onError?.(data.reason || '参加できませんでした。');
        this.disconnect(true);
        return;
      }
      if (data.type === 'welcome') {
        this.inRoom = true;
        this.myId = data.myId;
        this.players = data.players || [];
        this.cb.onRoomReady?.({
          roomCode: this.roomCode,
          inviteUrl: this.getInviteUrl(),
          isHost: false,
          myId: this.myId,
          players: this.players,
        });
        return;
      }
      if (data.type === 'roster') {
        this.players = data.players || [];
        this.cb.onRoster?.(this.players);
        return;
      }
      if (data.type === 'start') {
        this.matchActive = true;
        this.players = data.players || this.players;
        this.cb.onRoster?.(this.players);
        this.cb.onMessage?.(data);
        return;
      }
      if (data.type === 'player_ko') {
        this.players = data.players || this.players;
        this.cb.onRoster?.(this.players);
        this.cb.onMessage?.(data);
        return;
      }
      if (data.type === 'match_end') {
        this.matchActive = false;
        this.players = data.players || this.players;
        this.cb.onRoster?.(this.players);
        this.cb.onMessage?.(data);
        return;
      }
      this.cb.onMessage?.(data);
    }

    // --- Outgoing Actions (Host or Guest) ---
    sendState(gridStr, chain = 0) {
      if (!this.inRoom) return;
      if (this.isHost) {
        this._broadcastToAll({ type: 'state', from: this.myId, grid: gridStr, chain });
      } else if (this.hostConn && this.hostConn.open) {
        try {
          this.hostConn.send({ type: 'state', grid: gridStr, chain });
        } catch (_) {}
      }
    }

    sendAttack(count) {
      if (!this.inRoom || count <= 0) return;
      if (this.isHost) {
        this._broadcastToAll({ type: 'attack', from: this.myId, count });
      } else if (this.hostConn && this.hostConn.open) {
        try {
          this.hostConn.send({ type: 'attack', count });
        } catch (_) {}
      }
    }

    sendKO() {
      if (!this.inRoom) return;
      if (this.isHost) {
        this._markPlayerKO(this.myId);
      } else if (this.hostConn && this.hostConn.open) {
        try {
          this.hostConn.send({ type: 'ko' });
        } catch (_) {}
      }
    }

    _handlePeerError(err) {
      const type = err?.type || '';
      if (type === 'peer-unavailable') {
        this.cb.onError?.('ルームが見つかりません。コードを確認してください。');
      } else if (type === 'network' || type === 'server-error' || type === 'socket-error') {
        this.cb.onError?.('サーバーに接続できませんでした。ネット環境を確認してください。');
      } else {
        this.cb.onError?.('接続に失敗しました。もう一度お試しください。');
      }
    }

    disconnect(silent = false) {
      this.inRoom = false;
      this.matchActive = false;
      for (const { conn } of this.clients.values()) {
        try { conn.close(); } catch (_) {}
      }
      this.clients.clear();
      if (this.hostConn) {
        try { this.hostConn.close(); } catch (_) {}
        this.hostConn = null;
      }
      if (this.peer) {
        try { this.peer.destroy(); } catch (_) {}
        this.peer = null;
      }
      this.players = [];
      if (!silent) {
        this.cb.onDisconnect?.('ルームを退出しました。');
      }
    }
  }

  window.PuyoMultiplayer = PuyoMultiplayer;
})();
