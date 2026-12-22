const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.join(__dirname, "..", "js", file), "utf8");
const connection = read("connection.js");
const slice = (from, to) => {
    const start = connection.indexOf(from);
    const end = connection.indexOf(to, start);
    assert.ok(start >= 0 && end > start, `connection.js no longer contains: ${from}`);
    return connection.slice(start, end);
};
const copy = value => value == null ? null : JSON.parse(JSON.stringify(value));

// A finished round in a stored room. Every table.client(name) is a device with its own copy of the game and
// its own clock; transactions and saves reach the shared record at once.
function table(names, status = "F") {
    const room = { clock: 1_800_000_000_000, record: {}, stats: {} };
    const at = keys => keys.reduce((value, key) => value?.[key], room.record);
    const ref = (...keys) => ({
        child: key => ref(...keys, key),
        transaction(update, complete) {
            const next = update(copy(at(keys)));
            if (next !== undefined && keys.length == 0) { room.record = copy(next); }
            else if (next !== undefined) { room.record[keys[0]] = copy(next); }
            const snapshot = { val: () => copy(at(keys)) };
            if (complete) { complete(null, next !== undefined, snapshot); }
            return Promise.resolve({ committed: next !== undefined, snapshot });
        },
        remove() { delete room.record[keys[0]]; return Promise.resolve(); }
    });
    room.client = (name, { skew = 0, online = names } = {}) => {
        const context = vm.createContext({
            console, getCookie: () => null, getPlayerKey: () => `${name}-key`, setTimeout: () => 0,
            localStorage: { getItem: () => null },
            Date: class extends Date { static now() { return room.clock + skew; } },
            firebase: { database: () => ({ ref: key => ({
                transaction(update) { room.stats[key] = update(room.stats[key]) ?? room.stats[key]; return Promise.resolve(); }
            }) }) }
        });
        for (const file of ["cards.js", "player.js", "bot.js", "presence.js", "game.js", "engine.js"]) {
            vm.runInContext(read(file), context);
        }
        const types = vm.runInContext("({ PresidentGame, PresidentPlayer, PresidentCard, GamePresence, resultIconForPlacement })", context);
        types.GamePresence.serverOffset = -skew;
        const players = names.map((name, index) => {
            const player = new types.PresidentPlayer(name, `${name}-key`);
            if (status == "F") { player.placement = index + 1; }
            return player;
        });
        const game = Object.assign(Object.create(types.PresidentGame.prototype), {
            id: "1", status, players, piles: [], rules: {}, round: 1, turn: -1, turnPause: null, shuffleStartedAt: 1,
            hostKey: `${names[0]}-key`, hostName: names[0], localPlayerName: name, databaseRef: ref(),
            lastHumanActionAt: room.clock, gameEndVote: copy(room.record.gameEndVote), roundStartVote: copy(room.record.roundStartVote),
            presence: Object.fromEntries(players.map(player => [types.GamePresence.playerId(player),
                { device: { online: online.includes(player.name), changedAt: room.clock } }])),
            updatePublicListing() {}
        });
        if (room.record.status == null) {
            Object.assign(room.record, { status, hostKey: game.hostKey, hostName: game.hostName, shuffleStartedAt: 1, runde: 1,
                lastHumanActionAt: room.clock, spillere: copy(types.PresidentPlayer.serializePlayers(players)) });
        }
        return { game, types, context };
    };
    return room;
}

const vote = (key, votes, room, extra = {}) => {
    room.record[key] = { id: "vote", until: room.clock + 150000, votes: Object.entries(votes).map(([name, answer]) =>
        ({ playerId: JSON.stringify([`${name}-key`, name]), ...answer })), ...extra };
};

test("nobody takes a seat on the results screen, and the lobby seats them even if a vote was left behind", async () => {
    const room = table(["Anna", "Per"]);
    const { game, types } = room.client("Anna");
    const refused = await game.addPlayer(new types.PresidentPlayer("Siri", "Siri-key"));
    assert.equal(room.record.status, "F", "A seat before the vote is stored must not end the results screen");
    assert.equal(refused.retry, true);

    Object.assign(room.record, { status: "O", gameEndVote: { id: "late" } });
    const seated = await game.addPlayer(new types.PresidentPlayer("Siri", "Siri-key"));
    assert.equal(seated.player.name, "Siri");
    assert.deepEqual(room.record.spillere.map(player => player.nick), ["Anna", "Per", "Siri"]);
});

// The page of someone without a seat. `answers` are what addPlayer returns, in order.
function spectatorPage(status, answers = []) {
    const page = { calls: [], timers: [] };
    const game = {
        status, players: [{ name: "Anna", playerKey: "anna" }],
        addPlayer: async player => { page.calls.push(`join ${player.name}`); return answers.shift(); }
    };
    const context = vm.createContext({
        console, currentGame: game, currentPlayerName: null, pendingNewGameName: false,
        getPlayerKey: () => "siri", readLastUsedPlayerName: () => "Siri", saveLastUsedPlayerName() {}, scheduleBotLoop() {},
        PresidentPlayer: class { constructor(name) { this.name = name; } },
        GameLayout: { updateSharedView() {}, updatePlayerView() {} },
        promptForPlayerName: () => page.calls.push("prompt"), showGameToast: text => page.calls.push(text),
        showNotice: text => page.calls.push(text),
        setTimeout: callback => page.timers.push(callback)
    });
    vm.runInContext(slice("        var pendingSpectatorJoinName = null;", "        function connectAndPromptForPlayerName()"), context);
    context.showSpectatorJoinToast = context.registerWaitingSpectator = context.clearWaitingSpectator = () => {};
    return Object.assign(page, { game, context });
}

test("a waiting spectator keeps waiting through results and new rounds until the lobby has a seat", async () => {
    for (const arrival of ["S", "F"]) {
        const page = spectatorPage(arrival, [{ text: "busy", retry: true }, { player: { name: "Siri" } }]);
        await page.context.joinRememberedPlayerOrPrompt();
        for (const status of ["F", "G", "S", "F"]) {
            page.game.status = status;
            await page.context.tryJoinWaitingSpectator(page.game);
        }
        assert.deepEqual(page.calls, [], "Nothing to join yet, and no question to answer");
        page.game.status = "O";
        await page.context.tryJoinWaitingSpectator(page.game);
        assert.equal(page.context.currentPlayerName, null);
        await page.timers.shift()();
        assert.equal(page.context.currentPlayerName, "Siri");
        assert.deepEqual(page.calls, ["join Siri", "join Siri"]);
    }
});

test("a spectator is told when the lobby is full, and stops waiting", async () => {
    const page = spectatorPage("S", [{ text: "full", retry: false }]);
    await page.context.joinRememberedPlayerOrPrompt();
    page.game.status = "O";
    await page.context.tryJoinWaitingSpectator(page.game);
    await page.context.tryJoinWaitingSpectator(page.game);
    assert.deepEqual(page.calls, ["join Siri", "full"]);
    assert.equal(page.timers.length, 0);
});

test("a tie the host never breaks is settled when the time is up: the lobby, or a normal round", () => {
    for (const [key, resolve, claim, answers, expected] of [
        ["gameEndVote", "resolveGameEndVote", "claimGameEndVote", [{ choice: "lobby" }, { choice: "next_round" }], "lobby"],
        ["roundStartVote", "resolveNeutralRoundVote", "claimNeutralRoundStart", [{ neutral: true }, { neutral: false }], "normal"]
    ]) {
        for (const votes of [{ Per: answers[0], Kari: answers[1] }, {}]) {
            const room = table(["Anna", "Per", "Kari"]);
            vote(key, votes, room);
            const { game } = room.client("Anna");
            game[claim] = () => {};
            game[resolve]();
            assert.equal(room.record[key].result, undefined, "The host still has time to decide");
            room.clock += 150001;
            game[resolve](true);
            assert.equal(room.record[key].result, votes.Per ? expected : undefined, "With no votes at all, the first one decides");
        }
    }
});

test("another client carries out the vote when the one that claimed it disappears", () => {
    for (const [key, claim, result, done] of [
        ["gameEndVote", "claimGameEndVote", "lobby", "O"], ["gameEndVote", "claimGameEndVote", "next_round", "G"],
        ["roundStartVote", "claimNeutralRoundStart", "neutral", "S"]
    ]) {
        const room = table(["Anna", "Per", "Kari"]);
        vote(key, {}, room, { result });
        const host = room.client("Anna").game;
        host.returnToLobby = host.startGame = () => {}; // The connection is gone before the result is saved.
        host[claim]();
        assert.equal(room.record[key].started, true);
        const standIn = room.client("Per", { online: ["Per", "Kari"] }).game;
        standIn[claim]();
        assert.equal(room.record.status, "F", "The claim is respected while it is fresh");
        room.clock += 5001;
        standIn[claim]();
        assert.equal(room.record.status, done, `${key}: ${result}`);
    }
});

// Runs the page's vote timer once and returns what it scheduled.
function voteTimer(client, key, handler) {
    const page = { countdown: {}, timers: [] };
    Object.assign(client.context, {
        currentGame: client.game, gameEndVoteRefreshTimer: null, roundVoteRefreshTimer: null, clearTimeout() {},
        document: { getElementById: () => page.countdown },
        setTimeout: callback => page.timers.push(callback)
    });
    vm.runInContext(slice("        function secondsLeftText(", "        function dismissGameToast("), client.context);
    client.context[handler](client.game);
    return page;
}

test("the page keeps looking at a claimed vote, so the takeover happens by itself", () => {
    for (const [key, handler, claim] of [["gameEndVote", "handleGameEndVote", "claimGameEndVote"],
        ["roundStartVote", "handleRoundStartVote", "claimNeutralRoundStart"]]) {
        const room = table(["Anna", "Per"]);
        vote(key, {}, room, { result: key == "gameEndVote" ? "lobby" : "normal", started: true, startedAt: room.clock });
        const client = room.client("Anna");
        let claims = 0;
        client.game[claim] = () => { claims++; };
        const page = voteTimer(client, key, handler);
        page.timers.shift()();
        assert.equal(claims, 2);
        client.game.status = "O";
        page.timers.shift()();
        assert.equal(claims, 2, "Nothing more to do once the results screen is gone");
        assert.equal(page.timers.length, 0);
    }
});

test("vote time follows the server clock, not the device clock", () => {
    for (const [key, begin, handler] of [["gameEndVote", "beginGameEndVote", "handleGameEndVote"],
        ["roundStartVote", "beginNeutralRoundVote", "handleRoundStartVote"]]) {
        const room = table(["Anna", "Per"]);
        const host = room.client("Anna", { skew: 160000 }).game;
        host.players[0].presidentStreak = 3;
        host[begin]();
        assert.equal(room.record[key].until, room.clock + 150000);
        const page = voteTimer(room.client("Per", { skew: -90000 }), key, handler);
        assert.match(page.countdown.textContent, /150 sekunder igjen/);
        room.record[key].votes = [{ playerId: JSON.stringify(["Per-key", "Per"]), choice: "lobby", neutral: true }];
        host[key == "gameEndVote" ? "resolveGameEndVote" : "resolveNeutralRoundVote"]();
        assert.equal(room.record[key].result, undefined, "A fast clock must not end the vote early");
    }
});

test("the results screen keeps the roles of the round after someone has left", () => {
    const roles = ({ game, types }) => Array.from(game.players, player =>
        [player.name, game.placementTitle(player.placement).title, types.resultIconForPlacement(game, player.placement) != null]);

    // Three played and the last one quit during the round.
    const trio = table(["Anna", "Per", "Kari"]);
    const quit = trio.client("Anna");
    Object.assign(quit.game, { status: "S" }).players[2].gaveUp = true;
    trio.record.status = "S";
    quit.game.finishGame();
    assert.deepEqual(roles(quit), [["Anna", "President", true], ["Per", "Nøytral", false]]);
    assert.equal(trio.record.finishedSeats, 3, "The other pages need it too");
    assert.match(connection, /connectingGame\.finishedSeats = snapshotRecord\["finishedSeats"\]/);

    // Four played and number two left from the results screen.
    const left = table(["Anna", "Per", "Kari", "Ola"]).client("Anna");
    left.game.finishedSeats = 4;
    left.game.players.splice(1, 1);
    assert.deepEqual(roles(left), [["Anna", "President", true], ["Kari", "Viseboms", false], ["Ola", "Boms", true]]);
    left.game.status = "G";
    assert.equal(left.game.placementTitle(3).title, "Boms", "The next round goes by the players in it");
});

test("a round that ends because the other player left during the exchange counts in the stats", () => {
    const room = table(["Anna", "Per"], "G");
    const { game } = room.client("Anna");
    Object.assign(game.players[0], { lastPlacement: 1, presidentStreak: 1 });
    Object.assign(game.players[1], { gaveUp: true, leaveAfterExchange: true });
    game.replayingExchange = true;
    const replay = Object.assign(Object.create(Object.getPrototypeOf(game)), game, { players: game.players.map(player =>
        Object.assign(Object.create(Object.getPrototypeOf(player)), player)) });
    replay.advanceExchangeStage();
    assert.deepEqual(room.stats, {}, "A transaction replay reports nothing");
    game.replayingExchange = false;
    game.advanceExchangeStage();
    assert.equal(game.status, "F");
    assert.equal(game.players[0].presidentStreak, 2);
    assert.equal(room.stats["playerStats/Anna-key"].presidentWins, 1);
    assert.equal(room.stats["playerStats/Per-key"].bomsCount, 1);
});
