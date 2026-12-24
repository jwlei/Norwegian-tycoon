const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = name => fs.readFileSync(path.join(__dirname, "..", "js", name), "utf8");

// Just enough DOM for focus: like a browser, removing, hiding or disabling the focused element loses it.
function createDocument() {
    let active = null;
    class Element {
        constructor(tag = "div") {
            Object.assign(this, { tagName: tag.toUpperCase(), dataset: {}, children: [], attributes: {},
                classes: new Set(), hidden: false, disabled: false, tabIndex: tag == "button" ? 0 : -2, text: "" });
            this.style = { setProperty() {}, removeProperty() {}, getPropertyValue: () => "" };
            this.classList = {
                add: (...names) => names.forEach(name => this.classes.add(name)),
                remove: (...names) => names.forEach(name => this.classes.delete(name)),
                contains: name => this.classes.has(name),
                toggle: (name, on) => { if (on) { this.classes.add(name); } else { this.classes.delete(name); } }
            };
        }
        set className(value) { this.classes = new Set(value.split(" ")); }
        get className() { return [...this.classes].join(" "); }
        set innerHTML(value) { this.children.forEach(child => { child.parentElement = null; }); this.children = []; }
        get innerHTML() { return ""; }
        set textContent(value) { this.text = value; }
        get textContent() { return this.text + this.children.map(child => child.textContent).join(""); }
        setAttribute(name, value) { this.attributes[name] = value; }
        removeAttribute(name) { delete this.attributes[name]; if (name == "tabindex") { this.tabIndex = -2; } }
        append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
        appendChild(node) { node.parentElement = this; this.children.push(node); }
        replaceChildren(...nodes) { this.innerHTML = ""; this.append(...nodes); }
        remove() {
            this.parentElement.children = this.parentElement.children.filter(child => child !== this);
            this.parentElement = null;
        }
        contains(node) { return node === this || this.children.some(child => child.contains(node)); }
        closest() { return null; }
        getBoundingClientRect() { return { left: 0, top: 0, right: 80, bottom: 120, width: 80, height: 120 }; }
        querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
        querySelectorAll(selector) {
            const all = this.children.flatMap(child => [child, ...child.querySelectorAll("*")]);
            if (selector == "*") { return all; }
            if (selector.startsWith("button")) { return all.filter(child => child.tagName == "BUTTON"); }
            return all.filter(child => selector.replace(/\[.*\]/, "").slice(1).split(".").every(name => child.classes.has(name)));
        }
        getClientRects() { return visible(this) ? [this.getBoundingClientRect()] : []; }
        focus() { if (canFocus(this)) { active = this; } }
        click() { this.onclick?.({ target: this }); }
    }
    const body = new Element("body");
    const visible = element => !element.hidden && (element === body || (element.parentElement && visible(element.parentElement)));
    const canFocus = element => visible(element) && !element.disabled && element.tabIndex > -2;
    const nodes = new Map();
    const document = {
        body, addEventListener() {}, createElement: tag => new Element(tag), querySelectorAll: () => [],
        get activeElement() { return active && canFocus(active) ? active : body; },
        getElementById(id) {
            if (!nodes.has(id)) {
                nodes.set(id, new Element(/Button/.test(id) ? "button" : "div"));
                body.appendChild(nodes.get(id));
            }
            return nodes.get(id);
        }
    };
    return { document, Element };
}

function fixture({ mode = "button", hand = [[1, 4], [2, 4], [1, 9]], top = null, status = "S" } = {}) {
    const { document, Element } = createDocument();
    const timers = [];
    const context = vm.createContext({
        console, document, Element, navigator: {}, performance, getPlayerKey: () => "owner",
        getCookie: key => key == "PlayInputMode" ? mode : undefined, setCookie() {},
        setTimeout: callback => timers.push(callback), clearTimeout() {},
        requestAnimationFrame: () => 0, cancelAnimationFrame() {},
        window: { matchMedia: () => ({ matches: true }), setTimeout() {}, requestAnimationFrame: () => 0 },
        localStorage: { getItem: () => "normal" }
    });
    for (const name of ["card-art.js", "cards.js", "player.js", "bot.js", "presence.js", "game.js", "layout.js", "layout-animations.js", "layout-table.js", "layout-hand.js", "engine.js"]) {
        vm.runInContext(source(name), context);
    }
    const shared = source("shared.js");
    vm.runInContext(shared.slice(shared.indexOf("function hasClass("), shared.indexOf("function generatePlayerKey(")), context);
    vm.runInContext("autoSuggestPlayableCards = false;", context);
    const { CardPile, PresidentCard, PresidentPlayer, PresidentGame, GameLayout } =
        vm.runInContext("({ CardPile, PresidentCard, PresidentPlayer, PresidentGame, GameLayout })", context);
    const player = new PresidentPlayer("Owner", "owner");
    player.turn = 1;
    player.cards = hand.map(card => new PresidentCard(...card));
    const other = new PresidentPlayer("Other", "other");
    other.cards = [new PresidentCard(4, 5)];
    const game = Object.assign(Object.create(PresidentGame.prototype), {
        id: "room", status, round: 1, turn: 0, players: [player, other],
        piles: top ? [new CardPile("Other", ...top.map(card => new PresidentCard(...card)))] : [],
        rules: {}, controllers: {}, connectionOnline: true, localWritePending: false,
        turnPause: null, exchangeReady: null, shuffleStartedAt: null
    });
    const render = () => GameLayout.updateHand(game, player, null, true);
    const plays = [];
    game.playCards = (actor, pile) => {
        plays.push(Array.from(pile, card => `${card.suit}:${card.rank}`));
        player.cards = player.cards.filter(card => !pile.includes(card));
        player.turn = 0;
        render();
    };
    const node = id => document.getElementById(id);
    const cards = () => node("playerHand").querySelectorAll(".game-card");
    const card = key => cards().find(candidate => candidate.dataset.cardKey == key);
    const press = key => document.activeElement.onkeydown({ key, preventDefault() {} });
    const focused = () => document.activeElement.dataset.cardKey || document.activeElement;
    const selected = () => cards().filter(candidate => candidate.classes.has("is-selected")).map(candidate => candidate.dataset.cardKey);
    const nextTurn = () => { player.turn = 1; game.turn++; render(); };
    render();
    return { document, Element, context, GameLayout, PresidentCard, game, player, plays, node, card, press, focused, selected,
        nextTurn, render, runTimers: () => timers.splice(0).forEach(callback => callback()) };
}

test("flick mode keeps the Play button for assistive technology but out of sight", () => {
    const f = fixture({ mode: "flick" });
    const play = f.node("playButton");
    assert.equal(play.hidden, false);
    assert.equal(play.classes.has("visually-hidden"), true);
    f.card("1:9").click();
    assert.match(f.node("selectedCardCount").textContent, /Trykk Legg ut eller Enter for å spille/);
    assert.equal(play.disabled, false);
    play.click();
    assert.deepEqual(f.plays, [["1:9"]]);
    for (const mode of ["button", "both"]) {
        assert.equal(fixture({ mode }).node("playButton").classes.has("visually-hidden"), false, mode);
    }
});

test("Space chooses single cards and Enter plays them", () => {
    const single = fixture();
    single.card("1:4").focus();
    single.press(" ");
    assert.deepEqual(single.selected(), ["1:4"]);
    single.press("Enter");
    assert.deepEqual(single.plays, [["1:4"]]);

    const reduced = fixture();
    reduced.card("1:4").focus();
    reduced.press("Enter");
    assert.deepEqual(reduced.selected(), ["1:4", "2:4"], "Enter still raises the whole rank");
    reduced.press(" ");
    assert.deepEqual(reduced.selected(), ["2:4"]);
    reduced.press(" ");
    reduced.press("Enter");
    assert.deepEqual(reduced.plays, [["1:4", "2:4"]]);
});

test("Space never raises more cards than the table asks for, nor two ranks", () => {
    const f = fixture({ hand: [[1, 8], [2, 8], [3, 8], [1, 9], [2, 9]], top: [[1, 5], [2, 5]] });
    for (const key of ["1:8", "2:8", "3:8"]) {
        f.card(key).focus();
        f.press(" ");
    }
    assert.deepEqual(f.selected(), ["1:8", "3:8"]);
    f.card("1:9").focus();
    f.press(" ");
    assert.deepEqual(f.selected(), ["1:9"]);
});

test("a held key acts once", () => {
    const f = fixture();
    f.card("1:4").focus();
    let prevented = false;
    f.card("1:4").onkeydown({ key: "Enter", repeat: true, preventDefault() { prevented = true; } });
    assert.equal(prevented, true, "Otherwise the browser clicks the card for every repeat");
    assert.deepEqual(f.selected(), []);
});

test("focus stays on the same card when the hand is redrawn", () => {
    const f = fixture();
    f.card("2:4").focus();
    f.GameLayout.updateHand(f.game, f.player);
    assert.equal(f.focused(), "2:4");
});

test("focus waits on the hand after a play and returns to a card on the next turn", () => {
    for (const via of ["card", "playButton"]) {
        const f = fixture({ hand: [[1, 4], [1, 9], [1, 12]] });
        f.card("1:9").focus();
        f.press("Enter");
        if (via == "card") {
            f.press("Enter");
        } else {
            f.node("playButton").focus();
            f.node("playButton").click();
        }
        assert.deepEqual(f.plays, [["1:9"]], via);
        assert.equal(f.focused(), f.node("playerHand"), via);
        f.nextTurn();
        assert.equal(f.focused(), "1:12", `${via}: the card that took its place`);
    }
});

test("focus goes to the suggested card when the turn comes back", () => {
    const f = fixture({ hand: [[1, 4], [1, 9], [1, 12]] });
    f.card("1:12").focus();
    f.press("Enter");
    f.press("Enter");
    vm.runInContext("autoSuggestPlayableCards = true;", f.context);
    f.nextTurn();
    assert.equal(f.focused(), "1:4");
});

test("passing leaves focus in the hand for the next turn", () => {
    const f = fixture();
    const pass = f.node("passButton");
    pass.focus();
    f.player.turn = 0;
    pass.hidden = true;
    f.render();
    pass.click();
    assert.equal(f.focused(), f.node("playerHand"));
    f.nextTurn();
    assert.equal(f.focused(), "1:4");
});

test("a redraw does not take focus from outside the hand", () => {
    const f = fixture();
    for (const element of [f.document.body, f.node("settingsButton")]) {
        element.focus();
        f.GameLayout.updateHand(f.game, f.player);
        f.player.turn = 0;
        f.render();
        f.nextTurn();
        assert.equal(f.focused(), element);
    }
});

test("the table holds focus while the results screen hides the hand", () => {
    const f = fixture();
    const table = f.node("gameTable");
    f.card("1:4").focus();
    f.player.turn = 0;
    f.render();
    f.node("playerHand").hidden = true;
    f.GameLayout.focusHand();
    assert.equal(f.focused(), table);
    f.node("playerHand").hidden = false;
    f.nextTurn();
    assert.equal(f.focused(), "1:4");
});

test("choosing an exchange card keeps focus on it", () => {
    const f = fixture({ status: "G" });
    f.game.piles = [{ mode: "Velg", from: 0, to: 1, count: 2, cards: [] }];
    f.GameLayout.updateTable = () => {};
    f.GameLayout.saveExchangeSelection = () => {};
    f.GameLayout.updateHand(f.game, f.player);
    f.card("2:4").focus();
    f.press("Enter");
    assert.equal(f.game.piles[0].cards.length, 1);
    assert.equal(f.focused(), "2:4");
});

test("focus returns to the same table button after a redraw, or to the hand when it is gone", () => {
    const f = fixture();
    const table = f.node("gameTable");
    const draw = (...labels) => {
        f.GameLayout.clearTableContent(table);
        labels.forEach(label => table.appendChild(Object.assign(new f.Element("button"), { textContent: label })));
    };
    draw("Lobby", "Neste runde");
    table.children[1].focus();
    draw("Lobby", "Neste runde");
    f.runTimers();
    assert.equal(f.focused(), table.children[1]);

    draw("Lobby", "Neste runde");
    f.node("dialogButton").focus();
    f.runTimers();
    assert.equal(f.focused(), f.node("dialogButton"), "A dialog opened meanwhile keeps the focus");

    table.children[1].focus();
    draw();
    f.runTimers();
    assert.equal(f.focused(), "1:4");
});
