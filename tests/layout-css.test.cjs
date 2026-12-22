const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = (...parts) => fs.readFileSync(path.join(__dirname, "..", ...parts), "utf8").replace(/\r\n/g, "\n");
const css = read("css", "theme.css").replace(/\/\*[\s\S]*?\*\//g, "");
const themeCss = read("css", "color-themes.css");

// Every top-level block that starts with this head, joined.
function blocks(source, head) {
    const found = [];
    for (let at = source.indexOf(`${head} {`); at >= 0; at = source.indexOf(`${head} {`, at + 1)) {
        let end = source.indexOf("{", at) + 1;
        const start = end;
        for (let depth = 1; depth > 0; end++) { depth += { "{": 1, "}": -1 }[source[end]] || 0; }
        found.push(source.slice(start, end - 1));
    }
    return found.join("\n");
}

function declaration(source, selector, property) {
    const value = blocks(source, selector).match(new RegExp(`(?:^|[\\s;])${property}:\\s*([^;]+);`));
    assert.ok(value, `${selector} sets ${property}`);
    return value[1];
}

// Works out a CSS length in px; variables are given in px.
function pixels(expression, windowHeight, variables) {
    const formula = expression
        .replace(/var\((--[\w-]+)(?:,[^()]*)?\)/g, (_, name) => `(${variables[name]})`)
        .replace(/([\d.]+)vh/g, (_, value) => `(${value * windowHeight / 100})`)
        .replace(/([\d.]+)px/g, "$1").replace(/calc/g, "");
    return vm.runInNewContext(formula, {
        min: Math.min, max: Math.max, clamp: (low, value, high) => Math.max(low, Math.min(value, high))
    });
}

const lowWide = blocks(css, "@media (orientation: landscape) and (min-height: 501px)");
const sideways = blocks(css, "@media (orientation: landscape) and (max-height: 500px)");

test("on a low, wide window the newest table card stays above the line of text", () => {
    const height = declaration(lowWide, ".table-card-pile", "--table-card-height");
    const lift = declaration(lowWide, ".table-play", "top").match(/^calc\(50% - (max\(.*\))\)$/)[1];
    // Window height and the table row it leaves: 1000x560, 1024x600, 1366x625, 1280x720 and 1536x730.
    for (const [windowHeight, board] of [[560, 98], [600, 120], [625, 153], [720, 215], [730, 240]]) {
        const card = pixels(height, windowHeight, { "--board-height": board });
        for (const depth of [2.5, 44]) {
            const up = pixels(lift, windowHeight,
                { "--board-height": board, "--table-card-height": card, "--pile-depth": depth });
            // The padding (36px above, 44px below) centres the pile 4px high; the newest card lies half the depth lower.
            const bottom = board / 2 - 4 + depth / 2 - up + card / 2;
            assert.ok(bottom <= board - 35, `${windowHeight}px window, depth ${depth}: ${bottom} of ${board}`);
            assert.ok(bottom - card >= 0, `${windowHeight}px window, depth ${depth}: the top is cut`);
        }
    }
});

test("a high table keeps its card size and pile position", () => {
    const variables = { "--board-height": 433, "--table-card-height": 190, "--pile-depth": 44 };
    assert.equal(pixels(declaration(lowWide, ".table-card-pile", "--table-card-height"), 950, variables), 190);
    const lift = declaration(lowWide, ".table-play", "top").match(/^calc\(50% - (max\(.*\))\)$/)[1];
    assert.equal(pixels(lift, 950, variables), 0);
});

function contrast(first, second) {
    const luminance = rgb => rgb.map(value => value / 255)
        .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
        .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
    const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
    return (light + .05) / (dark + .05);
}
const hex = color => color.length == 4
    ? [1, 2, 3].map(index => parseInt(color[index].repeat(2), 16))
    : [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16));
// The player colours of game.js: hsl(hue 82% 70%).
const playerColor = hue => [0, 8, 4].map(offset => {
    const step = (offset + hue / 30) % 12;
    return 255 * (.7 - .82 * .3 * Math.max(-1, Math.min(step - 3, 9 - step, 1)));
});

test("voter names are dark text on a pill in the player's colour", () => {
    const element = () => ({
        children: [], style: { setProperty(key, value) { this[key] = value; } },
        setAttribute() {}, appendChild(child) { this.children.push(child); }
    });
    const context = vm.createContext({ document: { createElement: element } });
    vm.runInContext(read("js", "layout.js"), context);
    context.button = element();
    const column = vm.runInContext(
        'GameLayout.voteChoice(button, [{ name: "Ada", displayColor: "hsl(60 82% 70%)" }])', context);
    const name = column.children[1];
    assert.equal(name.style["--player-color"], "hsl(60 82% 70%)");
    assert.equal(name.style.color, undefined);

    const selector = ".vote-choice .player-summary__name";
    assert.match(declaration(css, selector, "background"), /^var\(--player-color/);
    const text = hex(declaration(css, selector, "color"));
    for (let hue = 0; hue < 360; hue++) { assert.ok(contrast(text, playerColor(hue)) >= 4.5, `hue ${hue}`); }
});

test("in a sideways lobby the remove button sits beside the name instead of squeezing it out", () => {
    const seat = "#gameShell.game-active.Lobby > #playerList .player-summary";
    assert.equal(declaration(sideways, `${seat}:has(> button)`, "display"), "grid");
    assert.equal(declaration(sideways, `${seat}:has(> button)`, "grid-template-columns"), "minmax(0, 1fr) auto");
    assert.equal(declaration(sideways, `${seat} > button`, "grid-column"), "2");
    assert.equal(declaration(sideways, `${seat} > button`, "grid-row"), "1 / 3");
});

test("in a sideways round the waiting label ends above the seats", () => {
    const shell = "#gameShell.game-active:not(.Lobby):not(.GameFinished)";
    const waiting = `${shell}:has(> #waitingPlayers:not([hidden]))`;
    const top = declaration(sideways, `${shell} > #waitingPlayers`, "top").match(/\+ (\d+)px\)$/)[1];
    const label = blocks(css, "\n#waitingPlayers");
    const height = label.match(/font-size: ([\d.]+)rem/)[1] * 16 * label.match(/line-height: ([\d.]+)/)[1];
    const seats = parseFloat(declaration(sideways, `${waiting} > #playerList`, "padding-top"));
    assert.ok(Number(top) + height <= seats, `${top} + ${height} <= ${seats}`);
    // Name, card count and turn pill need 36px, and 2px of padding is left under the seats.
    const row = parseFloat(declaration(sideways, waiting, "grid-template-rows"));
    assert.ok(row - seats - 2 >= 36, `${row}px row`);
});

test("the unlock badge follows the name of a locked item, and the cross stays in the button's padding", () => {
    const badge = blocks(css, ".card-style-option__unlock,\n.card-foil-option__unlock");
    assert.match(badge, /display: block;/);
    assert.doesNotMatch(badge, /position:|transform:/);
    const cross = blocks(css, ".card-style-option.is-locked .card-style-option__select::after,\n.card-foil-option.is-locked .card-foil-option__select::after");
    const padding = blocks(css, ".card-style-list .card-foil-option__select,\n.card-style-list .card-style-option__select")
        .match(/padding: \d+px (\d+)px/)[1];
    // A bold × is about 0.6 of its font size wide.
    const width = cross.match(/font-size: ([\d.]+)rem/)[1] * 16 * .6;
    assert.ok(Number(cross.match(/right: (\d+)px/)[1]) + width <= Number(padding));
});

test("an empty lobby seat is readable in every theme", () => {
    const seat = blocks(css, "#gameShell.game-active.Lobby > #playerList .lobby-empty-seat");
    assert.match(seat, /color: var\(--muted\);/);
    assert.match(seat, /border: 1px dashed/);
    assert.doesNotMatch(seat, /opacity/);
    let checked = 0;
    for (const [, body] of themeCss.matchAll(/\{([^{}]*)\}/g)) {
        const muted = body.match(/--muted:\s*(#\w+)/), surface = body.match(/--surface-soft:\s*(#\w+)/);
        if (!muted || !surface) { continue; }
        checked++;
        assert.ok(contrast(hex(muted[1]), hex(surface[1])) >= 4.5, body.trim().slice(0, 80));
    }
    assert.ok(checked >= 20, `${checked} themes`);
});
