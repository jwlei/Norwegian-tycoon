const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "js", "connection.js"), "utf8");
const slice = (from, to, after = "") => {
    const start = source.indexOf(from, source.indexOf(after));
    const end = source.indexOf(to, start);
    assert.ok(start >= 0 && end > start, `connection.js no longer contains: ${from}`);
    return source.slice(start, end);
};

const snapshot = (rev, pauseId) => ({
    val: () => ({ status: "S", shuffleStartedAt: 123, rev, turnPause: { id: pauseId, presentationVersion: 1 } })
});

// The client that plays for the bots. The snapshot gate, the presentation queue and the stale handler are the
// real ones; applying a snapshot is reduced to the revision and the turn pause, noted in `applied`.
function drivingClient() {
    const table = { dataset: {} };
    const game = {
        id: "123", status: "S", shuffleStartedAt: 123, revisions: ["before"],
        turnPause: { id: "before", presentationVersion: 1 }, presentationCompletedPauseId: "before",
        databaseRef: { once: () => Promise.resolve(context.stored) }
    };
    const context = vm.createContext({
        console, currentGame: game, connectingGame: game, pendingResultsSnapshot: null, stored: null, applied: [],
        document: { getElementById: () => table, addEventListener: (type, listener) => { context.dispatch = listener; } },
        GameLayout: {}, gameToastsHidden: () => true, refreshAfterTurnPause() {}, publishPresentationReady() {},
        scheduleBotLoop() {}
    });
    vm.runInContext(`
        ${slice("        var presentationSnapshots = [];", "        function publishPresentationReady(")}
        ${slice('        document.addEventListener("local-game-action"', '        document.addEventListener("visibilitychange"')}
        var currentGameListener = function (snapshot) {
            ${slice("                if (currentGame != connectingGame) { return; }",
                "                if (snapshotRecord != null && GamePresence.isExpired", "            currentGameListener = function")}
            applied.push(snapshotRecord.rev);
            connectingGame.revisions = [snapshotRecord.rev];
            connectingGame.turnPause = snapshotRecord.turnPause;
            completeLocalPresentation(connectingGame, connectingGame.turnPause);
        };`, context);
    return {
        context, game,
        receive: next => context.currentGameListener(next),
        // What a bot move leaves behind locally while its save is on the way.
        playBot(id) {
            game.revisions = game.revisions.concat(id);
            game.turnPause = { id, presentationVersion: 1 };
        },
        async dropSave(stored) {
            context.stored = stored;
            context.dispatch({ detail: { game, phase: "stale" } });
            await new Promise(resolve => setImmediate(resolve));
        }
    };
}

test("a snapshot from before the client's own bot move is not replayed once the move is stored", () => {
    const { context, game, receive, playBot } = drivingClient();
    playBot("bot-move");
    // Someone else's small write (presence, a spectator) reaches this client before the bot move is stored.
    receive(snapshot("before", "before"));
    receive(snapshot("bot-move", "bot-move"));
    assert.deepEqual(Array.from(context.applied), ["bot-move"], "The page must not roll back and play the turn twice");
    assert.equal(game.turnPause.id, "bot-move");
});

test("another client's newer move still waits for the animation in progress", () => {
    const { context, game, receive, playBot } = drivingClient();
    playBot("bot-move");
    receive(snapshot("their-move", "their-move"));
    assert.deepEqual(Array.from(context.applied), []);
    context.completeLocalPresentation(game, game.turnPause);
    assert.deepEqual(Array.from(context.applied), ["their-move"]);
});

test("after a dropped bot move the reload is shown at once, not queued behind the move nobody stored", async () => {
    const { context, game, receive, playBot, dropSave } = drivingClient();
    playBot("dropped-move");
    receive(snapshot("their-move", "their-move"));
    await dropSave(snapshot("their-next-move", "their-next-move"));
    assert.deepEqual(Array.from(context.applied), ["their-next-move"], "Only the stored game counts now");
    assert.equal(game.presentationCompletedPauseId, "their-next-move", "The bot loop can go on from the stored game");
    assert.equal(context.presentationSnapshots.length, 0);
});
