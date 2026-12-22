const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.join(__dirname, "..", "js", file), "utf8").replace(/\r\n/g, "\n");
const connection = read("connection.js");
const slice = (from, to, after = "") => {
    const start = connection.indexOf(from, connection.indexOf(after));
    const end = connection.indexOf(to, start);
    assert.ok(start >= 0 && end > start, `connection.js no longer contains: ${from}`);
    return connection.slice(start, end);
};
const settle = () => new Promise(resolve => setImmediate(resolve));

// A public lobby with the host Anna and the guest Berit, seen from Anna's client. `room.stored` is the
// game in the database. While `room.failures` is above zero, a write fails like one that was under way
// when the connection dropped. `calls` notes everything done to the listing and to Anna's session.
function lobby({ guest = true, clockError = 0 } = {}) {
    const calls = [];
    const room = { stored: null, failures: 0, listing: null };
    const session = {
        onDisconnect: () => ({ set: async () => { }, cancel: async () => { calls.push("session kept from going offline"); } }),
        set: async value => { calls.push(value.online ? "session online" : "session offline"); },
        remove: async () => { calls.push("session removed"); }
    };
    const databaseRef = {
        async transaction(transform, complete) {
            await null;
            if (room.failures > 0) {
                room.failures--;
                const error = new Error("disconnect");
                complete?.(error, false, null);
                throw error;
            }
            const next = transform(structuredClone(room.stored));
            if (next !== undefined) { room.stored = JSON.parse(JSON.stringify(next)); }
            const snapshot = { val: () => structuredClone(room.stored) };
            complete?.(null, next !== undefined, snapshot);
            return { committed: next !== undefined, snapshot };
        },
        child: () => ({ push: () => session })
    };
    const listingRef = {
        set: async value => { room.listing = value; calls.push("listed"); },
        remove: async () => { room.listing = null; calls.push("unlisted"); },
        onDisconnect: () => ({ remove() { calls.push("unlist when closed"); }, cancel: async () => { calls.push("stay listed when closed"); } })
    };
    const info = { on() { }, off() { } };
    const firebase = { database: () => ({ ref: name => name.startsWith("boms_1/") ? databaseRef
        : name.startsWith(".info") ? info : listingRef }) };
    firebase.database.ServerValue = { TIMESTAMP: 0 };
    const context = vm.createContext({
        console: { ...console, error() { } }, firebase, getCookie: () => null, getPlayerKey: () => "anna-key",
        setTimeout: () => 0, clearTimeout() { }, setInterval: () => 0, clearInterval() { },
        Date: class extends Date { static now() { return Date.now() + clockError; } }
    });
    for (const file of ["cards.js", "player.js", "bot.js", "presence.js", "game.js", "engine.js", "bot-turn.js"]) {
        vm.runInContext(read(file), context);
    }
    const { PresidentGame, PresidentPlayer, GamePresence } =
        vm.runInContext("({ PresidentGame, PresidentPlayer, GamePresence })", context);
    GamePresence.serverOffset = -clockError;
    const game = new PresidentGame("123");
    const players = [new PresidentPlayer("Anna", "anna-key"), new PresidentPlayer("Berit", "berit-key")];
    Object.assign(game, { status: "O", round: 0, turn: -1, piles: [], isPublic: true, rules: {}, hostKey: "anna-key",
        hostName: "Anna", localPlayerName: "Anna", lastHumanActionAt: GamePresence.now(),
        players: guest ? players : players.slice(0, 1) });
    room.stored = JSON.parse(JSON.stringify({ status: "O", hostKey: "anna-key", hostName: "Anna", isPublic: true,
        lastHumanActionAt: game.lastHumanActionAt, spillere: PresidentPlayer.serializePlayers(game.players) }));
    const presence = new GamePresence({ game, playerName: () => "Anna", refresh() { }, notify() { }, remember() { } });
    presence.session = session;
    return { calls, room, game, presence, context, anna: players[0], names: () => room.stored.spillere.map(seat => seat.nick) };
}

test("the player's session outlives the leave, so removing it cannot make the database drop the leave", async () => {
    const { calls, room, game, presence, context, names } = lobby();
    const element = { classList: { remove() { } } };
    let menuShown = false;
    Object.assign(context, {
        document: { getElementById: () => element },
        GameLayout: { updateSharedView: shown => { menuShown = shown == null; }, updatePlayerView() { } },
        game, connection: presence, currentGame: game, currentPlayerName: "Anna",
        currentGameSubscription: null, currentGameListener: null,
        ...Object.fromEntries(["spectatorJoinToastTimer", "turnPauseRefreshTimer", "roundVoteRefreshTimer",
            "gameEndVoteRefreshTimer", "gameToastTimer"].map(name => [name, null])),
        ...Object.fromEntries(["clearWaitingSpectator", "clearExchangeSummary", "hideGameToast", "clearShuffleAnimation",
            "forgetActiveGame", "resetGameLog"].map(name => [name, () => { }]))
    });
    const transaction = game.databaseRef.transaction;
    let sessionGoneFirst = false;
    game.databaseRef.transaction = (...args) => {
        const write = transaction(...args);
        write.then(() => { sessionGoneFirst = calls.includes("session removed"); });
        return write;
    };
    vm.runInContext(slice("        function disconnectGameListener(", "        function showConnectGameDialog()"), context);
    context.leaveCurrentGame();
    assert.equal(menuShown, true, "The leaver's own screen does not wait for the database");
    assert.deepEqual(names(), ["Anna", "Berit"]);
    assert.ok(!calls.includes("session removed"));
    await settle();
    assert.deepEqual(names(), ["Berit"]);
    assert.equal(sessionGoneFirst, false);
    assert.ok(calls.includes("session removed"), "Nothing is left behind once the leave is stored");
    assert.equal(room.stored.hostName, "Berit");
});

test("a leave cut off by a lost connection is sent again, unless the player is back in the room", async () => {
    const { room, game, anna, names } = lobby();
    room.failures = 2;
    game.leavePlayer(anna);
    assert.equal(await game.confirmLeave(anna, () => false), true);
    assert.deepEqual(names(), ["Berit"]);
    assert.equal(room.stored.hostName, "Berit");

    const back = lobby();
    back.room.failures = 1;
    back.game.leavePlayer(back.anna);
    await back.game.confirmLeave(back.anna, () => true);
    assert.deepEqual(back.names(), ["Anna", "Berit"]);
});

test("a leave that never gets through leaves the seat offline, so it is taken over", async () => {
    const { calls, room, game, presence, anna } = lobby();
    room.failures = 99;
    game.leavePlayer(anna);
    presence.stop(game.confirmLeave(anna, () => false));
    await settle();
    assert.deepEqual(calls, ["session offline"]);
});

test("a host who leaves hands over the public listing instead of overwriting it or taking it along", async () => {
    const { calls, game, anna } = lobby();
    game.updatePublicListing();
    assert.deepEqual(calls.splice(0), ["listed", "unlist when closed"]);
    game.leavePlayer(anna);
    await settle();
    assert.deepEqual(calls, ["stay listed when closed"]);

    const alone = lobby({ guest: false });
    alone.game.updatePublicListing();
    alone.game.leavePlayer(alone.anna);
    await settle();
    assert.equal(alone.room.stored.status, "V");
    assert.equal(alone.room.listing, null, "The last one out closes the lobby");
});

test("the host's client lists the lobby again when someone leaves, and lets go when it is no longer host", () => {
    const calls = [];
    const context = vm.createContext({
        connection: { online: true }, isLobbyHost: game => game.host,
        currentGame: { isPublic: true, host: true, status: "O", players: [{ name: "Anna" }, { name: "Berit" }],
            updatePublicListing() { calls.push(this.players.length); }, handOverListing() { calls.push("handed over"); } }
    });
    const refresh = () => vm.runInContext(slice("            if (connection && connection.online && currentGame.isPublic",
        "            GameLayout.updatePlayers(", "        function refreshConnectionView()"), context);
    refresh();
    refresh();
    context.currentGame.players.pop();
    refresh();
    refresh();
    context.currentGame.host = false;
    refresh();
    refresh();
    assert.deepEqual(calls, [2, 1, "handed over"]);
});

test("a wrong clock on either device does not hide a public lobby", () => {
    const threeHours = 3 * 60 * 60 * 1000;
    for (const clockError of [-threeHours, threeHours]) {
        const { room, game, context } = lobby({ clockError });
        game.updatePublicListing();
        assert.ok(Math.abs(room.listing.ts - Date.now()) < 60000, "Listed with the server's time");
        context.publicLobbies = [{ ts: Date.now() - 60000 }, { ts: Date.now() - threeHours }];
        vm.runInContext(slice("        function joinableLobbies()", "        function shuffledSample("), context);
        assert.equal(context.joinableLobbies().length, 1, "Read with the server's time");
    }
});

// Runs the part of the listener that takes over the stored seats.
function receiveSeats(before, after) {
    const seat = ([name, key]) => ({ name, nick: name, playerKey: key, spillerKey: key });
    const messages = [];
    const forgotten = [];
    const context = vm.createContext({
        currentPlayerName: "Berit", connection: { registeredId: "berit" }, getPlayerKey: () => "berit-key",
        PresidentPlayer: { deserializePlayers: records => records }, storedPlayers: after.map(seat),
        connectingGame: { id: "123", players: before && before.map(seat),
            getPlayer(name) { return this.players.find(player => player.name == name); } },
        forgetActiveGame: id => forgotten.push(id), showChoiceDialog: text => messages.push(text)
    });
    vm.runInContext(slice("                    var ownSeat =", "                    connectingGame.cardStyles ="), context);
    return { context, messages, forgotten };
}

test("a player the host removes is told so and can join again", () => {
    const anna = ["Anna", "anna-key"];
    const berit = ["Berit", "berit-key"];
    const removed = receiveSeats([anna, berit], [anna]);
    assert.equal(removed.context.currentPlayerName, null, "\"Bli med som spiller\" needs a player without a name");
    assert.equal(removed.context.connection.registeredId, null, "A new seat registers its own session");
    assert.deepEqual(removed.messages, ["Du er fjernet fra spillet."]);
    assert.deepEqual(removed.forgotten, ["123"]);

    for (const [before, after, why] of [
        [[anna, berit], [berit], "someone else left"],
        [[anna, berit], [anna, ["Bea", "berit-key"]], "the player's own rename, seen before it is confirmed"],
        [null, [anna], "the first look at a room: \"Fortsett spillet\" has its own message"]
    ]) {
        const kept = receiveSeats(before, after);
        assert.equal(kept.context.currentPlayerName, "Berit", why);
        assert.deepEqual(kept.messages, [], why);
    }
});

test("a room that is gone says so in the menu, and entering a room clears the message", () => {
    for (const [players, expected] of [[undefined, "Spillet finnes ikke lenger."], [[], "Spillet er avsluttet."]]) {
        const shown = [];
        const context = vm.createContext({
            connectingGame: { id: "123", players }, GameLayout: { updateSharedView() { }, updatePlayerView() { } },
            resetGameLog() { }, showPublicLobbyError: text => shown.push(text)
        });
        vm.runInContext(slice("                    resetGameLog(null);", "                }\n                afterConnect();"), context);
        assert.deepEqual(shown, [expected]);
    }
    assert.match(slice("        function connectGame(", "            lastShownTurnPauseId = null;"), /showPublicLobbyError\(""\);/);
});
