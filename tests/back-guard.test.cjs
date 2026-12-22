const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const shared = fs.readFileSync(path.join(__dirname, "..", "js", "shared.js"), "utf8");
const source = shared.slice(shared.indexOf("function showDialog("), shared.indexOf("var savedCookieValues"));

// A small model of Chromium's session history. Its Back button skips every entry of a page that pushed
// an entry without a user gesture; a gesture makes them count again, and pressing Back uses it up.
// history.go() never skips. See docs/history_manipulation_intervention.md in the Chromium source.
class BrowserHistory {
    constructor(state = null) {
        this.entries = [{ site: "other" }, { site: "game", state: null }];
        if (state) { this.entries.push({ site: "game", state }); }
        this.index = this.entries.length - 1;
        this.skipGame = false;
        this.gesture = false;
        this.steps = [];
    }
    get state() { return this.entries[this.index].state; }
    get left() { return this.entries[this.index].site == "other"; }
    pushState(state) {
        if (!this.gesture) { this.skipGame = true; }
        this.entries.splice(++this.index, Infinity, { site: "game", state });
    }
    replaceState(state) { this.entries[this.index].state = state; }
    go(offset) { this.steps.push(offset); }
    back() { this.go(-1); }
}

function open({ state } = {}) {
    const history = new BrowserHistory(state), listeners = {}, elements = {}, timers = new Map(), observers = [];
    class HTMLElement {
        constructor(id) {
            const classes = new Set();
            Object.assign(this, { id, dataset: {}, isConnected: true, visible: true, onclick() {} });
            this.classList = {
                add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name),
                toggle: (name, on) => on ? classes.add(name) : classes.delete(name)
            };
        }
        setAttribute() {}
        addEventListener() {}
        querySelector() { return null; }
        closest(selector) { return this.parent == selector ? this : null; }
        getClientRects() { return this.visible ? [{}] : []; }
        focus() { if (this.visible) { document.activeElement = this; } }
        click() { this.onclick(); }
    }
    const element = id => elements[id] ??= new HTMLElement(id);
    const dialogs = ["Settings", "CardStyle", "Ask", "ShareLink"].map(name => element("dialog" + name));
    const document = {
        body: new HTMLElement("body"), activeElement: null, addEventListener() {},
        getElementById: element,
        querySelectorAll: () => dialogs,
        querySelector: selector => selector.startsWith("#") ? element(selector.slice(1))
            : dialogs.find(dialog => dialog.classList.contains("dialog-container--visible")) ?? null
    };
    const context = vm.createContext({
        document, history, HTMLElement,
        window: { history, addEventListener(type, listener) { listeners[type] = listener; } },
        MutationObserver: class { constructor(callback) { observers.push(callback); } observe() {} },
        setTimeout: callback => { const id = {}; timers.set(id, callback); return id; },
        clearTimeout: id => timers.delete(id)
    });
    vm.runInContext(source, context);
    const show = context.showDialog;
    // As in connection.js: Settings makes way for the card style picker and returns after it.
    element("dialogCardStyle").dataset.dismiss = "cardStyleCloseButton";
    element("cardStyleCloseButton").onclick = () => { show("CardStyle", false); show("Settings", true); };

    const land = index => {
        history.index = index;
        if (!history.left) { listeners.popstate({ state: history.state }); }
    };
    const settle = () => {
        observers.forEach(callback => callback());
        while (history.steps.length) {
            land(history.index + history.steps.shift());
            observers.forEach(callback => callback());
        }
    };
    return {
        history, element, show, settle, timers, document, listeners,
        shell: element("gameShell"),
        byCode(action) { action(); settle(); },
        tap(action = () => {}) {
            history.gesture = true;
            history.skipGame = false;
            action();
            settle();
        },
        pressBack() {
            history.gesture = false;
            land(history.skipGame ? 0 : history.index - 1);
            settle();
        },
        visible: () => dialogs.filter(d => d.classList.contains("dialog-container--visible")).map(d => d.id.slice(6))
    };
}

test("Back twice in a row closes a picker and then the settings it was opened from", () => {
    const page = open();
    page.tap(() => page.show("Settings", true));
    page.tap(() => { page.show("Settings", false); page.show("CardStyle", true); });
    page.pressBack();
    assert.deepEqual(page.visible(), ["Settings"]);
    page.pressBack();
    assert.equal(page.history.left, false, "The second Back stays on the page");
    assert.deepEqual(page.visible(), []);
    page.pressBack();
    assert.equal(page.history.left, true, "Back on the bare menu leaves on the first press");
});

test("during a round Back keeps asking and closing the question, and never leaves by itself", () => {
    const page = open();
    page.element("homeButton").onclick = () => page.show("Ask", true);
    page.tap(() => page.shell.classList.add("game-active"));
    for (let press = 1; press <= 6; press++) {
        page.pressBack();
        assert.equal(page.history.left, false, `press ${press}`);
        assert.deepEqual(page.visible(), press % 2 ? ["Ask"] : []);
    }
    page.pressBack();
    page.tap(() => { page.show("Ask", false); page.shell.classList.remove("game-active"); });
    page.pressBack();
    assert.equal(page.history.left, true, "After leaving the round nothing holds Back");
});

test("a dialog opened by code after a Back still closes on Back", () => {
    const page = open();
    page.tap(() => page.show("Settings", true));
    page.pressBack();
    page.byCode(() => page.show("Ask", true));
    page.pressBack();
    assert.equal(page.history.left, false);
    assert.deepEqual(page.visible(), []);
});

test("closing a dialog by its button leaves no entry behind, and Forward does not bring one back", () => {
    const page = open();
    for (let i = 0; i < 3; i++) {
        page.tap(() => page.show("Settings", true));
        page.tap(() => page.show("Settings", false));
    }
    page.history.go(1);
    page.settle();
    assert.equal(page.history.state, null);
    page.pressBack();
    assert.equal(page.history.left, true);
});

test("the guard survives a rewritten address and a reload in the middle of a game", () => {
    const page = open();
    page.tap(() => page.show("Settings", true));
    page.history.replaceState(page.history.state);
    page.pressBack();
    assert.deepEqual(page.visible(), []);
    assert.equal(page.history.left, false);

    const reloaded = open({ state: { backGuard: true } });
    reloaded.element("homeButton").onclick = () => reloaded.show("Ask", true);
    reloaded.byCode(() => reloaded.shell.classList.add("game-active"));
    assert.equal(reloaded.history.entries.length, 3, "The reload adds no second entry");
    reloaded.pressBack();
    assert.deepEqual(reloaded.visible(), ["Ask"]);
});

test("a step the browser drops does not disable the guard", () => {
    const page = open();
    page.tap(() => page.show("Settings", true));
    page.tap(() => page.show("Settings", false));
    page.history.gesture = true;
    page.show("Settings", true);
    page.history.go = () => {};
    page.settle();
    assert.equal(page.history.state, null);
    page.timers.forEach(callback => callback());
    assert.equal(page.history.state.backGuard, true);
});

test("the page's own slow step back is not taken for the player pressing Back", () => {
    const page = open();
    let homeClicks = 0;
    page.element("homeButton").onclick = () => { homeClicks++; };
    page.tap(() => page.show("Settings", true));
    // The dialog closes, and a lobby opens long before the browser has taken the step.
    page.history.go = offset => {
        page.history.steps.push(offset);
        delete page.history.go;
        page.timers.forEach(callback => callback());
        page.shell.classList.add("game-active");
    };
    page.tap(() => page.show("Settings", false));
    assert.equal(homeClicks, 0);
});

test("a page restored after a visit to another site does not step forward to that site", () => {
    const page = open();
    page.tap(() => page.show("Settings", true));
    page.tap(() => page.show("Settings", false));
    page.history.entries[2] = { site: "other" };
    page.listeners.pageshow({ persisted: true });
    page.tap(() => page.show("Settings", true));
    assert.equal(page.history.left, false);
    page.pressBack();
    assert.deepEqual(page.visible(), []);
});

test("closing a dialog returns focus to the menu toggle only when the toggle is on screen", () => {
    for (const [toggleIsVisible, expected] of [[false, "inviteButton"], [true, "gameMenuToggleButton"]]) {
        const page = open();
        page.shell.classList.add("game-active");
        page.element("gameMenuToggleButton").visible = toggleIsVisible;
        page.element("inviteButton").parent = "#gameMenu";
        page.element("inviteButton").focus();
        page.show("ShareLink", true);
        page.document.activeElement = null;
        page.show("ShareLink", false);
        assert.equal(page.document.activeElement?.id, expected);
    }
});
