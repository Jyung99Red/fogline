// The online tab of the title screen: make a room or join one by its
// 4-digit code, then the room itself: its code, the mode and the bots'
// difficulty (the host sets them), the maps played, and four slots. A slot
// holds a player, a bot (AI 补位) or nobody (空位): anyone may move to a
// free slot, and the host turns a free slot between bot and nobody. In 2v2
// slots 1-2 play slots 3-4. The room itself is net/room.js; this page part
// shows it and hands its rounds to App. The name is kept in localStorage.
const Online = (() => {
    const C = () => gameConfig;
    const $ = id => document.getElementById(id);
    const KEY = 'fogline.online.v1';
    let room = null, view = null, msg = '', busy = false;
    const MODE = { ffa: '4 人乱斗', duo: '2v2 组队' };
    const DIFF = { easy: '简单', normal: '普通', hard: '困难' };
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function load() { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || {}; } catch (_) { return {}; } }
    function save() { try { localStorage.setItem(KEY, JSON.stringify({ name: $('ol-name').value.trim(), code: $('ol-code').value.trim() })); } catch (_) { /* ignore */ } }

    function init() {
        const s = load();
        $('ol-name').value = s.name || `玩家${Math.floor(100 + Math.random() * 900)}`;
        $('ol-code').value = s.code || '';
        // Typing here is not playing: keep the keys from the game's shortcuts (V, P, Esc ...).
        for (const el of [$('ol-name'), $('ol-code')]) {
            el.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') (el.id === 'ol-code' ? join : create)(); });
            el.addEventListener('input', save);
        }
        $('ol-code').addEventListener('input', () => { $('ol-code').value = $('ol-code').value.replace(/\D/g, '').slice(0, 4); });
        $('ol-host').addEventListener('click', () => { Sfx.unlock(); Sfx.ui(); create(); });
        $('ol-join').addEventListener('click', () => { Sfx.unlock(); Sfx.ui(); join(); });
        $('ol-leave').addEventListener('click', () => { Sfx.ui(); leave(); });
        document.querySelectorAll('#ol-mode button').forEach(b => b.addEventListener('click', () => { Sfx.ui(); room?.setMode(b.dataset.v); }));
        document.querySelectorAll('#ol-diff button').forEach(b => b.addEventListener('click', () => { Sfx.ui(); room?.setDifficulty(b.dataset.v); }));
        $('ol-slots').addEventListener('click', e => {
            const b = e.target.closest('button[data-act]');
            if (!b || !room) return;
            Sfx.ui();
            if (b.dataset.act === 'seat') room.seat(Number(b.dataset.i)); else room.toggleSlot(Number(b.dataset.i));
        });
        render();
    }
    const profile = () => ({ name: $('ol-name').value.trim(), pistol: Menu.pistolMods() });

    async function create() {
        if (room || busy) return;
        busy = true; msg = '正在创建房间…'; render();
        const r = Room.create({ hooks });
        room = r;
        try { await r.host(profile()); msg = '房间已建好：把房间号告诉朋友'; }
        catch (e) { if (room === r) room = null; msg = e.message || String(e); }
        busy = false; render();
    }
    async function join() {
        if (room || busy) return;
        const code = $('ol-code').value.trim();
        if (!/^\d{4}$/.test(code)) { msg = '请输入 4 位房间号'; render(); return; }
        save();
        busy = true; msg = `正在加入房间 ${code}…`; render();
        const r = Room.create({ hooks });
        room = r;
        try { await r.join(code, profile()); msg = '已连接，等待房主…'; }
        catch (e) { if (room === r) room = null; msg = e.message || String(e); }
        busy = false; render();
    }
    function leave() {
        if (!room) return;
        room.leave();
        room = null; view = null; msg = '已离开房间';
        if (App.inOnline) App.onlineEnded();
        render();
    }

    // What the room tells this page.
    const hooks = {
        lobby(v) {
            // The first sight of the room replaces "connecting"; later notices (who came, who left) stay.
            if (!view) msg = '';
            view = v;
            // The match is over and the host brought everyone back: the room again.
            if (v.phase === 'lobby' && App.inOnline) { App.onlineEnded(); Menu.open('online'); }
            render();
        },
        round(setup, role) { return App.startOnline(setup, role, room); },
        snapshot(m) { App.onlineSnapshot(m); },
        score(s) { App.onlineScore(s); },
        notice(text) { if (App.inOnline && App.playing) Hud.toast(text); else { msg = text; render(); } },
        closed(why) {
            room = null; view = null; msg = why || '房间已关闭';
            if (App.inOnline) App.onlineEnded();
            Menu.open('online');
            render();
        }
    };

    // The title screen's big button while a room is open (or the online tab is).
    function primaryInfo() {
        if (busy) return { label: '连接中…', disabled: true };
        if (!room || !view) return room ? { label: '连接中…', disabled: true } : { label: '创建房间', disabled: false };
        if (view.phase !== 'lobby') return { label: '比赛进行中', disabled: true };
        if (room.role === 'host') return view.playable ? { label: '开始对战', disabled: false } : { label: '至少需要两方', disabled: true };
        return { label: '等待房主开始', disabled: true };
    }
    function primary() {
        if (!room) create();
        else if (room.role === 'host' && view?.phase === 'lobby') { Sfx.unlock(); room.start(); }
    }

    function slotHtml(s, i) {
        const v = view, duo = v.mode === 'duo', team = duo ? (i < 2 ? 0 : 1) : i;
        const color = '#' + C().teamColors[team].toString(16).padStart(6, '0');
        const free = s.kind !== 'human', lobby = v.phase === 'lobby', host = room?.role === 'host';
        const tags = (s.host ? '<em>房主</em>' : '') + (i === v.you ? '<em class="you">你</em>' : '');
        const name = s.kind === 'human' ? esc(s.name) : s.kind === 'ai' ? `AI 补位 <small>${DIFF[v.difficulty]}</small>` : '空位';
        const acts = free && lobby
            ? `<button data-act="seat" data-i="${i}">坐这里</button>` + (host ? `<button data-act="toggle" data-i="${i}">${s.kind === 'ai' ? '改为空位' : '改为 AI'}</button>` : '')
            : '';
        return `<div class="ol-slot k-${s.kind}${i === v.you ? ' me' : ''}" style="--k:${color}">` +
            `<div class="sl-top"><span>${duo ? (i < 2 ? '蓝队' : '红队') : `${i + 1} 号位`}</span>${tags}</div>` +
            `<b class="sl-name">${name}</b><div class="sl-acts">${acts}</div></div>`;
    }
    function render() {
        const inRoom = !!room && !!view;
        $('ol-out').hidden = inRoom;
        $('ol-in').hidden = !inRoom;
        $('ol-host').disabled = $('ol-join').disabled = busy || !!room;
        $('ol-msg').textContent = msg;
        const humans = inRoom ? view.slots.filter(s => s.kind === 'human').length : 0;
        $('sum-online').innerHTML = inRoom
            ? `房间 <em>${esc(view.code)}</em> · ${MODE[view.mode]} · ${humans} 名玩家${view.phase === 'match' ? ' · 比赛中' : ''}`
            : room ? '连接中…' : '创建房间，或输入房间号加入';
        if (inRoom) {
            const host = room.role === 'host';
            $('ol-room').textContent = view.code;
            document.querySelectorAll('#ol-mode button').forEach(b => { b.classList.toggle('on', b.dataset.v === view.mode); b.disabled = !host || view.phase !== 'lobby'; });
            document.querySelectorAll('#ol-diff button').forEach(b => { b.classList.toggle('on', b.dataset.v === view.difficulty); b.disabled = !host || view.phase !== 'lobby'; });
            $('ol-maps').textContent = `${C().match.rounds} 局 ${C().match.wins} 胜 · ` + C().mapOrder.map(id => C().maps[id].name.replace('地图', '')).join(' → ') + ' 地图';
            $('ol-slots').innerHTML = view.slots.map(slotHtml).join('');
            $('ol-slots').classList.toggle('duo', view.mode === 'duo');
        }
        Menu.updateStart();
    }

    return {
        init, primary, primaryInfo, leave,
        get inRoom() { return !!room; },
        get room() { return room; }
    };
})();
