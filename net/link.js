// The channels between the machines of one online room, carried over from
// Block Knight (E:\block-knight\net\link.js) and widened from one guest to
// several. A room is a 4-digit code. Everyone meets through a PeerJS
// signalling server (the free public one unless the address says
// ?peer=host:port, for a self-hosted PeerServer) and then talks directly
// over WebRTC, the host to each guest (a star); the server never carries
// the game. With ?link=local the tabs of one browser talk over a
// BroadcastChannel instead: no network at all, for trying a room on one
// computer and for tests.
//
// A link knows nothing about the game. on: { open(peer) a channel is up,
// message(peer, msg), close(peer) it is gone, status(text) for the room
// screen }. `peer` names the other end: a guest's id on the host, 'host' on
// a guest. host(code) resolves once the room exists and takes up to `max`
// guests; join(code) resolves once connected. Failures reject with an
// Error whose message is fit to show; `code: 'taken'` means pick another
// room code.
const NetLink = (() => {
    const PREFIX = 'fogline-1-';
    const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
    const params = () => new URLSearchParams(window.location.search);
    const kind = () => params().get('link') === 'local' ? 'local' : 'peer';
    const randomCode = () => String(Math.floor(1000 + Math.random() * 9000));
    const fail = (message, code) => Object.assign(new Error(message), { code });
    const timeoutSeconds = () => gameConfig.net.connectSeconds;

    // ---- PeerJS ----
    function peerOptions() {
        const at = params().get('peer'), options = { debug: 1, config: { iceServers: ICE } };
        if (!at) return options;
        const [host, port] = at.split(':');
        return { ...options, host, port: Number(port) || 9000, path: '/', secure: window.location.protocol === 'https:' && !/^(localhost|127\.)/.test(host) };
    }
    const PEER_ERRORS = {
        'peer-unavailable': '房间号不存在，或房主已经离开',
        'unavailable-id': '这个房间号正被占用',
        network: '连不上联机服务器，请检查网络',
        'server-error': '联机服务器出错，请稍后再试',
        'socket-error': '连不上联机服务器，请检查网络',
        'socket-closed': '和联机服务器的连接断了',
        'browser-incompatible': '这个浏览器不支持联机（WebRTC）',
        webrtc: '两台设备之间没能直接连上'
    };
    const peerError = e => fail(PEER_ERRORS[e?.type] || e?.message || String(e), e?.type === 'unavailable-id' ? 'taken' : e?.type);

    function peerLink(on, max) {
        let peer = null, closed = false;
        const conns = new Map(); // peer -> DataConnection
        function attach(c, key) {
            let up = false;
            const opened = () => { if (!up && conns.get(key) === c && !closed) { up = true; on.open?.(key); } };
            conns.set(key, c);
            // A guest's connection is already open when it is attached. The
            // other side's first message can come before this side's 'open'
            // event: data means the channel is up, so it opens first.
            if (c.open) opened(); else c.on('open', opened);
            c.on('data', data => { opened(); if (conns.get(key) === c && !closed) on.message?.(key, data); });
            c.on('close', () => { if (conns.get(key) === c && !closed) { conns.delete(key); on.close?.(key); } });
            c.on('error', () => { /* a close follows */ });
        }
        function make(id) {
            if (typeof Peer !== 'function') throw fail('联机组件没有加载');
            const p = id ? new Peer(id, peerOptions()) : new Peer(peerOptions());
            // The signalling server dropped us: the data channels are not
            // affected, but a host still taking guests needs the server back.
            p.on('disconnected', () => { if (!closed && !p.destroyed) { on.status?.('联机服务器断开，正在重连…'); try { p.reconnect(); } catch (_) { /* gone */ } } });
            return p;
        }
        function opened(p) {
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(fail('连接联机服务器超时，请检查网络')), timeoutSeconds() * 1000);
                p.on('open', id => { clearTimeout(timer); resolve(id); });
                p.on('error', e => { clearTimeout(timer); reject(peerError(e)); });
            });
        }
        return {
            kind: 'peer',
            async host(code) {
                peer = make(PREFIX + code);
                peer.on('connection', c => {
                    if (closed || conns.size >= max) { c.on('open', () => { try { c.send({ t: 'full' }); } catch (_) { /* gone */ } setTimeout(() => c.close(), 300); }); return; }
                    attach(c, c.peer);
                });
                await opened(peer);
            },
            async join(code) {
                peer = make();
                await opened(peer);
                await new Promise((resolve, reject) => {
                    const c = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
                    const timer = setTimeout(() => reject(fail('连接超时：请确认房间号，以及房主还在等待')), timeoutSeconds() * 1000);
                    const done = error => { clearTimeout(timer); if (error) reject(error); else { attach(c, 'host'); resolve(); } };
                    c.on('open', () => done());
                    c.on('error', e => done(peerError(e)));
                    peer.on('error', e => done(peerError(e)));
                });
            },
            send(key, msg) {
                const c = conns.get(key);
                if (!c?.open) return false;
                try { c.send(msg); return true; } catch (_) { return false; }
            },
            // Let one guest go; the room stays open.
            drop(key) {
                const c = conns.get(key);
                conns.delete(key);
                try { c?.close(); } catch (_) { /* already gone */ }
            },
            close() {
                closed = true;
                for (const c of conns.values()) { try { c.close(); } catch (_) { /* already gone */ } }
                conns.clear();
                try { peer?.destroy(); } catch (_) { /* already gone */ }
                peer = null;
            }
        };
    }

    // ---- tabs of one browser ----
    function localLink(on, max) {
        const me = Math.random().toString(36).slice(2);
        let channel = null, closed = false, hostId = null;
        const others = new Set();
        const post = data => channel?.postMessage({ from: me, ...data });
        function listen(code, handle) {
            channel = new BroadcastChannel(`${PREFIX}${code}`);
            channel.onmessage = ({ data }) => { if (!closed && data && data.from !== me) handle(data); };
        }
        const bye = () => post({ kind: 'bye' });
        window.addEventListener('pagehide', bye);
        const keyOf = from => (from === hostId ? 'host' : from);
        function data(d) {
            if (d.kind === 'msg' && d.to === me && (others.has(d.from) || d.from === hostId)) on.message?.(keyOf(d.from), d.msg);
            else if (d.kind === 'bye' && (others.has(d.from) || d.from === hostId)) {
                const key = keyOf(d.from);
                others.delete(d.from); if (d.from === hostId) hostId = null;
                on.close?.(key);
            }
        }
        return {
            kind: 'local',
            async host(code) {
                // Someone already hosting this code answers a probe.
                let taken = false;
                listen(code, d => {
                    if (d.kind === 'taken' && d.to === me) taken = true;
                    else if (d.kind === 'probe' && !taken) post({ kind: 'taken', to: d.from });
                    else if (d.kind === 'join' && !others.has(d.from) && others.size < max) { others.add(d.from); post({ kind: 'welcome', to: d.from }); on.open?.(d.from); }
                    else if (d.kind === 'join' && !others.has(d.from)) post({ kind: 'full', to: d.from });
                    else data(d);
                });
                post({ kind: 'probe' });
                await new Promise(resolve => setTimeout(resolve, 250));
                if (taken) { channel.close(); channel = null; throw fail('这个房间号正被占用', 'taken'); }
            },
            async join(code) {
                await new Promise((resolve, reject) => {
                    const timer = setTimeout(() => reject(fail('房间号不存在，或房主已经离开')), Math.min(3, timeoutSeconds()) * 1000);
                    listen(code, d => {
                        if (d.kind === 'welcome' && d.to === me && !hostId) { hostId = d.from; clearTimeout(timer); resolve(); on.open?.('host'); }
                        else if (d.kind === 'full' && d.to === me) { clearTimeout(timer); reject(fail('房间已满')); }
                        else data(d);
                    });
                    post({ kind: 'join' });
                });
            },
            send(key, msg) {
                const to = key === 'host' ? hostId : others.has(key) ? key : null;
                if (!to || closed) return false;
                post({ kind: 'msg', to, msg });
                return true;
            },
            drop(key) { if (others.delete(key)) post({ kind: 'msg', to: key, msg: { t: 'kick' } }); },
            close() {
                if (closed) return;
                bye(); closed = true;
                window.removeEventListener('pagehide', bye);
                channel?.close(); channel = null; others.clear(); hostId = null;
            }
        };
    }

    // A link of the kind the address asks for, taking up to `max` guests when hosting.
    function create(on = {}, { max = gameConfig.net.maxGuests } = {}) { return kind() === 'local' ? localLink(on, max) : peerLink(on, max); }
    return { create, randomCode, kind };
})();
