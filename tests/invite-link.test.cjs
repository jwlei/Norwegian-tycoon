const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "js", "connection.js"), "utf8");
const slice = (from, to) => {
    const start = source.indexOf(from);
    const end = source.indexOf(to, start);
    assert.ok(start >= 0 && end > start, `connection.js no longer contains: ${from}`);
    return source.slice(start, end);
};

test("an invite link stays in the address until the player has a seat, then only the room leaves it", () => {
    for (const [href, invitedRoom, expected] of [
        ["https://playboms.eu/?gameid=123", "123", "https://playboms.eu/"],
        ["https://playboms.eu/?spillid=456", "456", "https://playboms.eu/"],
        ["https://playboms.eu/?lang=en&gameid=123&spillid=456&x=1#top", "123", "https://playboms.eu/?lang=en&x=1#top"],
        ["https://playboms.eu/?lang=en", null, "https://playboms.eu/?lang=en"]
    ]) {
        const location = { href, search: new URL(href).search };
        const joined = [];
        let rewrites = 0;
        const context = vm.createContext({
            URL, URLSearchParams, currentGame: null, currentPlayerName: null,
            window: { location, addEventListener() {} },
            history: {
                state: { kept: true },
                replaceState(state, title, url) {
                    assert.deepEqual(state, { kept: true });
                    rewrites++;
                    location.href = String(url);
                    location.search = new URL(url).search;
                }
            },
            PresidentGame: class { constructor(id) { this.id = id; } },
            connectAndPromptForPlayerName() { joined.push(context.currentGame.id); }
        });
        const pageLoad = `(() => { ${slice("        const inviteParams",
            '        document.getElementById("resumeGameButton").addEventListener')}
            return dropInviteFromAddress; })()`;
        vm.runInContext(pageLoad, context);
        vm.runInContext(pageLoad, context);
        assert.deepEqual(joined, invitedRoom ? [invitedRoom, invitedRoom] : [],
            "A reload before the player has a seat keeps the invite");
        assert.equal(location.href, href);

        // The player got a seat, in this room or another one.
        const seated = vm.runInContext(pageLoad, context);
        joined.length = 0;
        seated();
        seated();
        assert.equal(location.href, expected);
        assert.equal(rewrites, invitedRoom ? 1 : 0, "The address is only rewritten when it holds an invite");
        vm.runInContext(pageLoad, context);
        assert.deepEqual(joined, [], "A reload after that does not go back to the invited room");
    }
});

test("the invite also leaves the history entry under the one the player was seated on", () => {
    // Back, and the page's own Back guard, step between entries, and each entry keeps its own address.
    const invited = "https://playboms.eu/?gameid=123";
    const entries = [{ href: invited }, { href: invited }];
    let current = 1;
    const listeners = {};
    const location = { get href() { return entries[current].href; }, get search() { return new URL(entries[current].href).search; } };
    const stored = new Map();
    const context = vm.createContext({
        URL, URLSearchParams, currentGame: null, currentPlayerName: null,
        window: { location, addEventListener: (type, listener) => { listeners[type] = listener; } },
        sessionStorage: { getItem: key => stored.has(key) ? stored.get(key) : null, setItem: (key, value) => stored.set(key, String(value)) },
        history: { state: null, replaceState(state, title, url) { entries[current].href = String(url); } },
        PresidentGame: class { constructor(id) { this.id = id; } },
        connectAndPromptForPlayerName() {}
    });
    const pageLoad = `(() => { ${slice("        const inviteParams",
        '        document.getElementById("resumeGameButton").addEventListener')}
        return dropInviteFromAddress; })()`;
    const stepBack = () => { current = 0; listeners.popstate({ state: null }); };

    vm.runInContext(pageLoad, context);
    stepBack();
    assert.equal(entries[0].href, invited, "Without a seat, going back keeps the invite");

    current = 1;
    vm.runInContext(pageLoad, context)();
    assert.equal(entries[1].href, "https://playboms.eu/");
    // A reload during the game starts the page again on the cleaned entry; the tab still knows the invite was used.
    vm.runInContext(pageLoad, context);
    stepBack();
    assert.equal(entries[0].href, "https://playboms.eu/", "A reload from the menu must not return to the invited room");

    entries[0].href = "https://playboms.eu/?gameid=999";
    stepBack();
    assert.equal(entries[0].href, "https://playboms.eu/?gameid=999", "An invite to another room is not the used one");
});

test("getting a seat is what drops the invite from the address", () => {
    const remember = slice("                remember: player => {", "            connectingGame.onRoundStarted");
    assert.match(remember, /rememberActiveGame\(player\);\s*dropInviteFromAddress\(\);/);
});

// The saved seat is what "Fortsett spillet" offers.
function savedSeat(id) {
    const storage = new Map([["norwegian-tycoon-active-game", JSON.stringify({ id, name: "Per", playerKey: "per" })]]);
    const context = vm.createContext({
        console, getPlayerKey: () => "per", updateResumeButton() {},
        localStorage: { getItem: key => storage.get(key) || null, removeItem: key => storage.delete(key) }
    });
    vm.runInContext(slice("        var resumeStorageKey =", "        function updateResumeButton()") +
        slice("        function forgetActiveGame(", "        function updateTurnTimer()"), context);
    return { context, storage };
}

test("a closed or abandoned room only forgets the saved seat when the seat is in that room", () => {
    // Both places that let go of a room: the listener when the room is gone, and leaving it.
    const closed = slice("                    currentGame = null;\n                    forgetActiveGame(",
        "                    clearWaitingSpectator();");
    const left = slice("            currentGame = null;\n            forgetActiveGame(", "            currentPlayerName = null;");
    for (const letGo of [closed, left]) {
        for (const [room, seats] of [["111", 1], ["222", 0]]) {
            const { context, storage } = savedSeat("222");
            const game = { id: room };
            Object.assign(context, { currentGame: game, connectingGame: game, game });
            vm.runInContext(letGo, context);
            assert.equal(storage.size, seats, `room ${room} let go while the saved seat is in room 222`);
        }
    }
});
