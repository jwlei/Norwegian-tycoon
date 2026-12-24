const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Browsers deliver an animation's finish and cancel events in a rendered frame, and a hidden page renders none.
// The fake animations below therefore never deliver any: whatever still waits for one never happens.

const source = name => fs.readFileSync(path.join(__dirname, "..", "js", name), "utf8");
const connection = source("connection.js");
const slice = (from, to) => {
    const start = connection.indexOf(from);
    const end = connection.indexOf(to, start);
    assert.ok(start >= 0 && end > start, `connection.js no longer contains: ${from}`);
    return connection.slice(start, end);
};
const visibilityHandler = slice('        document.addEventListener("visibilitychange"', '        window.addEventListener("resize"');

class Element {
    constructor() {
        this.dataset = {};
        this.children = [];
        this.animations = [];
        this.properties = new Map();
        this.classes = new Set();
        this.textContent = "";
        this.style = {
            setProperty: (name, value) => this.properties.set(name, value),
            getPropertyValue: name => this.properties.get(name) || ""
        };
        this.classList = {
            add: name => this.classes.add(name),
            remove: name => this.classes.delete(name),
            contains: name => this.classes.has(name),
            toggle: (name, active) => active ? this.classes.add(name) : this.classes.delete(name)
        };
    }
    set className(value) { this.classes = new Set(value.split(" ")); }
    get className() { return [...this.classes].join(" "); }
    setAttribute() {}
    appendChild(node) { node.parentElement = this; this.children.push(node); }
    append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
    replaceChildren(...nodes) { this.children = []; this.textContent = ""; this.append(...nodes); }
    remove() {
        if (!this.parentElement) { return; }
        this.parentElement.children = this.parentElement.children.filter(child => child !== this);
        this.parentElement = null;
    }
    cloneNode(deep) {
        const clone = new Element();
        clone.dataset = { ...this.dataset };
        clone.className = this.className;
        if (deep) { clone.append(...this.children.map(child => child.cloneNode(true))); }
        return clone;
    }
    closest() { return null; }
    getBoundingClientRect() { return { left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 }; }
    animate() {
        const animation = {
            onfinish: null, oncancel: null, effect: { target: this },
            cancel: () => { this.animations = this.animations.filter(other => other !== animation); }
        };
        this.animations.push(animation);
        return animation;
    }
    getAnimations() { return this.animations.slice(); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    querySelectorAll(selector) {
        const descendants = this.children.flatMap(child => [child, ...child.querySelectorAll("*")]);
        const key = selector.match(/\[data-card-key="([^"]+)"\]/);
        return descendants.filter(child => selector == "*" || (key ? child.dataset.cardKey == key[1]
            : selector.split(",").some(part => part.trim().replace(/\[.*/, "").split(".").slice(1)
                .every(name => child.classes.has(name)))));
    }
}

// The real layout code on a fake page.
function page() {
    const nodes = new Map();
    const body = new Element();
    const frames = [];
    const listeners = {};
    const table = Object.assign(new Element(), { dispatchEvent() {} });
    nodes.set("gameTable", table);
    const document = {
        hidden: false, body, createElement: () => new Element(),
        addEventListener: (type, listener) => { listeners[type] = listener; },
        getElementById(id) {
            if (!nodes.has(id)) { nodes.set(id, new Element()); }
            return nodes.get(id);
        },
        querySelectorAll: selector => body.querySelectorAll(selector)
    };
    const requestAnimationFrame = callback => frames.push(callback);
    const context = vm.createContext({
        console, document, requestAnimationFrame, getCookie: () => null, getPlayerKey: () => "owner",
        setTimeout: () => 1, clearTimeout() {}, performance: { now: () => 1000 },
        CustomEvent: class {}, localStorage: { getItem: () => null },
        window: { innerWidth: 400, innerHeight: 300, matchMedia: () => ({ matches: false }), requestAnimationFrame }
    });
    for (const name of ["card-art.js", "cards.js", "player.js", "bot.js", "presence.js", "game.js", "layout.js",
        "layout-animations.js", "layout-table.js", "engine.js"]) {
        vm.runInContext(source(name), context);
    }
    return {
        context, body, table, frames, nodes, GameLayout: vm.runInContext("GameLayout", context),
        pile: (...ranks) => vm.runInContext(
            `new CardPile("Other", ${ranks.map((rank, index) => `new PresidentCard(${index + 1},${rank})`)})`, context),
        hide() { document.hidden = true; listeners.visibilitychange(); }
    };
}

function gameOnTable(f, piles, turnPause = null) {
    const player = vm.runInContext('new PresidentPlayer("Owner", "owner")', f.context);
    player.turn = 1;
    return { player, game: { id: "g", round: 1, status: "S", players: [player], piles, turnPause,
        isTurnPaused: () => false, topPile: () => piles[piles.length - 1] || null } };
}

test("hiding the page mid-flight completes the play at once, and only once", () => {
    const f = page();
    const pile = f.pile(7, 7);
    const play = new Element();
    pile.forEach(card => {
        const target = new Element();
        target.dataset.cardKey = `${card.suit}:${card.rank}`;
        target.src = "card";
        play.append(target);
    });
    let completions = 0;
    f.GameLayout.animatePlayedCards(play, pile, null, () => completions++);
    const lateEvents = f.body.children.flatMap(flight => flight.getAnimations());
    assert.equal(lateEvents.length, 2);
    f.GameLayout.clearCardFlights();
    assert.equal(completions, 1, "The bots wait for this callback");
    assert.equal(f.body.children.length, 0);
    assert.ok(play.children.every(card => card.style.opacity === ""), "The landed cards are shown");
    lateEvents.forEach(animation => animation.oncancel());
    assert.equal(completions, 1, "The cancel events that arrive when the page is shown again change nothing");
});

test("hiding the page while a trick is cleared completes the clearing at once, and only once", () => {
    const f = page();
    for (const _ of [1, 2]) {
        const card = new Element();
        card.className = "table-play__card";
        f.table.append(card);
    }
    let completions = 0;
    f.GameLayout.animateDiscardedCards(f.table, () => completions++);
    const lateEvents = f.body.children.flatMap(flight => flight.getAnimations());
    assert.equal(lateEvents.length, 2);
    f.GameLayout.clearCardFlights();
    assert.equal(completions, 1);
    lateEvents.forEach(animation => animation.oncancel());
    assert.equal(completions, 1);
});

test("the host switching tab mid-flight lets the bots go on", () => {
    const f = page();
    const { game } = gameOnTable(f, []);
    game.turnPause = { id: "play", kind: "clear", presentationVersion: 1 };
    const card = new Element();
    card.className = "table-play__card";
    f.table.append(card);
    Object.assign(f.context, { game, botLoops: 0, refreshAfterTurnPause() {} });
    vm.runInContext(`var currentGame = game;
        ${slice("        var presentationSnapshots = [];", "        function publishPresentationReady(")}
        function publishPresentationReady() {}
        function finishToastFades() {}
        function scheduleBotLoop() { botLoops++; }
        ${visibilityHandler}
        completeLocalPresentation(game, game.turnPause);`, f.context);
    assert.equal(f.context.botLoops, 0, "The bots wait while the cards fly");
    f.hide();
    assert.equal(game.presentationCompletedPauseId, "play");
    assert.equal(f.context.botLoops, 1);
});

// The real toast code around a round that ends when its last message is gone.
function lastToast() {
    const f = page();
    const toast = f.nodes.get("GameToast") || f.context.document.getElementById("GameToast");
    toast.className = "game-toast is-visible";
    const region = f.context.document.getElementById("gameToastRegion");
    region.append(toast);
    f.body.append(region);
    f.context.document.querySelectorAll = selector => selector.startsWith("#gameToastRegion ")
        ? region.querySelectorAll(selector.slice("#gameToastRegion ".length)) : f.body.querySelectorAll(selector);
    Object.assign(f.context, { roundEnds: 0, archivedToasts: [], gameToastTimer: null, pendingResultsSnapshot: null,
        activeToastPauseId: "last", gameToastExpiresAt: 0, currentGameListener() {}, completeLocalPresentation() {},
        currentGame: { status: "S", turnPause: { id: "last", presentationVersion: 1, pendingGameEnd: true } } });
    vm.runInContext(`function handleTurnPause() { roundEnds++; }
        ${slice("        function toastExitFrames()", "        function resetGameLog(")}
        ${visibilityHandler}`, f.context);
    return { ...f, toast, region };
}

test("the last message of a round goes away while the page is hidden, so the round can end", () => {
    const f = lastToast();
    f.context.document.hidden = true;
    f.context.hideGameToast(false, true);
    assert.equal(f.toast.classList.contains("is-visible"), false);
    assert.equal(f.context.roundEnds, 1);
});

test("hiding the page while messages fade out finishes the fades, and only once", () => {
    const f = lastToast();
    const archived = new Element();
    archived.className = "game-toast game-toast--exiting";
    f.region.append(archived);
    f.context.fadeOutToast(archived, () => archived.remove());
    f.context.hideGameToast(false, true);
    const [lateEvent] = f.toast.getAnimations();
    assert.equal(f.context.roundEnds, 0, "On a visible page the fade is played first");
    f.hide();
    assert.equal(f.toast.classList.contains("is-visible"), false);
    assert.equal(f.context.roundEnds, 1);
    assert.deepEqual(f.region.children, [f.toast]);
    lateEvent.onfinish?.();
    assert.equal(f.context.roundEnds, 1, "A late event must not hide the next message");
});

test("plays made while the page was hidden lie on the table instead of flying when it is shown", () => {
    for (const hidden of [true, false]) {
        const f = page();
        f.context.document.hidden = hidden;
        const { game, player } = gameOnTable(f, [f.pile(6), f.pile(7)]);
        f.GameLayout.updateTable(game, player, new Set(), { cardOrigins: new Map(), playerOrigins: new Map() });
        const opacities = f.table.querySelectorAll(".table-play__card").map(card => card.style.opacity || "");
        assert.deepEqual(opacities, hidden ? ["", ""] : ["0", "0"]);
        assert.equal(f.frames.length, hidden ? 0 : 1, "Flights waiting for the next frame");
    }
});

test("a redraw keeps the line saying what to beat on screen unless it says something new", () => {
    const f = page();
    const { game, player } = gameOnTable(f, [f.pile(7)]);
    f.GameLayout.updateTable(game, player);
    const summary = f.table._pileSummary;
    // Each hide and show restarts the line's delayed fade-in.
    let hides = 0;
    let hidden = summary.hidden;
    Object.defineProperty(summary, "hidden", {
        get: () => hidden,
        set(value) { if (value && !hidden) { hides++; } hidden = value; }
    });
    // The English translation rewrites the text on the page.
    summary.textContent = "You must beat: 7";
    f.GameLayout.updateTable(game, player);
    assert.equal(hides, 0);
    assert.equal(summary.hidden, false);
    game.piles.push(f.pile(9));
    f.GameLayout.updateTable(game, player);
    assert.equal(hides, 1, "A new line fades in as before");
    assert.equal(summary.hidden, false);
    game.piles.length = 0;
    f.GameLayout.updateTable(game, player);
    assert.equal(summary.hidden, true, "An empty table has nothing to beat");
});
