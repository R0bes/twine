/* Connection to the Twine server.
   Exposes the small document API the app uses (doc / collection / where / orderBy / onSnapshot / set / update / delete),
   presence for "who is here", and a download helper. One WebSocket carries everything; it reconnects on its own. */
(function () {
  const docSnap = m => ({
    id: m.path.split('/').pop(),
    exists: !!m.data,
    data: () => m.data,
    metadata: { fromCache: false, hasPendingWrites: false }
  });
  const querySnap = m => {
    const docs = m.docs.map(d => ({ id: d.id, data: () => d.data }));
    return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } };
  };

  function connect(board) {
    return new Promise((resolve, reject) => {
      const url =
        (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws?b=' + encodeURIComponent(board);
      let ws = null,
        ready = false,
        seq = 0,
        myId = null,
        presence = {},
        peersCb = null,
        buddyCb = null,
        seatCb = null,
        seatMsg = null,
        retry = 500;
      const subs = new Map(),
        pending = new Map(),
        outbox = [];

      const send = m => {
        if (ws && ws.readyState === 1) ws.send(JSON.stringify(m));
        else outbox.push(m);
      };

      function open() {
        ws = new WebSocket(url);
        ws.onopen = () => {
          retry = 500;
          for (const [id, s] of subs) ws.send(JSON.stringify({ t: 'sub', id, ...s.spec }));
          ws.send(JSON.stringify({ t: 'presence', data: presence }));
          while (outbox.length) ws.send(JSON.stringify(outbox.shift()));
        };
        ws.onmessage = e => {
          let m;
          try {
            m = JSON.parse(e.data);
          } catch (x) {
            return;
          }
          if (m.t === 'hello') {
            myId = m.id;
            if (!ready) {
              ready = true;
              resolve(api);
            } else buddyCb?.({ proposals: true, link: true }); // whatever was missed while the connection was gone
            return;
          }
          if (m.t === 'snap') {
            const s = subs.get(m.id);
            if (!s) return;
            if (m.docs) s.rows = new Map(m.docs.map(d => [d.id, d.data]));
            if (m.changed) {
              if (!s.rows) return;
              for (const d of m.changed) s.rows.set(d.id, d.data);
              for (const k of m.removed) s.rows.delete(k);
            }
            s.next(s.rows ? querySnap({ docs: [...s.rows].map(([id, data]) => ({ id, data })) }) : docSnap(m));
            return;
          }
          if (m.t === 'ack') {
            const p = pending.get(m.id);
            if (p) {
              pending.delete(m.id);
              m.ok ? p.res() : p.rej({ code: m.error || 'failed' });
            }
            return;
          }
          if (m.t === 'seat') {
            seatMsg = m;
            if (seatCb) seatCb(m);
            return;
          }
          if (m.t === 'buddy') return void buddyCb?.(m);
          if (m.t === 'peers' && peersCb)
            peersCb({
              peers: m.peers.map(p => ({
                id: p.id,
                presence: p.presence || {},
                isMe: p.id === myId,
                sameTab: p.id === myId
              }))
            });
        };
        ws.onclose = ev => {
          if (!ready) {
            reject({ code: ev.code === 4001 ? 'denied' : 'unavailable' });
            return;
          }
          // access was taken away or the board is gone
          if (ev.code === 4001) return top.location.replace('/');
          for (const p of pending.values()) p.rej({ code: 'unavailable' });
          pending.clear();
          setTimeout(open, retry);
          retry = Math.min(retry * 2, 8000);
        };
      }

      function write(op, path, data) {
        const id = ++seq;
        return new Promise((res, rej) => {
          pending.set(id, { res, rej });
          send({ t: 'write', id, op, path, data });
        });
      }
      function subscribe(spec, next, err) {
        const id = ++seq;
        subs.set(id, { spec, next, err });
        send({ t: 'sub', id, ...spec });
        return () => {
          subs.delete(id);
          send({ t: 'unsub', id });
        };
      }
      function query(col, where = [], order = null) {
        return {
          where: (k, op, v) => query(col, [...where, [k, v]], order),
          orderBy: (k, dir = 'asc') => query(col, where, [k, dir]),
          onSnapshot: (next, err) => subscribe({ kind: 'query', col, where, order }, next, err)
        };
      }
      const db = {
        doc: path => ({
          set: d => write('set', path, d),
          update: d => write('update', path, d),
          delete: () => write('delete', path),
          onSnapshot: (next, err) => subscribe({ kind: 'doc', path }, next, err)
        }),
        collection: col => query(col)
      };
      const room = {
        presence: async p => {
          presence = { ...presence, ...p };
          send({ t: 'presence', data: presence });
        },
        onPeers: cb => {
          peersCb = cb;
        }
      };
      const api = {
        db,
        room,
        // what this browser did with something Buddy wanted to show
        shown: (act, state) => send({ t: 'shown', act, state }),
        // what concerns Buddy: proposals, actions, settings, the connection
        onBuddy: cb => {
          buddyCb = cb;
        },
        close: () => {
          ws.onclose = null;
          ws.close();
        },
        onSeat: cb => {
          seatCb = cb;
          if (seatMsg) cb(seatMsg);
        }
      };
      open();
    });
  }

  // Exports are plain browser downloads.
  const downloads = {
    async save({ filename, data }) {
      const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: filename });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
  };

  window.TwineNet = { connect, downloads };
})();
