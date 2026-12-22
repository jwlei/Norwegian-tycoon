const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const html = read("index.html");
const connection = read("js/connection.js");
const slice = (source, from, to) => {
    const start = source.indexOf(from);
    const end = source.indexOf(to, start);
    assert.ok(start >= 0 && end > start, `The source no longer contains: ${from}`);
    return source.slice(start, end);
};

function loadEnglish() {
    const context = {
        localStorage: { getItem: () => "en", setItem() {} }, navigator: { language: "en" },
        MutationObserver: class { observe() {} disconnect() {} },
        document: {
            title: /<title>(.*?)<\/title>/.exec(html)[1], documentElement: {},
            body: { nodeType: 1, matches: () => true }, querySelectorAll: () => []
        }
    };
    context.window = context;
    vm.runInContext(read("js/i18n.js"), vm.createContext(context));
    return { english: context.I18n.msg, title: context.document.title };
}
const { english, title } = loadEnglish();

class FakeNode {
    constructor() {
        this.children = []; this.dataset = {}; this.hidden = false; this.textContent = "";
        this.classList = { toggle() {} };
    }
    setAttribute() {}
    append(...nodes) { this.children.push(...nodes); }
    appendChild(node) { this.children.push(node); return node; }
    replaceChildren(...nodes) { this.children = nodes; }
}

function loadGame() {
    const nodes = new Map();
    const opened = [];
    const context = vm.createContext({
        console, Math, getCookie: () => null, getPlayerKey: () => "host", localStorage: { getItem: () => null },
        setTimeout: () => 0, clearTimeout() {}, showDialog: name => opened.push(name),
        document: {
            dispatchEvent() {}, createElement: () => new FakeNode(), querySelector: () => null,
            getElementById: id => nodes.get(id) || nodes.set(id, new FakeNode()).get(id)
        },
        CustomEvent: class {}
    });
    for (const file of ["cards", "player", "bot", "presence", "game", "layout", "layout-animations", "layout-table",
        "layout-hand", "engine"]) {
        vm.runInContext(read(`js/${file}.js`), context);
    }
    context.window = context;
    const types = vm.runInContext("({ PresidentGame, PresidentPlayer, PresidentCard, CardDeck, CardPile, GameLayout," +
        " CUSTOM_RULES, customRuleDetails, showInvalidCardWarning })", context);
    return { context, node: id => context.document.getElementById(id), opened, ...types };
}

// The player holds `hand` and must answer `table`; both are lists of [suit, rank].
function setup({ hand, table, rules = {} }) {
    const loaded = loadGame();
    const deal = cards => cards.map(([suit, rank]) => new loaded.PresidentCard(suit, rank));
    const player = new loaded.PresidentPlayer("Ola", "host");
    player.cards = new loaded.CardDeck(...deal(hand));
    const game = Object.assign(Object.create(loaded.PresidentGame.prototype), {
        id: "1", players: [player, new loaded.PresidentPlayer("Kari", "guest")], status: "S",
        piles: [new loaded.CardPile("Kari", ...deal(table))], turnPause: null, round: 1, shuffleStartedAt: 100, rules
    });
    game.setTurn(0);
    const refuse = (...cards) => {
        for (let attempt = 0; attempt < 3; attempt++) { loaded.showInvalidCardWarning(game, null, cards); }
        return loaded.node("cannotPlayReason").textContent;
    };
    return { ...loaded, game, player, refuse };
}

test("the lobby's edit button opens the lobby on screen, also after the host makes a second one", () => {
    const { context, GameLayout } = loadGame();
    const edited = [];
    context.CustomRulesUI = { openEditor: game => edited.push(game.id) };
    const panel = new FakeNode();
    for (const id of ["1", "2"]) {
        const game = { id, status: "O", hostKey: "host", players: [], rules: {} };
        GameLayout.renderCustomRulesPanel(panel, game, []);
        panel.children[0].onclick();
    }
    assert.deepEqual(edited, ["1", "2"]);
});

test("the cannot-play dialog gives the reason the engine refused the cards", () => {
    for (const [hand, table, rules, picked, reason, translated] of [
        [[[1, 4]], [[1, 9]], {}, 1, "Må legge på samme eller høyere enn 9.", "Must play the same or higher than 9."],
        [[[1, 4]], [[1, 9]], { higherOnly: true }, 1, "Må legge høyere enn 9.", "Must play higher than 9."],
        [[[1, 11]], [[2, 11]], { higherOnly: true }, 1, "Må legge høyere enn knekt.", "Must play higher than jack."],
        [[[1, 13]], [[1, 9], [2, 9]], {}, 1, "Du må ha 2 like kort.", "You must have 2 cards of the same value."],
        [[[1, 13], [2, 13]], [[1, 9], [2, 9]], {}, 1, "Du må legge 2 like kort.", "You must play 2 cards of the same value."],
        [[[1, 13], [2, 13]], [[1, 9]], {}, 2, "Du må legge ett kort.", "You must play one card."]
    ]) {
        const { player, refuse } = setup({ hand, table, rules });
        assert.equal(refuse(...player.cards.slice(0, picked)), reason);
        assert.equal(english(reason), translated);
    }
});

test("the dialog shows the standard play rules only when no custom play rule changes them", () => {
    for (const [rules, standard] of [
        [{}, true], [{ tradeOne: true }, true], [{ higherOnly: true }, false],
        [{ clubThreeBeatsFour: true }, false], [{ fourAlwaysClears: true }, false]
    ]) {
        const { player, refuse, node } = setup({ hand: [[1, 4]], table: [[1, 9]], rules });
        refuse(player.cards[0]);
        assert.equal(node("cannotPlayStandardRules").hidden, !standard);
        assert.equal(node("cannotPlayCustomRules").hidden, standard);
    }
    for (const id of ["cannotPlayReason", "cannotPlayStandardRules", "cannotPlayCustomRules"]) {
        assert.ok(html.includes(`id="${id}"`), `index.html lacks ${id}`);
    }
});

test("the cannot-play dialog opens once per deal, not once per trick", () => {
    const { game, player, refuse, opened } = setup({ hand: [[1, 4]], table: [[1, 9]] });
    for (game.round = 1; game.round <= 4; game.round++) { refuse(player.cards[0]); }
    assert.deepEqual(opened, ["CannotPlay"]);
    game.shuffleStartedAt = 200;
    game.round = 1;
    refuse(player.cards[0]);
    assert.deepEqual(opened, ["CannotPlay", "CannotPlay"]);
});

test("the two results in a round's last message are both translated", () => {
    for (const [message, expected] of [
        ["Kari ble President! Ola ble Boms!", "Kari became President! Ola became Bum!"],
        ["Kari gikk ut som Nøytral. Ola ble Boms!", "Kari went out as Neutral. Ola became Bum!"],
        ["Kari gikk ut som Viseboms. Ola ble Boms!", "Kari went out as Vice Bum. Ola became Bum!"],
        ["Ola ble Boms!", "Ola became Bum!"]
    ]) { assert.equal(english(message), expected); }
});

test("the lobby tells guests that the host changed the rules until they are ready again", () => {
    const { context, node, GameLayout } = loadGame();
    vm.runInContext(slice(connection, "        function noteChangedRules(", "        function showGameToast("), context);
    const notice = "Verten endret reglene. Alle må bli klare på nytt.";
    const receive = (game, rules, ready = false) => {
        const previousRules = game.rules;
        game.rules = rules;
        context.noteChangedRules(game, previousRules, { ready });
        GameLayout.updateCustomRules(game);
        const panel = node("customRulesPanel");
        return !panel.hidden && panel.children.some(child => child.textContent == notice);
    };
    const guest = { id: "1", status: "O", hostKey: "someone else", players: [] };
    assert.equal(receive(guest, { downfall: true }), false, "Joining is not a change");
    assert.equal(receive(guest, { downfall: true, openPass: false }), false);
    assert.equal(receive(guest, { openPass: true }), true);
    assert.equal(receive(guest, { openPass: true }), true, "It stays while others come and go");
    assert.equal(receive(guest, { openPass: true }, true), false);
    assert.equal(receive(guest, {}), true, "Also when every rule was removed");
    guest.hostKey = "host";
    GameLayout.updateCustomRules(guest);
    assert.equal(node("customRulesPanel").children[0].textContent, "Endre regler", "A guest who takes over can edit");
    const host = { id: "2", status: "O", hostKey: "host", players: [], rules: {} };
    assert.equal(receive(host, { openPass: true }), false);
    assert.equal(english(notice), "The host changed the rules. Everyone must ready up again.");
    assert.match(connection, /noteChangedRules\(connectingGame, previousRules,/);
});

test("the number of the current trick is called a trick, and the card exchange has no number", () => {
    const status = new FakeNode();
    vm.runInNewContext(slice(connection, "        setInterval(() => {\n            updateTurnTimer();", "    }\n)();"), {
        Math, setInterval: tick => tick(), updateTurnTimer() {}, document: { getElementById: () => status },
        currentGame: { round: 7, elapsedMinutes: () => 65 }
    });
    assert.equal(status.textContent, "Stikk 7 - 1:05");
    assert.equal(english(status.textContent), "Trick 7 - 1:05");
    assert.match(read("js/layout-table.js"), /heading\.textContent = "Kortbytte";/);
    assert.equal(english("Kortbytte"), "Card exchange");
});

test("a count of one uses the singular", () => {
    const { unlockText, secondsLeftText } = vm.runInNewContext(`${slice(connection,
        "        function unlockText(", "        // The line under the title of the emote")}
        ${slice(connection, "        function secondsLeftText(", "        function handleRoundStartVote(")}
        ({ unlockText, secondsLeftText })`, { Math });
    assert.deepEqual([unlockText(1), unlockText(12), unlockText(1, true), unlockText(75, true)],
        ["Krever 1 runde", "Krever 12 runder", "Krever 1 seier", "Krever 75 seire"]);
    assert.deepEqual([1, 12].map(count => english(unlockText(count))), ["Requires 1 round", "Requires 12 rounds"]);
    assert.deepEqual([1, 75].map(count => english(unlockText(count, true))), ["Requires 1 win", "Requires 75 wins"]);
    assert.deepEqual([900, 1001].map(secondsLeftText), ["1 sekund igjen.", "2 sekunder igjen."]);
    assert.equal(english("1 av 2 har stemt. 1 sekund igjen."), "1 of 2 have voted. 1 second left.");
});

test("the tab title, menu button, start error and shared invite have English text", () => {
    assert.equal(title, "Norwegian Tycoon – free online card game for 2–4 players | Boms og President");
    assert.equal(english("Lukk spillmeny"), "Close game menu");
    assert.equal(english("Spillet har allerede startet."), "The game has already started.");
    // The system share menu is outside the page, so its text must be translated before it is handed over.
    assert.match(html, /text: window\.I18n \? window\.I18n\.msg\("Bli med i spillet mitt:"\)/);
    assert.equal(english("Bli med i spillet mitt:"), "Join my game:");
});

test("the rules say that a pass lasts until the pile is cleared, and that custom rules come first", () => {
    const passages = Array.from(html.matchAll(/<(p|span)[^>]*>([^<]*(?:står du over til bordet er ryddet|gjelder foran)[^<]*)</g),
        match => match[2]);
    assert.equal(passages.length, 3, "Play guide, rules dialog, and the note above the custom rules");
    passages.forEach(text => assert.match(english(text), /sit out until the table is cleared|take precedence/));
    assert.match(read("rules/index.html"), /står du over til bordet er ryddet/);
    assert.match(read("en/rules/index.html"), /sit out until the table is cleared/);
});

test("saving My rules does not promise that new lobbies start with them", () => {
    const saved = /"(Lagret\. [^"]+)"/.exec(read("js/custom-rules.js"))[1];
    assert.equal(saved, "Lagret. Kan velges i alle lobbyer du lager.");
    assert.equal(english(saved), "Saved. Available in every lobby you host.");
});

test("rules that do nothing with two players say so", () => {
    const { CUSTOM_RULES, customRuleDetails } = loadGame();
    for (const id of ["openPass", "reversingNine", "tradeOne", "downfall"]) {
        const details = customRuleDetails(CUSTOM_RULES.find(rule => rule.id == id), 2);
        assert.match(details, /Regelen har ingen virkning .*med to spillere\.$/);
        assert.match(english(details), /The rule has no effect .*with two players\.$/);
    }
});
