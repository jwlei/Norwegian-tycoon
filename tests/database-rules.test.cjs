const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const rules = JSON.parse(fs.readFileSync(path.join(root, "database.rules.json"), "utf8")).rules;
const scripts = fs.readdirSync(path.join(root, "js")).filter(file => file.endsWith(".js"))
    .map(file => fs.readFileSync(path.join(root, "js", file), "utf8")).join("\n");

function databaseRoots() {
    const constants = Object.fromEntries(Array.from(scripts.matchAll(/const (\w+_PATH) = "([^"]+)";/g),
        ([, name, value]) => [name, value]));
    const roots = new Set();
    for (const [, reference] of scripts.matchAll(/\.ref\(\s*[`"']([^`"']*)/g)) {
        const first = reference.split("/")[0].replace(/^\$\{(\w+)\}$/, (match, name) => constants[name] ?? match);
        if (first && !first.startsWith(".info")) { roots.add(first); }
    }
    for (const [, name] of scripts.matchAll(/\.ref\((\w+_PATH)\)/g)) { roots.add(constants[name]); }
    return roots;
}

test("every database root used by the game has explicit rules and everything else is denied", () => {
    assert.equal(rules[".read"], false);
    assert.equal(rules[".write"], false);
    const roots = databaseRoots();
    assert.deepEqual([...roots].sort(),
        ["boms_1", "boms_emotes", "boms_public", "playerAppearance", "playerEmotes", "playerIds", "playerNames", "playerStats"]);
    for (const name of roots) { assert.ok(rules[name], `${name} has rules`); }
});

test("every readable or writable location requires a signed-in user", () => {
    const visit = (node, location) => {
        for (const [key, value] of Object.entries(node)) {
            if ((key == ".read" || key == ".write") && value !== false) {
                assert.match(value, /^auth != null\b/, `${location}/${key}`);
            } else if (value && typeof value == "object" && !Array.isArray(value)) {
                visit(value, `${location}/${key}`);
            }
        }
    };
    visit(rules, "");
});

test("emotes accept only the fixed set, and the server enforces the gap between them", () => {
    const seat = rules.boms_emotes.$gameId.$seat;
    assert.match(seat[".write"], /now >= data\.child\('t'\)\.val\(\) \+ 2500/);
    const allowed = /\^\((.+)\)\$/.exec(seat.e[".validate"])[1].split("|").sort();
    const used = Array.from(scripts.matchAll(/\{ id: "(\w+)", emoji:/g), match => match[1]).sort();
    assert.deepEqual(allowed, used);
    assert.equal(seat.$other[".validate"], false);
});

test("the leaderboard query is indexed", () => {
    assert.match(scripts, /orderByChild\("lastActiveAt"\)/);
    assert.deepEqual(rules.playerStats[".indexOn"], ["lastActiveAt"]);
});

test("the public listing accepts exactly the fields the game writes, including the custom rule count", () => {
    const listing = rules.boms_public.$gameId;
    const engine = fs.readFileSync(path.join(root, "js", "engine.js"), "utf8");
    const written = engine.slice(engine.indexOf("listingRef.set({"), engine.indexOf("}).catch", engine.indexOf("listingRef.set({")));
    for (const field of ["id", "host", "players", "bots", "turnSeconds", "waiting", "customRules", "ts"]) {
        assert.ok(written.includes(field), `${field} is written`);
        assert.ok(listing[field], `${field} is validated`);
    }
    assert.match(listing.customRules[".validate"], /isNumber\(\) && newData\.val\(\) >= 1/);
    assert.deepEqual(listing.$other, { ".validate": false });
});

test("a stored counter cannot be removed to start again from zero, and clearing an emote waits like sending one", () => {
    const record = rules.playerStats.$playerKey;
    for (const counter of ["presidentWins", "roundsPlayed", "bomsCount"]) {
        assert.match(record[counter][".validate"], /newData\.val\(\) >= data\.val\(\)/, `${counter} only grows`);
        assert.ok(record[".write"].includes(
            `(newData.child('${counter}').exists() || !data.child('${counter}').exists())`), `${counter} cannot be removed`);
    }
    assert.match(record[".write"], /newData\.exists\(\)/, "The record itself cannot be deleted");
    const seat = rules.boms_emotes.$gameId.$seat[".write"];
    assert.equal(seat.includes("!newData.exists()"), false, "A delete is not a way around the gap between emotes");
});
