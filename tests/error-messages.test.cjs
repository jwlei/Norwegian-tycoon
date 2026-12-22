const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const source = read("js/connection.js");
const slice = (from, to, text = source) => {
    const start = text.indexOf(from);
    const end = text.indexOf(to, start);
    assert.ok(start >= 0 && end > start, `The source no longer contains: ${from}`);
    return text.slice(start, end);
};

function element() {
    const classes = new Set();
    return {
        textContent: "", dataset: {}, attributes: {}, style: { setProperty() {} },
        classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) },
        setAttribute(name, value) { this.attributes[name] = value; },
        removeAttribute(name) { delete this.attributes[name]; },
        replaceChildren() { this.textContent = ""; }, getBoundingClientRect: () => ({})
    };
}

// The real message functions and four of their callers. The toast's own animation and timing are left out.
function page({ status, messages = false }) {
    const nodes = {}, listeners = {}, timers = [], logged = [];
    const get = id => nodes[id] ||= element();
    get("GameToast").attributes = { role: "status", "aria-live": "polite" };
    const game = {
        id: "123", status, players: [{ name: "Kari", displayColor: "#123" }], allHumansReady: () => false,
        databaseRef: { once: () => new Promise(() => { }) }
    };
    const context = vm.createContext({
        console, currentGame: game, GAME_SPEED_MS: { normal: 5000 }, currentGameSpeed: () => "normal",
        gameToastExpiresAt: 0, gameToastTimer: null, activeToastPauseId: null,
        gameLogNeedsTrickHeader: false, getCookie: name => name == "HideGameToasts" ? String(!messages) : "",
        document: {
            getElementById: get, createElement: element, body: { appendChild: node => { nodes[node.id] = node; } },
            addEventListener: (type, listener) => { listeners[type] = listener; }
        },
        setTimeout: (callback, delay) => { timers.push({ callback, delay }); return timers.length; }, clearTimeout() { },
        ensureGameLog() { }, positionArchivedToasts() { }, animateToastEntry() { }, refreshConnectionView() { },
        hideGameToast: () => get("GameToast").classList.remove("is-visible"), isLobbyHost: () => true,
        recordGameLogEntry: message => logged.push(message), localizedMessage: message => message,
        appendColoredGameMessage: (target, message) => { target.textContent = message; },
        GameLayout: { clearCardFlights() { } }
    });
    vm.runInContext([
        slice('        document.addEventListener("lobby-player-error"', "        function readLastUsedPlayerName("),
        slice("        function showSpectatorJoinToast(", "        async function clearWaitingSpectator("),
        slice("        function startRoundInCurrentGame(", "            if (currentGame.status == \"F\") {") + "}",
        slice("        function gameToastsHidden(", "        function updateToastVisibility("),
        slice("        function notifyStartedTrades(", "        function recordGameLogEntry("),
        slice('        document.addEventListener("local-game-action"', '        document.addEventListener("visibilitychange"')
    ].join("\n"), context);
    return {
        context, game, nodes, timers, logged,
        fire: (type, detail) => listeners[type]({ detail: { game, ...detail } }),
        notice: () => nodes.noticeToast?.classList.contains("is-visible") ? nodes.noticeToast.textContent : null,
        toast: () => get("GameToast").classList.contains("is-visible") ? get("GameToast").textContent : null,
        heard: () => nodes.boardAnnouncer?.textContent
    };
}

test("errors show in the lobby, the round and the results with Messages off, and are logged", () => {
    for (const status of ["O", "S", "F"]) {
        const view = page({ status });
        view.fire("local-game-action", { phase: "failed" });
        assert.equal(view.notice(), "Kunne ikke lagre handlingen. Henter spillet på nytt.", `status ${status}`);
        assert.deepEqual(view.logged, [view.notice()]);
        assert.equal(view.nodes.noticeToast.attributes.role, "alert");
        view.timers.at(-1).callback();
        assert.equal(view.notice(), null, "The message goes away by itself");
    }
});

test("refused lobby actions tell the host why", () => {
    const view = page({ status: "O" });
    view.context.startRoundInCurrentGame();
    assert.equal(view.notice(), "Alle menneskespillere må være klare.");
    view.fire("lobby-player-error", { message: "Kunne ikke fjerne spilleren. Prøv igjen." });
    assert.equal(view.notice(), "Kunne ikke fjerne spilleren. Prøv igjen.");
});

test("a newcomer is told they are waiting for a seat with Messages off", () => {
    const view = page({ status: "S" });
    view.context.showSpectatorJoinToast();
    assert.match(view.notice() || "", /Du venter på plass til neste runde/);
});

test("no error or refusal is left on the path that the Messages setting hides", () => {
    const calls = source.match(/showGameToast\([^\n]*/g);
    assert.deepEqual(calls.filter(call => /Kunne ikke|Alle menneskespillere|Bare verten|result\.text|error\.message/.test(call)), []);
});

test("connection errors show, while a bot taking over a seat stays an ordinary board message", () => {
    const shown = [];
    const game = {};
    const context = vm.createContext({
        game, currentGame: game, connectingGame: game,
        showNotice: message => shown.push(["notice", message]), showGameToast: message => shown.push(["board", message]),
        window: { addEventListener() { } }, document: { addEventListener() { } }, console
    });
    vm.runInContext(`var connectionOptions = { ${slice("                notify: ", "                remember: player")} };
        ${read("js/presence.js")}
        var presence = Object.create(GamePresence.prototype);
        Object.assign(presence, { game, seen: new Set(), notify: connectionOptions.notify });
        this.presence = presence;`, context);
    Object.assign(context.presence, { record: {}, online: false, tick() { } });
    context.presence.receive({ connectionNotices: [{ id: "1", message: "Ola ble frakoblet. En bot overtar." }] });
    context.presence.notify("Kunne ikke registrere tilkoblingen. Prøver igjen.");
    assert.deepEqual(shown, [
        ["board", "Ola ble frakoblet. En bot overtar."],
        ["notice", "Kunne ikke registrere tilkoblingen. Prøver igjen."]
    ]);
});

test("a screen reader hears every board message once, whatever the Messages setting", () => {
    for (const messages of [false, true]) {
        const view = page({ status: "S", messages });
        view.context.showGameToast("Kari: to femmere.", view.game, undefined, null, false, true, ["Ola står over."]);
        assert.equal(view.toast() != null, messages, "The setting still decides what is seen");
        assert.equal(view.heard(), "Kari: to femmere.\nOla står over.");
        assert.equal(view.nodes.boardAnnouncer.attributes.role, "status");
        assert.equal(view.nodes.GameToast.attributes.role, undefined, "The toast itself must not be read out as well");
        assert.equal(view.nodes.GameToast.attributes["aria-live"], "off");
    }
});

test("an open game log reads out its own new entries, so they are not announced twice", () => {
    const view = page({ status: "S" });
    view.nodes.dialogGameLog = element();
    view.nodes.dialogGameLog.classList.add("dialog-container--visible");
    view.context.showGameToast("Kari: pass.", view.game);
    assert.equal(view.heard(), "");
    view.context.showGameToast("Du begynner", view.game, undefined, null, false, false);
    assert.equal(view.heard(), "Du begynner", "A reminder is not in the log");
});

test("the dialog errors are announced and belong to their inputs", () => {
    const html = read("index.html");
    for (const [error, input] of [["joinGameError", "dialogJoinGameId"], ["playerNameError", "dialogPlayerNameTxt"]]) {
        const tag = id => html.match(new RegExp(`<[^>]*id="${id}"[^>]*`))[0];
        assert.match(tag(error), /role="alert"/);
        assert.match(tag(input), new RegExp(`aria-describedby="${error}"`));
    }
});

test("Play follows the connection during the player's own turn", () => {
    const playButton = { hidden: false };
    const nodes = { playButton };
    const game = { status: "S", players: [], localWritePending: false, canPlayPile: () => true, getPlayer: () => player,
        isTurnPaused: () => false, expireOptionalTrades() { } };
    const player = { name: "Kari", playerKey: "key", placement: 0, cards: [{ suit: 1, rank: 5 }] };
    const context = vm.createContext({
        game, player, playButton, currentGame: game, currentPlayerName: "Kari", connection: null, isPlayingTurn: true,
        selectedCardKeys: new Set(["1:5"]), CardPile: class { constructor(name, ...cards) { this.length = cards.length; } },
        GameLayout: { playInputMode: () => "both", updatePlayers() { } }, GamePresence: { isBot: () => false },
        document: { getElementById: id => nodes[id] ||= {} },
        syncExchangeSummary() { }, updateFastForwardButton() { }, updateTurnTimer() { }, updateTurnSpeedButtons() { },
        scheduleBotLoop() { }, tryAutoPass() { }
    });
    vm.runInContext(slice("        playButton.hidden = game.status != \"S\"", "        playButton.onclick = () =>", read("js/layout-hand.js")), context);
    vm.runInContext(slice("        function refreshConnectionView(", "        var turnPauseRefreshTimer"), context);
    assert.equal(playButton.disabled, false);
    game.connectionOnline = false;
    context.refreshConnectionView();
    assert.equal(playButton.disabled, true);
    game.connectionOnline = true;
    context.refreshConnectionView();
    assert.equal(playButton.disabled, false, "The same turn can be played once the connection is back");
});
