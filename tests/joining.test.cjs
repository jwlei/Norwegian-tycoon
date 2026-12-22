const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.join(__dirname, "..", "js", file), "utf8").replace(/\r\n/g, "\n");
const source = read("connection.js");
const slice = (from, to, text = source) => {
    const start = text.indexOf(from);
    const end = text.indexOf(to, start);
    assert.ok(start >= 0 && end > start, `no longer contains: ${from}`);
    return text.slice(start, end);
};
const settle = async () => { for (let i = 0; i < 20; i++) { await Promise.resolve(); } };
const deferred = () => { const d = {}; d.promise = new Promise((resolve, reject) => Object.assign(d, { resolve, reject })); return d; };

// The menu and its two dialogs, with a clock that only moves when a test runs it.
function menu(globals = {}) {
    const elements = new Map();
    const element = id => {
        if (!elements.has(id)) {
            const classes = new Set();
            const attributes = {};
            elements.set(id, {
                id, value: "", textContent: "", hidden: false, disabled: false, handlers: {},
                classList: {
                    toggle: (name, on) => { on ? classes.add(name) : classes.delete(name); },
                    contains: name => classes.has(name)
                },
                setAttribute(name, value) { attributes[name] = value; },
                getAttribute: name => attributes[name],
                addEventListener(type, callback) { this.handlers[type] = callback; },
                click() { return this.handlers.click.call(this); },
                type(text) { this.value = text; this.handlers.input.call(this); },
                focus() {}
            });
        }
        return elements.get(id);
    };
    const timers = new Map();
    let nextTimer = 1;
    const context = vm.createContext({
        console: { error() {}, warn() {} },
        document: { getElementById: element, querySelectorAll: () => [] },
        setTimeout: callback => { timers.set(nextTimer, callback); return nextTimer++; },
        clearTimeout: id => timers.delete(id),
        currentGame: null, currentPlayerName: null, pendingNewGameName: false, pendingSpectatorJoinName: null,
        saved: [], seated: [], left: [], toasts: [], dialogs: [], prompts: [],
        rememberedName: "", MAX_PLAYERS: 4, BOT_NAMES: ["Bot A", "Bot B", "Bot C"],
        PresidentPlayer: class { constructor(name, playerKey) { Object.assign(this, { name, playerKey }); } },
        CustomRulesUI: { quickPlayRules: () => ({}) },
        GameLayout: { updateSharedView() {}, updatePlayerView() {} },
        getPlayerKey: () => "me", localizedMessage: text => text,
        readLastUsedPlayerName: () => context.rememberedName,
        saveLastUsedPlayerName: name => context.saved.push(name),
        showDialog: (name, visible) => context.dialogs.push([name, visible]),
        showGameToast: text => context.toasts.push(text), showNotice: text => context.toasts.push(text),
        promptForPlayerName: (...args) => context.prompts.push(args),
        showSpectatorJoinToast() {}, registerWaitingSpectator() {}, clearWaitingSpectator() {},
        scheduleBotLoop() {}, disconnectGameListener() {}, watchCardAppearance() {},
        applyPlayerIdentity: async () => {}, PlayerIdentity: { isRecoveryPin: pin => /^(?:\d{3,4}|\d{6})$/.test(pin) },
        ...globals
    });
    vm.runInContext(slice("function sanitizePlayerName(", "function availablePlayerName(", read("game.js")) +
        slice("        // A new human takes over", "        var spectatorJoinPending = false;") +
        slice("        var quickPlayPlayerCount", '        document.getElementById("quickPlayButton").addEventListener') +
        slice("        function showPublicLobbyError(", "        function updatePublicLobbies(") +
        slice("        function joinGameById(", "        function connectGame(") +
        slice('        document.getElementById("dialogPlayerNameTxt").addEventListener("input"',
            '        document.getElementById("playerRecoveryPin").addEventListener("keydown"') +
        slice('        document.getElementById("dialogPlayerNameCancel")', "        document.getElementById('leaveGameButton')"), context);
    return { context, element, timeOut: () => { const due = [...timers.values()]; timers.clear(); due.forEach(run => run()); } };
}

// A room whose answers wait until the test gives them.
function joinableRoom(globals = {}) {
    const read = deferred();
    const page = menu({
        firebase: { database: () => ({ ref: () => ({ once: () => read.promise }) }) },
        GamePresence: { isExpired: () => false },
        PresidentGame: class { constructor(id) { this.id = id; } },
        connectGame: afterConnect => { page.connected = afterConnect; },
        ...globals
    });
    page.context.joinRememberedPlayerOrPrompt = () => page.context.seated.push(page.context.currentGame.id);
    page.answer = async () => { read.resolve({ exists: () => true, val: () => ({ status: "O" }) }); await settle(); };
    page.join = () => { page.element("dialogJoinGameId").value = "123"; page.element("dialogJoinGameOk").click(); };
    return page;
}

test("joining with a code shows progress, and a late answer after Avbryt seats nobody", async () => {
    for (const cancelAt of ["read", "connect", "never"]) {
        const page = joinableRoom();
        const { context, element } = page;
        page.join();
        assert.equal(element("dialogJoinGameOk").textContent, "Kobler til …");
        assert.equal(element("dialogJoinGameOk").disabled, true);
        if (cancelAt == "read") { element("dialogJoinGameCancel").click(); }
        await page.answer();
        if (cancelAt == "connect") { element("dialogJoinGameCancel").click(); }
        // connectGame only reports a snapshot for the game the page is still in.
        if (context.currentGame != null) { page.connected(); }
        assert.deepEqual([...context.seated], cancelAt == "never" ? ["123"] : [], `Avbryt: ${cancelAt}`);
        assert.equal(context.currentGame == null, cancelAt != "never");
        assert.equal(element("dialogJoinGameOk").textContent, "Delta");
        assert.equal(element("dialogJoinGameOk").disabled, false);
    }
});

test("a join without an answer ends in an error the player can retry from", async () => {
    const page = joinableRoom();
    page.join();
    page.timeOut();
    assert.match(page.element("joinGameError").textContent, /Fikk ikke svar/);
    assert.equal(page.element("dialogJoinGameOk").disabled, false);
    page.join();
    assert.equal(page.element("dialogJoinGameOk").textContent, "Kobler til …");
    await page.answer();
    page.connected();
    assert.deepEqual([...page.context.seated], ["123"], "Only the second attempt joins");
});

test("quick play without an answer releases the menu and gives up the seat it gets later", async () => {
    const seat = deferred();
    const left = [];
    const page = menu({
        PresidentGame: class {
            constructor() {
                this.players = [];
                this.creation = Promise.resolve();
                this.databaseRef = { on: (type, listener) => listener(), off() {} };
            }
            addPlayer(player) { return seat.promise.then(() => { this.players.push(player); return { player }; }); }
            leavePlayer(player) { left.push(player.name); }
        }
    });
    vm.runInContext("quickPlayPlayerCount = 2;", page.context);
    const started = page.context.startQuickPlay();
    await settle();
    assert.equal(page.element("quickPlayButton").textContent, "Starter hurtigspill …");
    assert.equal(page.element("mainMenu").inert, true);
    page.timeOut();
    await started;
    assert.equal(page.element("mainMenu").inert, false);
    assert.equal(page.element("quickPlayButton").disabled, false);
    assert.equal(page.element("quickPlayButton").textContent, "Start hurtigspill");
    assert.match(page.element("publicLobbyError").textContent, /Fikk ikke svar/);
    seat.resolve();
    await settle();
    assert.deepEqual(left, ["Spiller"]);
    assert.equal(page.context.currentGame, null);
});

function room(players = [], details = {}) {
    return {
        id: "123", status: "O", players, left: [],
        async addPlayer(player) { this.added = player.name; return { player: { name: details.assigned || player.name } }; },
        leavePlayer(player) { this.left.push(player.name); }
    };
}

test("a seat granted after the player left the room or pressed Avbryt is given back", async () => {
    const page = menu({ rememberedName: "Finn" });
    const remembered = page.context.currentGame = room();
    const joining = page.context.joinRememberedPlayerOrPrompt();
    page.context.currentGame = null;
    await joining;
    assert.deepEqual(remembered.left, ["Finn"]);

    const typed = page.context.currentGame = room();
    page.element("dialogPlayerNameTxt").value = "Finn";
    const submitted = page.element("dialogPlayerNameOk").click();
    while (typed.added == null) { await Promise.resolve(); }
    page.element("dialogPlayerNameCancel").click();
    await submitted;
    assert.deepEqual(typed.left, ["Finn"]);
    assert.equal(page.context.currentPlayerName, null);
    assert.deepEqual([...page.context.saved], []);
});

test("refused names and PINs say why", async () => {
    const page = menu();
    page.context.currentGame = room();
    const name = page.element("dialogPlayerNameTxt");
    const error = page.element("playerNameError");
    for (const [value, reason] of [["José", /bokstavene A–Å/], ["O'Brien", /bokstavene A–Å/], ["x".repeat(25), /maks 24 tegn/]]) {
        name.type(value);
        assert.match(error.textContent, reason, `while typing ${value}`);
        error.textContent = "";
        await page.element("dialogPlayerNameOk").click();
        assert.match(error.textContent, reason, `on submit of ${value}`);
    }
    name.type("");
    assert.equal(error.textContent, "", "A new player may leave the name empty");
    page.element("playerDefaultNameHint").hidden = true;
    name.type("");
    assert.match(error.textContent, /Skriv inn et navn/);
    name.type("Bjørn");
    assert.equal(error.textContent, "");
    page.element("playerUsePin").setAttribute("aria-pressed", "true");
    page.element("playerRecoveryPin").value = "12345";
    await page.element("dialogPlayerNameOk").click();
    assert.match(error.textContent, /PIN må ha 6 sifre/);
    assert.equal(page.context.currentGame.added, undefined);
});

test("a room full of humans is watched without a name dialog, while a bot's seat can be taken", async () => {
    const humans = ["a", "b", "c", "d"].map(key => ({ name: key, playerKey: key }));
    for (const rememberedName of ["", "Eva"]) {
        const page = menu({ rememberedName });
        page.context.currentGame = room(humans);
        await page.context.joinRememberedPlayerOrPrompt();
        assert.deepEqual([...page.context.prompts], []);
        assert.equal(page.context.currentGame.added, undefined);
        assert.match(page.context.toasts[0], /maks 4 spillere/);
    }
    const page = menu({ rememberedName: "Eva" });
    page.context.currentGame = room([...humans.slice(1), { name: "Bot", playerKey: "PC" }]);
    await page.context.joinRememberedPlayerOrPrompt();
    assert.equal(page.context.currentPlayerName, "Eva");
});

// The public lobby list, drawn with just enough of a page to read its rows.
function lobbyList() {
    const node = () => ({
        className: "", children: [], dataset: {}, textContent: "", classList: { toggle() {} },
        setAttribute() {}, addEventListener() {}, remove() {},
        append(...children) { this.children.push(...children); },
        appendChild(child) { this.children.push(child); },
        querySelectorAll(selector) {
            return this.children.flatMap(child => [
                ...(selector == "button" || child.className == selector.slice(1) ? [child] : []),
                ...child.querySelectorAll(selector)
            ]);
        },
        querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    });
    const list = node();
    const page = { text: selector => list.querySelector(selector).textContent };
    const context = vm.createContext({
        console, currentGame: null, joinRandomPublicLobby() {}, MAX_PLAYERS: 4, PUBLIC_LOBBY_PATH: "boms_public",
        PUBLIC_LOBBY_MAX_AGE_MS: 7200000, MENU_TIMEOUT_MS: 10000, gameTurnSeconds: () => 2,
        GamePresence: { now: () => Date.now() },
        document: { createElement: node, getElementById: () => list, addEventListener() {} },
        firebase: { database: () => ({ ref: () => ({ on: (type, callback) => {
            page.receive = lobbies => callback({ forEach: each => lobbies.forEach(lobby => each({ val: () => lobby })) });
        } }) }) },
        setTimeout: callback => { page.timeOut = callback; }, setInterval() {}
    });
    vm.runInContext(slice("        var publicLobbies = [];", "        function joinRandomPublicLobby("), context);
    return page;
}

test("the lobby list does not claim there are no lobbies before it has an answer", () => {
    const page = lobbyList();
    assert.match(page.text(".public-lobby-empty"), /^Henter/);
    page.timeOut();
    assert.match(page.text(".public-lobby-empty"), /^Får ikke hentet/);
    page.receive([]);
    assert.match(page.text(".public-lobby-empty"), /^Ingen åpne lobbyer/);
});

test("a waiting lobby with four humans is marked full, but not one where a bot can give up its seat", () => {
    for (const [details, status] of [
        [{}, "Fullt – bare se på"], [{ bots: 1 }, "Venter i lobby"], [{ waiting: false }, "Spill pågår"]
    ]) {
        const page = lobbyList();
        page.receive([{ id: "123", host: "Host", players: 4, waiting: true, ts: Date.now(), ...details }]);
        assert.equal(page.text(".public-lobby-entry__status"), status);
    }
});

test("the name the player chose is saved, not the seat's name or a stand-in", async () => {
    const page = menu({ rememberedName: "Kari" });
    page.context.currentGame = room([], { assigned: "Kari-1" });
    await page.context.joinRememberedPlayerOrPrompt();
    assert.equal(page.context.currentPlayerName, "Kari-1");
    assert.deepEqual([...page.context.saved], ["Kari"]);

    for (const [typed, assigned, saved] of [["Kari", "Kari-1", ["Kari"]], ["", "Spiller", []]]) {
        const dialog = menu();
        dialog.context.currentGame = room([], { assigned });
        dialog.element("dialogPlayerNameTxt").value = typed;
        await dialog.element("dialogPlayerNameOk").click();
        assert.equal(dialog.context.currentPlayerName, assigned);
        assert.deepEqual([...dialog.context.saved], saved);
    }
});

test("quick play does not save the stand-in name", async () => {
    for (const [rememberedName, saved] of [["", []], ["Ada", ["Ada"]]]) {
        const page = menu({
            rememberedName, connectGame() {},
            PresidentGame: class {
                constructor() {
                    this.players = [];
                    this.creation = Promise.resolve();
                    this.databaseRef = { on: (type, listener) => listener(), off() {} };
                }
                async addPlayer(player) { this.players.push(player); return { player }; }
                async startGame() {}
            }
        });
        vm.runInContext("quickPlayPlayerCount = 2;", page.context);
        await page.context.startQuickPlay();
        assert.equal(page.context.currentPlayerName, rememberedName || "Spiller");
        assert.deepEqual([...page.context.saved], saved);
    }
});

test("coming back to a room finds the seat that got a number after the name", async () => {
    for (const [seats, name, expected] of [
        [[["Kari", "other"], ["Kari-1", "me"]], "Kari", "Kari-1"],
        [[["x".repeat(22) + "-1", "me"]], "x".repeat(24), "x".repeat(22) + "-1"],
        [[["Per", "me"]], "Kari", "Kari"]
    ]) {
        const page = menu({ rememberedName: name });
        page.context.currentGame = room(seats.map(([seat, playerKey]) => ({ name: seat, playerKey })));
        page.context.currentGame.status = seats.length > 1 ? "S" : "O";
        await page.context.joinRememberedPlayerOrPrompt();
        assert.equal(page.context.currentGame.added, expected);
    }
});

// The emote settings of one device; `remote` is what is stored on the player IDs.
function emoteDevice(remote) {
    const cookies = {};
    const device = { key: "guest", remote, cookies };
    const context = vm.createContext({
        console, getCookie: name => cookies[name] ?? "", setCookie: (name, value) => { cookies[name] = String(value); },
        getPlayerKey: () => device.key, GamePresence: { now: () => 2000 },
        normalizeEmoteLoadout: value => String(value || "standard").split(","),
        document: { getElementById: () => null },
        firebase: { database: () => ({ ref: name => ({
            once: async () => ({ val: () => remote[name] || null }),
            set: async value => { remote[name] = value; }
        }) }) }
    });
    vm.runInContext(read("emotes.js").slice(read("emotes.js").indexOf("class EmoteSettings {")), context);
    device.settings = vm.runInContext("EmoteSettings", context);
    return device;
}

test("logging in to a profile brings its emotes, and a new ID takes over the device's", async () => {
    const device = emoteDevice({ "playerEmotes/profile": { set: "salt,gg", updatedAt: 1000 } });
    device.settings.save(["wow", "hi"]);
    device.key = "profile";
    device.settings.sync();
    await settle();
    assert.equal(device.remote["playerEmotes/profile"].set, "salt,gg", "The profile's set is not overwritten");
    assert.equal(device.cookies.EmoteLoadout, "salt,gg");
    device.settings.save(["ty", "hi"]);
    assert.equal(device.remote["playerEmotes/profile"].set, "ty,hi", "Later changes are still saved");

    device.key = "new";
    device.settings.sync();
    await settle();
    assert.equal(device.remote["playerEmotes/new"].set, "ty,hi");
});
