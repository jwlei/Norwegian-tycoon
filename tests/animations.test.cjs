const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function load(globals = {}) {
    const context = vm.createContext({
        console, getCookie: () => null, getPlayerKey: () => "owner-key",
        localStorage: { getItem: () => null }, setTimeout: () => 0, ...globals
    });
    for (const file of ["card-art.js", "cards.js", "player.js", "bot.js", "presence.js", "game.js", "layout.js", "layout-animations.js", "layout-table.js", "layout-hand.js", "engine.js", "bot-turn.js"]) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "js", file), "utf8"), context);
    }
    return context;
}

test("appending plays keeps each existing play's centering, fan and landing geometry unchanged", () => {
    const snapshot = style => JSON.parse(JSON.stringify(style));
    const element = () => ({
        dataset: {}, children: [], style: { opacity: "", setProperty(key, value) { this[key] = value; } },
        setAttribute() {},
        appendChild(child) { child.parentElement = this; this.children.push(child); },
        querySelectorAll(selector) {
            return this.children.flatMap(child => [
                ...(selector === ".table-play__card" && child.className?.includes("table-play__card") ? [child] : []),
                ...child.querySelectorAll(selector)
            ]);
        }
    });
    for (const compact of [false, true]) {
        const board = element();
        board.getBoundingClientRect = () => ({ width: compact ? 560 : 1000, height: compact ? 300 : 800 });
        const context = load({
            document: { getElementById: () => board, createElement: element },
            window: { matchMedia: () => ({ matches: compact }) }
        });
        vm.runInContext(`
            GameLayout.createCardImage = () => document.createElement("img");
            GameLayout.styleForPlayer = () => "normal";
            GameLayout.foilForPlayer = () => "none";
            getRepeatedSinglePlay = () => null;
            var game = {id:"test",round:1,shuffleStartedAt:123,players:[{name:"Owner"}]};
            var single = new CardPile("Owner",new PresidentCard(1,7));
            single.motion = {x:.8,y:-.7,power:.6,spin:2};
            var piles = [single];
            var first = GameLayout.createTablePile(game,piles,new Set());
            document.getElementById("gameTable").appendChild(first.element);
        `, context);
        const firstPlay = board._tablePileView.plays[0].element;
        const firstStyle = snapshot(firstPlay.style);
        const firstCard = firstPlay.children[0];
        const firstCardStyle = snapshot(firstCard.style);
        vm.runInContext(`
            var group = new CardPile("Owner",...[1,2,3,4].map(suit=>new PresidentCard(suit,8)));
            piles.push(group);
            var appended = GameLayout.createTablePile(game,piles,new Set([first.element.children[0].dataset.playSignature]));
        `, context);
        assert.equal(board._tablePileView.plays[0].element, firstPlay);
        assert.deepEqual(snapshot(firstPlay.style), firstStyle);
        assert.deepEqual(snapshot(firstCard.style), firstCardStyle);
        assert.equal(firstPlay.style["--pile-fan-count"], "0");
        assert.equal(firstPlay.style["--pile-depth"], "2.5px");
        assert.equal(board._tablePileView.plays[1].element.style["--pile-fan-count"], "3");
        assert.equal(board._tablePileView.plays[1].element.style["--pile-depth"], "12.5px");
        vm.runInContext(`
            delete document.getElementById("gameTable")._tablePileView;
            GameLayout.createTablePile(game,piles,new Set());
        `, context);
        const rebuilt = board._tablePileView.plays[0].element;
        assert.deepEqual(snapshot(rebuilt.style), firstStyle, "A full redraw preserves the same per-play geometry");
        assert.deepEqual(snapshot(rebuilt.children[0].style), firstCardStyle);
    }
    const css = fs.readFileSync(path.join(__dirname, "..", "css", "theme.css"), "utf8");
    assert.match(css, /\.table-card-pile,\s*\.table-play\s*\{[^}]*--pile-fan-step:[^}]*--landing-space-y:/);
    assert.match(css, /\.table-play\s*\{[^}]*left: 50%;[^}]*top: 50%;[^}]*width: calc\([^;]*var\(--pile-fan-width\)[^}]*height: calc\([^;]*var\(--pile-depth\)[^}]*transform: translate\(-50%, -50%\)/);
});

test("card flights use the unrotated card size centred on a rotated card's bounds", () => {
    const context = load();
    context.card = {
        offsetWidth: 80,
        offsetHeight: 120,
        getBoundingClientRect: () => ({ left: 100, top: 100, width: 100, height: 136 })
    };
    const bounds = vm.runInContext("GameLayout.unrotatedCardBounds(card)", context);
    assert.deepEqual({ ...bounds }, { left: 110, top: 108, width: 80, height: 120 });
});

test("foil sampling predicts the idle reveal phase without changing running or paused clocks", () => {
    const running = { animationName: "foil-idle-color", currentTime: 1234, playState: "running" };
    const glareClock = { animationName: "foil-idle-glare", currentTime: 1234, playState: "running" };
    const paused = { animationName: "required-card-pulse", currentTime: 2500, playState: "paused" };
    const context = load({
        getComputedStyle: (element, pseudo) => ({
            opacity: pseudo === "::before" ? .7 * (.46 + running.currentTime / 100000) : .7 * .29,
            translate: pseudo === "::after" ? `${glareClock.currentTime / 1000}% -4px` : "none",
            width: "100px", height: "160px",
            backgroundPosition: "50% 50%, 0% 45%, 42% 45%, 50% 50%",
            getPropertyValue: name => name === "--foil-strength" ? ".7" :
                name === "--pointer-x" ? `${running.currentTime / 100}%` : "48%"
        })
    });
    context.element = { getAnimations: () => [running, glareClock, paused] };
    const sampled = vm.runInContext("GameLayout.foilState(element, 700)", context);
    assert.equal(sampled.pointerX, "19.34%");
    assert.ok(Math.abs(sampled.foilColor - .47934) < 1e-10);
    assert.ok(Math.abs(sampled.foilGlare - .29) < 1e-10);
    assert.equal(sampled.patternX, 42);
    assert.equal(sampled.patternY, 45);
    assert.ok(Math.abs(sampled.glareX - 1.934) < 1e-10, "Glare drift is sampled at the reveal phase");
    assert.equal(sampled.glareY, -2.5, "Pixel translations are converted to the glare layer's percentage");
    assert.equal(running.currentTime, 1234);
    assert.equal(glareClock.currentTime, 1234);
    assert.equal(paused.currentTime, 2500);
});

test("group foil sampling advances all clocks before any style reads and restores them even on errors", () => {
    const events = [], clocks = [];
    const elements = [0, 1, 2, 3].map(index => {
        let time = 1000 + index * 100;
        const animation = { animationName: "foil-idle-color", playState: "running" };
        Object.defineProperty(animation, "currentTime", {
            get: () => time,
            set(value) { events.push("seek"); time = value; }
        });
        clocks.push(animation);
        return { dataset: { foil: "rainbow" }, getAnimations() { events.push("animations"); return [animation]; } };
    });
    let fail = false;
    const context = load({
        elements,
        getComputedStyle(element) {
            events.push("style");
            assert.deepEqual(clocks.map(animation => animation.currentTime), [1700, 1800, 1900, 2000]);
            if (fail) { throw new Error("Cannot sample foil"); }
            return { opacity: ".3", backgroundPosition: "",
                getPropertyValue: name => name === "--foil-strength" ? "1" : "50%" };
        }
    });
    const samples = vm.runInContext("GameLayout.foilStates([...elements, null, {dataset:{foil:'none'}}], 700)", context);
    assert.deepEqual(events, [...Array(4).fill("animations"), ...Array(4).fill("seek"),
        ...Array(8).fill("style"), ...Array(4).fill("seek")]);
    assert.equal(samples.length, 6);
    assert.equal(samples[4], null);
    assert.equal(samples[5], null);
    assert.deepEqual(clocks.map(animation => animation.currentTime), [1000, 1100, 1200, 1300]);
    fail = true;
    assert.throws(() => vm.runInContext("GameLayout.foilStates(elements, 700)", context), /Cannot sample foil/);
    assert.deepEqual(clocks.map(animation => animation.currentTime), [1000, 1100, 1200, 1300]);
});

test("bot flicks vary landing, strength and tilt without consuming strategy randomness", () => {
    const context = load();
    const result = vm.runInContext(`
        var player = { name: "Bot", turn: 1, placement: 0, botSkill: "medium" };
        var cards = [1, 2, 3, 4].map(suit => new PresidentCard(suit, 7));
        var strategyCalls = 0;
        var chosenRandom;
        var strategyRandom = () => { strategyCalls++; return 0.5; };
        BotAI.observe = () => ({});
        BotAI.chooseMove = (view, skill, random) => { chosenRandom = random; return cards; };
        var played = [];
        var game = {
            status: "S", isTurnPaused: () => false,
            playCards: (actor, pile) => played.push(pile),
            passTurn: () => { throw new Error("Unexpected pass"); }
        };
        for (var sample of [0, 0.25, 0.5, 0.75, 0.999999]) {
            Math.random = () => sample;
            playBotTurn(game, player, strategyRandom);
        }
        ({
            motions: played.map(pile => pile.motion),
            restored: played.map(pile => PresidentCard.deserializePiles([pile.toRecord()])[0].motion),
            cardsUnchanged: played.every(pile => pile.length == 4 && pile.every((card, i) => card === cards[i])),
            strategyCalls, sameStrategyRandom: chosenRandom === strategyRandom
        });
    `, context);
    assert.equal(result.strategyCalls, 0);
    assert.equal(result.sameStrategyRandom, true);
    assert.equal(result.cardsUnchanged, true);
    assert.deepEqual(JSON.parse(JSON.stringify(result.restored)), JSON.parse(JSON.stringify(result.motions)));
    for (const key of ["x", "y", "power", "spin", "pitch", "yaw"]) {
        assert.ok(new Set(result.motions.map(motion => motion[key])).size > 2, `${key} must vary`);
    }
    for (const motion of result.motions) {
        assert.ok(Math.abs(motion.x) <= 0.8);
        assert.ok(Math.abs(motion.y) <= 0.64);
        assert.ok(motion.power >= 0.2 && motion.power <= 0.9);
        assert.ok(Math.abs(motion.spin) <= 16);
        assert.ok(Math.abs(motion.pitch) <= 15);
        assert.ok(Math.abs(motion.yaw) <= 16.4);
    }
});

test("normal play animation restores the original movement, easing and card stagger", () => {
    const animations = [];
    const flights = [];
    const layoutEvents = [];
    const element = () => ({
        src: "data:image/svg+xml,card",
        dataset: {},
        children: [],
        classList: { add() {} },
        style: { getPropertyValue: () => "0" },
        setAttribute() {},
        appendChild(child) { this.children.push(child); },
        cloneNode() { return element(); },
        animate(frames, timing) {
            animations.push({ frames, timing });
            return {};
        },
        getBoundingClientRect: () => ({ left: 200, top: 200, width: 80, height: 120 })
    });

    const targetImage = element();
    const context = load({
        window: { innerWidth: 1000, innerHeight: 800, matchMedia: () => ({ matches: false }) },
        document: { createElement: element, body: { appendChild(flight) {
            layoutEvents.push("write");
            flights.push(flight);
        } } }
    });
    context.target = {
        dataset: { cardStyle: "normal", foil: "galaxy" },
        style: { getPropertyValue: () => "0" },
        querySelector: () => targetImage,
        animate() {},
        getBoundingClientRect: () => {
            layoutEvents.push("read");
            return { left: 200, top: 200, width: 80, height: 120 };
        }
    };
    vm.runInContext(`
        var pile = new CardPile("Owner", ...[1,2,3,4].map(suit => new PresidentCard(suit, 7)));
        GameLayout.animatePlayedCards({ querySelector: () => target }, pile, {
            playerOrigins: new Map(),
            cardOrigins: new Map(pile.map(card => [card.suit + ":7",
                { left: 0, top: 0, width: 80, height: 120, rotation: 0 }]))
        });
    `, context);
    // Each card has a movement animation and a separate foil one, so custom properties cannot hold back its transform.
    assert.equal(animations.length, 8);
    const movements = animations.filter((animation, index) => index % 2 == 0);
    const foils = animations.filter((animation, index) => index % 2 == 1);
    foils.forEach((foil, index) => {
        assert.equal(foil.frames[0].transform, undefined);
        assert.ok("--foil-pattern-x" in foil.frames[0]);
        assert.deepEqual(foil.timing, movements[index].timing);
    });
    assert.deepEqual(layoutEvents, [...Array(4).fill("read"), ...Array(4).fill("write")]);
    assert.equal(flights.length, 4);
    flights.forEach(flight => {
        assert.match(flight.className, /card-preview--normal/);
        assert.equal(flight.dataset.foil, "galaxy");
        assert.equal(flight.children.length, 1);
    });
    for (const [index, { frames, timing }] of movements.entries()) {
        assert.equal(timing.duration, 520);
        assert.equal(timing.delay, index * 55);
        assert.equal(timing.easing, "cubic-bezier(.22,.8,.25,1)");
        assert.equal(timing.fill, "both");
        assert.match(frames[0].transform, /translate\(0, 0\) rotate\(-?[\d.]+deg\)/);
        assert.match(frames[1].transform, /translate\(130px, 130px\)/);
        assert.equal(frames[1].offset, 0.68);
        assert.match(frames[2].transform, /translate\(200px, 200px\)/);
    }
});

test("depth flights render rotation internally, preserve foil rendering, and release renderer state", () => {
    const flights = [], animations = [], followers = [];
    let fullPoseCalls = 0, orientationCalls = 0;
    const states = new Map();
    const poseAtProgress = progress => ({
        pitch: progress === 1 ? 0 : 12 * (1 - progress) + Math.sin(progress * Math.PI) * 2,
        yaw: progress === 1 ? 0 : -10 * (1 - progress), roll: 15 * progress
    });
    const depth = {
        states,
        attach(element) { states.set(element, {}); },
        landingMotion() {
            return {
                positionAtProgress: progress => ({ x: 200 * progress, y: 200 * progress }),
                poseAtProgress(progress) { fullPoseCalls++; return poseAtProgress(progress); },
                orientationAtProgress(progress) { orientationCalls++; return poseAtProgress(progress); }
            };
        },
        update(element, pose) { states.get(element).pose = pose; },
        follow(element, animation, poseAtProgress) { followers.push(poseAtProgress); },
        detach(element) { states.delete(element); }
    };
    const element = () => ({
        dataset: {}, style: {}, setAttribute() {}, appendChild() {},
        cloneNode: () => element(), remove() { this.removed = true; },
        animate(frames, timing) {
            const animation = { frames, timing };
            animations.push(animation);
            return animation;
        }
    });
    const target = {
        dataset: { cardStyle: "normal", foil: "rainbow" },
        style: { getPropertyValue: () => "15" }, animate() {}, querySelector: element,
        getBoundingClientRect: () => ({ left: 200, top: 200, width: 80, height: 120 })
    };
    const context = load({
        CardDepth: depth, LandingGeometry: { CONTACT: .64 }, target,
        window: { innerWidth: 1000, innerHeight: 800, matchMedia: () => ({ matches: false }) },
        document: { createElement: element, body: { appendChild: flight => flights.push(flight) } }
    });
    vm.runInContext(`
        GameLayout.foilStates = (elements, advance) => {
            if (advance !== 520) { throw new Error("Predict the foil at the reveal time"); }
            return elements.map(() => ({ pointerX:"54%", pointerY:"52%", patternX:53.2,patternY:51.6,glareX:2.4,glareY:-1.2,foilColor:.49,foilGlare:.32 }));
        };
        var pile = new CardPile("Owner", new PresidentCard(1,7));
        pile.motion = {x:0,y:0,power:1,spin:10,pitch:12,yaw:-10};
        GameLayout.animatePlayedCards({querySelector:()=>target}, pile, {
            playerOrigins:new Map(), cardOrigins:new Map([["1:7",{
                left:0,top:500,width:120,height:180,rotation:0,pitch:12,yaw:-10,
                pointerX:"0%",pointerY:"0%",patternX:44,patternY:45,glareX:-1,glareY:.5,foilColor:.57,foilGlare:.28
            }]])
        });
    `, context);
    assert.equal(states.size, 1);
    assert.equal(fullPoseCalls, 0, "Preparing foil keyframes must not run the full height solver");
    assert.equal(orientationCalls, 18, "Keep 17 held foil samples and the exact reveal orientation");
    assert.equal(flights[0].dataset.foil, "rainbow");
    assert.equal(animations[0].frames.length, 81, "The card itself still moves through every sample");
    for (const frame of animations[0].frames) {
        assert.doesNotMatch(frame.transform, /rotate|perspective/);
        assert.match(frame.transform, /scale/);
        assert.equal(Object.keys(frame).some(key => key.startsWith("--")), false,
            "Custom properties in the movement animation would keep its transform off the compositor");
    }
    const foilFrames = animations[1].frames;
    assert.equal(foilFrames.length, 17);
    assert.deepEqual(animations[1].timing, animations[0].timing);
    for (const frame of foilFrames) { assert.equal(frame.easing, "step-end"); }
    assert.equal(foilFrames[0].offset, 0);
    assert.equal(foilFrames.at(-1).offset, 1);
    assert.equal(foilFrames[0]["--pointer-x"], "0%");
    assert.equal(foilFrames[0]["--pointer-y"], "0%");
    assert.equal(foilFrames[0]["--foil-color-opacity"], .57);
    assert.equal(foilFrames[0]["--foil-glare-opacity"], .28);
    assert.equal(foilFrames[0]["--foil-pattern-x"], "44%");
    assert.equal(foilFrames[0]["--foil-pattern-y"], "45%");
    assert.equal(foilFrames.at(-1)["--pointer-x"], "54%");
    assert.equal(foilFrames.at(-1)["--pointer-y"], "52%");
    assert.equal(foilFrames.at(-1)["--foil-color-opacity"], .49);
    assert.equal(foilFrames.at(-1)["--foil-glare-opacity"], .32);
    assert.equal(foilFrames.at(-1)["--foil-pattern-x"], "53.2%");
    assert.equal(foilFrames.at(-1)["--foil-pattern-y"], "51.6%");
    assert.equal(foilFrames[0]["--foil-glare-x"], "-1%");
    assert.equal(foilFrames[0]["--foil-glare-y"], "0.5%");
    assert.equal(foilFrames.at(-1)["--foil-glare-x"], "2.4%");
    assert.equal(foilFrames.at(-1)["--foil-glare-y"], "-1.2%");
    for (const frame of foilFrames) {
        const progress = frame.offset, blend = progress * progress * (3 - 2 * progress);
        const expectedY = (poseAtProgress(progress).pitch - 12) * 2.5 + (52 + 12 * 2.5) * blend;
        assert.ok(Math.abs(parseFloat(frame["--pointer-y"]) - expectedY) < 1e-10,
            "Foil light follows the same tilt and settling pose as the card face");
    }
    assert.equal(animations[0].timing.duration, 520);
    assert.equal(followers[0](0).pitch, 12);
    assert.equal(followers[0](0).yaw, -10);
    assert.equal(followers[0](1).pitch, 0);
    assert.equal(followers[0](1).yaw, 0);
    assert.equal(followers[0](1).roll, 15);
    animations[0].oncancel();
    assert.equal(states.size, 0);
    assert.equal(flights[0].removed, true);
});

test("throw metadata survives both pile deserializers and clamps finite motion values", () => {
    const context = load();
    const result = vm.runInContext(`
        var pile = new CardPile("Owner", new PresidentCard(1, 7));
        pile.motion = { x: 2, y: -2, power: 3, spin: 40, pitch: -40, yaw: 40 };
        var record = JSON.parse(JSON.stringify(pile));
        var restored = PresidentCard.deserializePiles([record])[0];
        var lastPlay = new CardPile("").fromRecord(record);
        ({ record, restored, lastPlay });
    `, context);
    const expected = { x: 1, y: -1, power: 1, spin: 20, pitch: -18, yaw: 18 };
    assert.deepEqual({ ...result.record.motion }, expected);
    assert.deepEqual({ ...result.restored.motion }, expected);
    assert.deepEqual({ ...result.lastPlay.motion }, expected);
    assert.equal(result.restored[0].rank, 7);
    assert.equal(result.lastPlay[0].suit, 1);
    for (const value of [NaN, Infinity, "1", undefined]) {
        context.bad = value;
        assert.throws(() => vm.runInContext(
            "CardPile.normalizeMotion({x:bad,y:0,power:0,spin:0,pitch:0,yaw:0})", context), /Ugyldig bevegelse/);
    }
    assert.equal(vm.runInContext('new CardPile("").fromRecord({nick:"Legacy",verdiBoms:7}).motion', context), undefined);
});

test("hard throws fan out further and clients in the same board-size class share landing jitter", () => {
    const context = load();
    const result = vm.runInContext(`
        var game = {shuffleStartedAt:123,players:[{name:"Owner"},{name:"Other"}]};
        var pile = new CardPile("Owner", ...[1,2,3,4].map(suit=>new PresidentCard(suit,7)));
        pile.motion = {x:0,y:0,power:0,spin:0,pitch:0,yaw:0};
        var gentle = pile.map((card,index)=>GameLayout.pileCardJitter(game,pile,card,index,index));
        pile.motion.power = 1;
        var hard = pile.map((card,index)=>GameLayout.pileCardJitter(game,pile,card,index,index));
        var remote = PresidentCard.deserializePiles([JSON.parse(JSON.stringify(pile))])[0];
        var repeated = remote.map((card,index)=>GameLayout.pileCardJitter(game,remote,card,index,index));
        ({gentle,hard,repeated});
    `, context);
    assert.ok(result.hard[3].x - result.hard[0].x >= result.gentle[3].x - result.gentle[0].x + 24);
    assert.ok(result.hard[3].angle - result.hard[0].angle > result.gentle[3].angle - result.gentle[0].angle);
    assert.deepEqual(JSON.parse(JSON.stringify(result.hard)), JSON.parse(JSON.stringify(result.repeated)));
});

test("final angles lean with a sideways throw, vary, and stay inside the board's limit", () => {
    const context = load();
    const result = vm.runInContext(`
        var game = {shuffleStartedAt:123,players:[{name:"Owner"},{name:"Other"}]};
        var samples = [];
        for (var rank = 1; rank <= 13; rank++) {
            for (var name of ["Owner", "Other"]) {
                for (var [x, spin] of [[-.6,-8],[.6,8],[-1,-20],[1,20]]) {
                    var pile = new CardPile(name, new PresidentCard(1,rank));
                    pile.motion = {x,y:-.2,power:.8,spin,pitch:0,yaw:0};
                    samples.push({ sign: Math.sign(x),
                        desktop: GameLayout.pileCardJitter(game,pile,pile[0],rank,0,false),
                        mobile: GameLayout.pileCardJitter(game,pile,pile[0],rank,0,true) });
                }
            }
        }
        samples;
    `, context);
    for (const { sign, desktop, mobile } of result) {
        assert.ok(desktop.angle * sign > 0, "A left throw rests counter-clockwise and a right throw clockwise");
        assert.ok(Math.abs(desktop.angle) <= 42);
        assert.ok(Math.abs(mobile.angle) <= 52);
        assert.equal(mobile.y, desktop.y);
    }
    assert.ok(result.some(({ mobile }) => Math.abs(mobile.angle) > 42), "Small boards use their wider limit");
    assert.ok(new Set(result.map(({ sign, desktop }) => desktop.angle * sign)).size > 15, "The same throw lands at different angles");
});

test("plays fan out up to 1.3 times as wide, varying from play to play and surviving redraws", () => {
    const context = load();
    const groups = vm.runInContext(`
        var groups = [];
        for (var smallScreen of [false, true]) {
            for (var deal = 1; deal < 200; deal++) {
                var game = {shuffleStartedAt:deal,players:[{name:"Owner"}]};
                var pile = new CardPile("Owner", ...[1,2,3,4].map(suit=>new PresidentCard(suit,7)));
                pile.motion = {x:0,y:0,power:1,spin:0,pitch:0,yaw:0};
                var sample = play => play.map((card,i) => GameLayout.pileCardJitter(game,play,card,8+i,i,smallScreen));
                groups.push({ smallScreen, cards: sample(pile), repeated: sample(PresidentCard.deserializePiles([JSON.parse(JSON.stringify(pile))])[0]) });
            }
        }
        groups;
    `, context);
    const ratios = groups.map(({ smallScreen, cards, repeated }) => {
        assert.deepEqual(JSON.parse(JSON.stringify(cards)), JSON.parse(JSON.stringify(repeated)));
        const step = smallScreen ? 38 : 48;
        const placed = cards.map((card, index) => index * step + card.x);
        const width = Math.max(...placed) - Math.min(...placed), today = 3 * (step + 8), scatter = 6 * 1.3 + 2;
        assert.ok(width <= today * 1.3 + scatter, `A fan ${width}px wide against ${today}px`);
        assert.ok(width >= today - scatter, `A fan ${width}px wide against ${today}px`);
        return width / today;
    });
    assert.ok(Math.max(...ratios) > 1.2 && Math.min(...ratios) < 1.1, "Some plays use the full margin and some almost none");
});

test("pairs, triples and quads keep their fan inside a lower limit instead of piling up against it", () => {
    const context = load();
    const plays = vm.runInContext(`
        var plays = [];
        for (var smallScreen of [false, true]) {
            for (var count of [2,3,4]) {
                for (var deal = 1; deal <= 40; deal++) {
                    for (var [x, spin] of [[-1,-20],[1,20],[-1,-8],[1,8],[-.5,-5]]) {
                        var game = {shuffleStartedAt:deal,players:[{name:"Owner"},{name:"Other"}]};
                        var pile = new CardPile("Owner", ...[1,2,3,4].slice(0,count).map(suit=>new PresidentCard(suit,7)));
                        pile.motion = {x,y:-.2,power:1,spin,pitch:0,yaw:0};
                        plays.push({ smallScreen, sign: Math.sign(x), angles: pile.map((card,i)=>GameLayout.pileCardJitter(game,pile,card,8+i,i,smallScreen).angle) });
                    }
                }
            }
        }
        plays;
    `, context);
    for (const { smallScreen, sign, angles } of plays) {
        const limit = smallScreen ? 46 : 36;
        assert.ok(angles.every(angle => Math.abs(angle) <= limit), `Angles ${angles} pass ${limit}`);
        const leaning = angles.reduce((sum, angle) => sum + angle, 0) / angles.length;
        assert.ok(leaning * sign > 0, "The play as a whole still leans with the throw");
        // Neighbours stay fanned: 10 degrees apart at full power, give or take 7 of per-card splay.
        angles.slice(1).forEach((angle, index) => assert.ok(angle - angles[index] >= 3 - 1e-9, `Angles ${angles} pile up`));
    }
});

test("a throw sent past the landing limit lands turned further, by a varying amount", () => {
    const context = load();
    const extras = vm.runInContext(`
        var game = {shuffleStartedAt:123,players:[{name:"Owner"}]};
        var extras = [];
        for (var rank = 1; rank <= 13; rank++) {
            var pile = new CardPile("Owner", new PresidentCard(1,rank));
            // Both lean fully left, but only the second was aimed past the limit.
            pile.motion = {x:-.6,y:-.2,power:1,spin:-8,pitch:0,yaw:0};
            var inside = GameLayout.pileCardJitter(game,pile,pile[0],rank,0,true).angle;
            pile.motion = {x:-1,y:-.2,power:1,spin:-8,pitch:0,yaw:0};
            extras.push(GameLayout.pileCardJitter(game,pile,pile[0],rank,0,true).angle - inside);
        }
        extras;
    `, context);
    assert.ok(new Set(extras.map(value => value.toFixed(1))).size > 1, "The extra turn varies");
    extras.forEach(value => assert.ok(value <= 0 && value >= -10, `A left throw turns further counter-clockwise, not ${value}`));
    assert.ok(extras.some(value => value < -3), "The extra turn is visible");
});

test("only a throw sent sideways past the landing limit swings", () => {
    const context = load();
    const swing = (x, spin) => {
        context.motion = { x, y: -.3, power: 1, spin, pitch: 0, yaw: 0 };
        return vm.runInContext("GameLayout.throwSwing(motion)", context);
    };
    assert.equal(swing(-1, -12), 1, "Hard left, past the limit");
    assert.equal(swing(1, 12), 1, "Hard right, past the limit");
    assert.equal(swing(0, 0), 0, "Straight up");
    assert.equal(swing(-.6, -1), 0, "A straight flick from a card at the left of the hand");
    assert.equal(swing(-1, -2), 0, "Released far out, with hardly any sideways speed");
    assert.equal(swing(-.6, -12), 0, "Hard left, but it fits inside the limit");
    assert.equal(swing(-1, 12), 0, "Released far left and thrown back to the right");
    assert.ok(swing(-.85, -7) > 0 && swing(-.85, -7) < 1, "It grows in rather than switching on");
    assert.equal(vm.runInContext("GameLayout.throwSwing(undefined)", context), 0, "A play without motion");
});

test("other players' cards leave their block at a phone's proportions, and flights say where they came from", () => {
    const calls = [];
    const element = () => ({
        dataset: {}, style: {}, setAttribute() {}, appendChild() {}, cloneNode: () => element(), remove() {},
        animate: () => ({})
    });
    const target = {
        dataset: { cardStyle: "normal", foil: "none" }, style: { getPropertyValue: () => "15" }, animate() {},
        querySelector: element, offsetWidth: 127, offsetHeight: 190,
        getBoundingClientRect: () => ({ left: 200, top: 200, width: 127, height: 190 })
    };
    const flights = [];
    const context = load({
        target, LandingGeometry: { CONTACT: .64 },
        CardDepth: {
            states: new Map(), attach(flight) { this.states.set(flight, {}); }, update() {}, follow() {}, detach() {},
            landingMotion: (flight, card, start, power, { lean, swing, fromSeat }) => {
                calls.push({ start, power, lean, swing, fromSeat });
                return null;
            }
        },
        window: { innerWidth: 1000, innerHeight: 800, matchMedia: () => ({ matches: false }) },
        document: { createElement: element, body: { appendChild: flight => flights.push(flight) } }
    });
    vm.runInContext(`
        GameLayout.foilStates = elements => elements.map(() => null);
        var play = (name, origins, motion) => {
            var pile = new CardPile(name, new PresidentCard(1,7));
            pile.motion = motion;
            GameLayout.animatePlayedCards({querySelector:()=>target}, pile, origins);
        };
        var motion = {x:-.5,y:0,power:.8,spin:-6,pitch:0,yaw:0};
        play("Other", { cardOrigins:new Map(), playerOrigins:new Map([["Other",{left:470,top:60,width:238,height:64}]]) }, motion);
        play("Owner", { playerOrigins:new Map(), cardOrigins:new Map([["1:7",{left:0,top:500,width:100,height:150,rotation:0}]]) }, motion);
        var phone = GameLayout.seatThrowOrigin({left:100,top:56,width:92,height:60}, 99);
        var neutral = GameLayout.throwLean(undefined);
    `, context);
    assert.equal(calls[0].fromSeat, true);
    assert.equal(calls[1].fromSeat, false);
    assert.equal(calls[1].lean, -.85);
    assert.equal(calls[1].swing, 0, "This throw fits inside the landing limit");
    assert.equal(calls[0].power, .8);
    const centre = 470 + 238 / 2;
    assert.ok(Math.abs(parseFloat(flights[0].style.left) + 127 / 2 - centre) < 1e-6, "The flight is centred on the block");
    assert.equal(vm.runInContext("neutral", context), 0);
    assert.deepEqual({ ...vm.runInContext("phone", context) }, { left: 100, top: 56, width: 92, height: 60 }, "Phones keep their start");
    const desktop = vm.runInContext("GameLayout.seatThrowOrigin({left:470,top:60,width:238,height:64}, 127)", context);
    assert.ok(Math.abs(desktop.width / 127 - 92 / 99) < .01, "The same scale as a phone rather than 1.9 times the card");
    assert.equal(desktop.left + desktop.width / 2, centre);
});

test("played flights retain source tilt, scale and foil position and settle level before cleanup", () => {
    const flights = [];
    const animations = [];
    const element = () => ({
        dataset: {}, style: {}, children: [], setAttribute() {},
        appendChild(child) { this.children.push(child); },
        cloneNode() { return element(); },
        remove() { this.removed = true; },
        animate(frames, timing) {
            const animation = {};
            animations.push({ frames, timing, animation });
            return animation;
        }
    });
    const target = {
        offsetWidth: 80, offsetHeight: 120, style: { getPropertyValue: () => "15" },
        dataset: { cardStyle: "normal", foil: "rainbow" }, animate() {},
        querySelector: () => element(),
        getBoundingClientRect: () => ({ left: 200, top: 200, width: 100, height: 140 })
    };
    const context = load({
        window: { innerWidth: 1000, innerHeight: 800, matchMedia: () => ({ matches: false }) },
        document: { createElement: element, body: { appendChild: flight => flights.push(flight) } }
    });
    Object.assign(context, { target, completed: 0 });
    vm.runInContext(`
        var pile = new CardPile("Owner",new PresidentCard(1,7));
        pile.motion = {x:.5,y:-.5,power:1,spin:10,pitch:12,yaw:-10};
        GameLayout.animatePlayedCards({querySelector:()=>target},pile,{
            playerOrigins:new Map(),cardOrigins:new Map([["1:7",{
                left:0,top:500,width:120,height:180,rotation:0,pitch:12,yaw:-10,
                pointerX:"25%",pointerY:"20%",foilColor:.51,foilGlare:.28
            }]])
        },()=>completed++);
    `, context);
    const { frames, animation } = animations[0];
    const foilFrames = animations[1].frames;
    assert.match(frames[0].transform, /rotateX\(12deg\) rotateY\(-10deg\) rotate\(0deg\) scale\(1.5\)/);
    assert.equal(foilFrames[0]["--pointer-x"], "25%");
    assert.equal(foilFrames[0]["--pointer-y"], "20%");
    assert.equal(foilFrames[0]["--foil-color-opacity"], .51);
    assert.equal(foilFrames[0]["--foil-glare-opacity"], .28);
    assert.match(frames[1].transform, /rotateX\(8\.2deg\) rotateY\(-5\.5deg\)/);
    assert.equal(foilFrames[1]["--pointer-x"], "36.25%");
    assert.equal(foilFrames[1].offset, .68);
    assert.match(frames[2].transform, /rotateX\(0deg\) rotateY\(0deg\) rotate\(15deg\) scale\(1\)/);
    assert.equal(foilFrames[2]["--pointer-x"], "50%");
    assert.equal(foilFrames[2]["--pointer-y"], "50%");
    assert.equal(foilFrames[2]["--foil-color-opacity"], .48);
    assert.equal(foilFrames[2]["--foil-glare-opacity"], .3);
    assert.equal(target.style.opacity, "0");
    animation.onfinish();
    animation.oncancel();
    assert.equal(target.style.opacity, "");
    assert.equal(flights[0].removed, true);
    assert.equal(context.completed, 1);
});

test("multi-card flights stay visible until the entire refreshed play can be revealed", () => {
    for (const count of [2, 3, 4]) {
        const animations = [];
        const flights = [];
        const element = () => ({
            dataset: {}, style: {}, setAttribute() {},
            appendChild() {}, cloneNode: () => element(),
            remove() { this.removed = true; },
            animate() { const animation = {}; animations.push(animation); return animation; }
        });
        const targets = Array.from({ length: count }, () => ({
            dataset: {}, style: { getPropertyValue: () => "0" }, animate() {},
            querySelector: element,
            getBoundingClientRect: () => ({ left: 200, top: 200, width: 80, height: 120 })
        }));
        const context = load({
            window: { innerWidth: 1000, innerHeight: 800, matchMedia: () => ({ matches: false }) },
            document: { createElement: element, body: { appendChild: flight => flights.push(flight) } },
            targets, count, completed: 0
        });
        vm.runInContext(`
            var pile = new CardPile("Owner", ...Array.from({length:count},(_,i)=>new PresidentCard(i+1,7)));
            var currentTargets = targets;
            var refreshed = targets.map(() => ({style:{opacity:"0"}}));
            GameLayout.animatePlayedCards({
                querySelector: selector => currentTargets[Number(selector.match(/"(\\d+)/)[1])-1]
            }, pile, null, () => {
                refreshed.forEach(card => card.style.opacity = "");
                completed++;
            });
            currentTargets = refreshed;
        `, context);
        for (let index = 0; index < count - 1; index++) {
            animations[index].onfinish();
            animations[index].oncancel();
            assert.ok(flights.every(flight => !flight.removed));
            assert.equal(context.completed, 0);
        }
        animations[count - 1].onfinish();
        assert.ok(flights.every(flight => flight.removed));
        assert.equal(context.completed, 1);
        assert.equal(vm.runInContext('refreshed.every(card => card.style.opacity == "")', context), true);
    }
});

test("clear animation scheduling includes the original duration and every card's stagger", () => {
    const context = load();
    assert.equal(vm.runInContext("discardAnimationMs(1)", context), 720);
    assert.equal(vm.runInContext("discardAnimationMs(52)", context), 1332);
    assert.equal(vm.runInContext(`clearAnimationStartsAt({
        until: 2000, clearedPiles: [{ nick: "Owner", 0: {}, 1: {}, 2: {}, 3: {} }]
    })`, context), 1244);
});

test("discard animation restores the original easing and scales duration and stagger together", () => {
    for (const [speed, factor] of [["fast", 0.5], ["normal", 1], ["slow", 1.5]]) {
        const timings = [];
        const layoutEvents = [];
        const context = load({
            getCookie: () => speed,
            window: { innerHeight: 800, matchMedia: () => ({ matches: false }) },
            document: { body: { appendChild() { layoutEvents.push("write"); } } }
        });
        context.table = {
            querySelectorAll: () => Array.from({ length: 4 }, () => ({
                style: { getPropertyValue: () => "0" },
                getBoundingClientRect: () => {
                    layoutEvents.push("read");
                    return { left: 100, top: 100, width: 80, height: 120 };
                },
                cloneNode: () => ({
                    style: {}, setAttribute() {}, classList: { add() {}, remove() {} },
                    animate(frames, timing) { timings.push(timing); return {}; }
                })
            }))
        };
        vm.runInContext("GameLayout.animateDiscardedCards(table)", context);
        assert.equal(timings.length, 4);
        assert.deepEqual(layoutEvents, [...Array(4).fill("read"), ...Array(4).fill("write")]);
        timings.forEach((timing, index) => {
            assert.equal(timing.duration, 720 * factor);
            assert.equal(timing.delay, index * 12 * factor);
            assert.equal(timing.easing, "cubic-bezier(.45,0,.8,.4)");
        });
    }
});

test("hand reflow measures all remaining cards before starting any animation", () => {
    const events = [];
    const cards = ["1:7", "2:7"].map(cardKey => ({
        dataset: { cardKey },
        getBoundingClientRect() {
            events.push("read");
            return { left: 10, top: 20 };
        },
        animate(frames, timing) {
            events.push("animate");
            assert.equal(frames[0].translate, "20px 20px");
            assert.equal(frames[1].translate, "0px 0px");
            assert.equal(timing.duration, 320);
            assert.equal(timing.easing, "cubic-bezier(0.2, 0.8, 0.2, 1)");
        }
    }));
    const context = load({
        window: { matchMedia: () => ({ matches: false }) },
        hand: { querySelectorAll: () => cards },
        previous: new Map(["1:7", "2:7", "3:7"].map(key => [key, { left: 30, top: 40 }]))
    });
    vm.runInContext("GameLayout.animateHandReflow(hand, previous)", context);
    assert.deepEqual(events, ["read", "read", "animate", "animate"]);
});

test("discarded foil previews retain their clipped card layer and are removed after flight", () => {
    let animation;
    const flight = {
        className: "table-play__card card-preview card-preview--normal",
        dataset: { foil: "galaxy" },
        style: {},
        classList: { add(name) { this[name] = true; }, remove(name) { this[name] = false; } },
        setAttribute() {},
        animate() { animation = {}; return animation; },
        remove() { this.removed = true; }
    };
    const card = {
        style: { getPropertyValue: () => "0", set opacity(value) { this.opacityValue = value; } },
        getBoundingClientRect: () => ({ left: 100, top: 100, width: 80, height: 120 }),
        cloneNode() { return flight; }
    };
    const context = load({
        window: { innerHeight: 800, matchMedia: () => ({ matches: false }) },
        document: { body: { appendChild() {} } },
        requestAnimationFrame(callback) { callback(); }
    });
    context.table = { querySelectorAll: () => [card] };
    context.completed = 0;
    vm.runInContext("GameLayout.animateDiscardedCards(table, () => { completed++; })", context);
    assert.equal(flight.classList["card-discard-flight"], true);
    assert.equal(flight.classList["is-foil-covered"], false, "A covered card shows its foil again once it flies");
    assert.match(flight.className, /card-preview/);
    assert.equal(flight.dataset.foil, "galaxy");
    assert.equal(card.style.opacityValue, "0");
    animation.onfinish();
    assert.equal(flight.removed, true);
    assert.equal(card.style.opacityValue, "");
    assert.equal(context.completed, 1);
});

test("giving exchange cards animates mixed ranks toward the recipient and cleans up the hidden target", () => {
    const targets = [];
    const target = {
        getBoundingClientRect: () => ({ left: 500, top: 20, width: 120, height: 80 }),
        dataset: { playerName: "Recipient" }
    };
    const element = () => ({
        style: {}, dataset: {}, children: [], setAttribute() {},
        appendChild(child) { this.children.push(child); },
        remove() { this.removed = true; }
    });
    const context = load({
        window: { matchMedia: () => ({ matches: false }) },
        document: {
            querySelectorAll: () => [target],
            createElement: element,
            body: { appendChild: node => targets.push(node) }
        }
    });
    vm.runInContext(`
        var game = { players: [{ name: "Sender" }, { name: "Recipient" }] };
        var exchange = { from: 0, to: 1, cards: [
            new PresidentCard(1, 12), new PresidentCard(2, 1)
        ] };
        var origins = { cardOrigins: new Map(), playerOrigins: new Map() };
        GameLayout.styleForPlayer = () => "pixel";
        GameLayout.animatePlayedCards = (destination, pile, captured, done) => {
            if (pile.name != "Sender" || pile.length != 2 || captured != origins) {
                throw new Error("Exchange flight lost its sender, mixed cards or captured hand origins");
            }
            done();
        };
        GameLayout.animateGivenExchangeCards(game, exchange, origins);
    `, context);
    assert.equal(targets.length, 1);
    assert.equal(targets[0].removed, true);
    assert.equal(targets[0].children.length, 2);
    assert.equal(targets[0].children[0].dataset.cardKey, "1:12");
    assert.equal(targets[0].children[1].dataset.cardKey, "2:1");
    assert.equal(targets[0].children[0].style.top, "24px");
    assert.equal(targets[0].children[0].style.left, "536px");
});

test("personal animation speeds scale original durations and stagger by exactly minus or plus 50 percent", () => {
    let speed = null;
    const context = load({ getCookie: () => speed });
    for (const [preference, duration] of [[null, 520], ["fast", 260], ["normal", 520], ["slow", 780]]) {
        speed = preference;
        assert.equal(vm.runInContext("animationDuration({})", context), duration);
        const factor = duration / 520;
        assert.equal(vm.runInContext("animationDuration({}, DISCARD_ANIMATION_MS)", context), 720 * factor);
        assert.equal(vm.runInContext("animationDuration({}, 55)", context), 55 * factor);
        assert.equal(vm.runInContext("animationDuration({}, 12)", context), 12 * factor);
    }
    assert.equal(vm.runInContext("animationDuration({ fastForward: true })", context), 260);
    assert.equal(vm.runInContext("animationDuration({ fastForward: false })", context), 780);
});

test("human actions unlock on local animation completion with no grace or shared observation pause", () => {
    const context = load({ window: {} });
    vm.runInContext(`
        var game = Object.assign(Object.create(PresidentGame.prototype), {
            status: "S", players: [new PresidentPlayer("Human", "owner-key")],
            turn: 0, turnPause: { id: "action", presentationVersion: 1, until: Date.now() + 10000 }
        });
    `, context);
    assert.equal(vm.runInContext("game.isTurnPaused()", context), true);
    vm.runInContext('game.presentationCompletedPauseId = "action"', context);
    assert.equal(vm.runInContext("game.isTurnPaused()", context), false);
    vm.runInContext('game.turnPause.id = "next-action"', context);
    assert.equal(vm.runInContext("game.isTurnPaused()", context), true);
});

test("bot deadlines follow animation speed, stay fixed per turn and ignore toast preferences", () => {
    let speed = null;
    let toastSpeed = "fast";
    const context = load({
        getCookie: key => key == "AnimationSpeed" ? speed : null,
        localStorage: { getItem: () => toastSpeed }
    });
    for (const [preference, expected] of [[null, 2000], ["fast", 1000], ["normal", 2000], ["slow", 3000]]) {
        speed = preference;
        vm.runInContext(`
            Math.random = () => { throw new Error("Bot timing must not use randomness"); };
            var game = { players: [new PresidentPlayer("Bot", "PC")], turn: 0,
                turnPause: { presentationVersion: 1 } };
            preparePresentationPause(game);
        `, context);
        assert.equal(vm.runInContext("game.turnPause.botUntil - game.turnPause.startedAt", context), expected);
        assert.equal(vm.runInContext("game.turnPause.botDelayMs", context), expected);
        const deadline = vm.runInContext("game.turnPause.botUntil", context);
        speed = "fast";
        toastSpeed = "slow";
        vm.runInContext("preparePresentationPause(game)", context);
        assert.equal(vm.runInContext("game.turnPause.botUntil", context), deadline);
    }
    speed = "slow";
    vm.runInContext(`
        game.fastForward = true;
        game.turnPause = { presentationVersion: 1 };
        preparePresentationPause(game);
    `, context);
    assert.equal(vm.runInContext("game.turnPause.botUntil - game.turnPause.startedAt", context), 1000);
    assert.equal(vm.runInContext("game.turnPause.botDelayMs", context), 3000,
        "The selected pace must be available when fast-forward is turned off");
});

test("local clear completion does not mutate shared piles or wait for the reserve deadline", () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "js", "connection.js"), "utf8");
    let discardComplete;
    let refreshed = 0;
    const pause = {
        id: "clear", presentationVersion: 1, kind: "clear",
        until: Date.now() + 10000, clearedPiles: [{ 0: {} }]
    };
    const game = {
        turnPause: pause, getPlayer: () => null, players: [], turn: 0, connectionOnline: true
    };
    const context = vm.createContext({
        currentGame: game, currentPlayerName: "Spectator",
        document: { getElementById: () => ({ dataset: {} }) },
        GameLayout: { animateDiscardedCards: (_, done) => { discardComplete = done; } },
        refreshAfterTurnPause: () => { refreshed++; }, scheduleBotLoop() {},
        GamePresence: {}, Date
    });
    vm.runInContext(source.slice(source.indexOf("        var presentationSnapshots = [];"),
        source.indexOf("        function handleRoundStartVote(")), context);
    context.completeLocalPresentation(game, pause);
    assert.equal(game.presentationCompletedPauseId, undefined);
    context.completeLocalPresentation(game, pause);
    discardComplete();
    assert.equal(game.presentationCompletedPauseId, "clear");
    assert.equal(refreshed, 1);
    assert.equal(pause.clearedPiles.length, 1, "Another viewer still needs the original animation data");
});

test("new snapshots queue in order while a local animation is running, without dropping actions", () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "js", "connection.js"), "utf8");
    const begin = source.indexOf("                var snapshotRecord = snapshot.val();",
        source.indexOf("            currentGameListener = function"));
    const end = source.indexOf("                if (snapshotRecord != null && GamePresence.isExpired", begin);
    const game = {
        status: "S", shuffleStartedAt: 123,
        turnPause: { id: "first", presentationVersion: 1 }
    };
    const context = vm.createContext({
        connectingGame: game, presentationSnapshots: [], completingPresentationId: "first", accepted: []
    });
    vm.runInContext(`function receive(snapshot) {
        ${source.slice(begin, end)}
        accepted.push(snapshotRecord.turnPause.id);
    }`, context);
    const snapshot = id => ({ val: () => ({ status: "S", shuffleStartedAt: 123, turnPause: { id } }) });
    context.receive(snapshot("second"));
    context.receive(snapshot("third"));
    assert.deepEqual(Array.from(context.presentationSnapshots, item => item.val().turnPause.id), ["second", "third"]);
    assert.equal(context.accepted.length, 0);
    game.presentationCompletedPauseId = "first";
    context.receive(context.presentationSnapshots.shift());
    context.receive(context.presentationSnapshots.shift());
    assert.deepEqual(Array.from(context.accepted), ["second", "third"]);
});

function snapshotGateContext(game, visible = false) {
    const source = fs.readFileSync(path.join(__dirname, "..", "js", "connection.js"), "utf8");
    const begin = source.indexOf("                if (currentGame != connectingGame) { return; }",
        source.indexOf("            currentGameListener = function"));
    const end = source.indexOf("                if (snapshotRecord != null && GamePresence.isExpired", begin);
    const toast = {
        textContent: "Last message",
        classList: { contains: () => visible, remove: () => { visible = false; } },
        getAnimations: () => []
    };
    const context = vm.createContext({
        currentGame: game, connectingGame: game, pendingResultsSnapshot: null,
        presentationSnapshots: [], completingPresentationId: null, accepted: [],
        gameToastsHidden: () => false, document: { getElementById: () => toast, querySelectorAll: () => [] },
        archivedToasts: [], gameToastTimer: null, activeToastPauseId: "final", gameToastExpiresAt: 10000,
        clearTimeout() {}, handleTurnPause() {},
        fadeOutToast: (node, complete) => { context.exitComplete = complete; }
    });
    vm.runInContext(`function receive(snapshot) {
        ${source.slice(begin, end)}
        accepted.push(snapshotRecord);
    }
    var currentGameListener = receive;
    ${source.slice(source.indexOf("        function hideGameToast("),
        source.indexOf("        function resetGameLog("))}`, context);
    return context;
}

test("pre-move snapshots cannot replace or queue a hand while its write is pending", () => {
    const game = { status: "S", shuffleStartedAt: 123, localWritePending: true,
        turnPause: { id: "played", presentationVersion: 1 } };
    const context = snapshotGateContext(game);
    context.receive({ val: () => ({ status: "S", shuffleStartedAt: 123, turnPause: { id: "old" } }) });
    assert.equal(context.accepted.length, 0);
    assert.equal(context.presentationSnapshots.length, 0);
    game.localWritePending = false;
    context.receive({ val: () => ({ status: "S", shuffleStartedAt: 123, turnPause: { id: "played" } }) });
    assert.equal(context.accepted.length, 1);
});

test("results wait for the final toast exit or dismissal and accept only the latest snapshot", () => {
    for (const animate of [false, true]) {
        const game = { status: "S", shuffleStartedAt: 123 };
        const context = snapshotGateContext(game, true);
        const first = { val: () => ({ status: "F", shuffleStartedAt: 123, marker: 1 }) };
        const latest = { val: () => ({ status: "F", shuffleStartedAt: 123, marker: 2 }) };
        context.receive(first);
        context.receive(latest);
        assert.equal(context.accepted.length, 0);
        context.hideGameToast(true, animate);
        if (animate) {
            assert.equal(context.accepted.length, 0, "The exit animation must finish first");
            context.exitComplete();
        }
        assert.equal(context.accepted.length, 1);
        assert.equal(context.accepted[0].marker, 2);
        assert.equal(context.pendingResultsSnapshot, null);
    }
});

test("results cannot skip a queued final play and its placement toast", () => {
    const game = { status: "S", shuffleStartedAt: 123,
        turnPause: { id: "earlier", presentationVersion: 1 } };
    const context = snapshotGateContext(game, true);
    const finalPlay = { val: () => ({ status: "S", shuffleStartedAt: 123,
        turnPause: { id: "final", presentationVersion: 1, pendingGameEnd: true } }) };
    const results = { val: () => ({ status: "F", shuffleStartedAt: 123 }) };
    context.receive(finalPlay);
    context.receive(results);
    assert.equal(context.presentationSnapshots.length, 2);
    assert.equal(context.pendingResultsSnapshot, null);
    game.presentationCompletedPauseId = "earlier";
    context.receive(context.presentationSnapshots.shift());
    game.turnPause = finalPlay.val().turnPause;
    game.presentationCompletedPauseId = "final";
    context.receive(context.presentationSnapshots.shift());
    assert.equal(context.accepted.length, 1, "Only the final play is accepted before toast dismissal");
    assert.equal(context.pendingResultsSnapshot.snapshot, results);
    context.hideGameToast();
    assert.equal(context.accepted.at(-1).status, "F");
});

test("leaving during the final toast discards buffered results without advancing the game", () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "js", "connection.js"), "utf8");
    const game = { status: "S", shuffleStartedAt: 123,
        turnPause: { id: "final", pendingGameEnd: true } };
    const context = snapshotGateContext(game, true);
    context.receive({ val: () => ({ status: "F", shuffleStartedAt: 123 }) });
    assert.ok(context.pendingResultsSnapshot);
    Object.assign(context, {
        connection: null, currentGameSubscription: null, gameEndVoteRefreshTimer: null,
        handleTurnPause: () => { throw new Error("Disconnected games must not advance"); }
    });
    vm.runInContext(source.slice(source.indexOf("        function disconnectGameListener("),
        source.indexOf("        function leaveCurrentGame()")), context);
    context.disconnectGameListener();
    context.hideGameToast();
    assert.equal(context.pendingResultsSnapshot, null);
    assert.equal(context.accepted.length, 0);
});

test("saved local actions apply their committed snapshot rather than an intervening old hand", () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "js", "connection.js"), "utf8");
    const game = {};
    const accepted = [];
    let listener;
    const context = vm.createContext({
        currentGame: game,
        document: { addEventListener: (name, callback) => { listener = callback; } },
        currentGameListener: snapshot => accepted.push(snapshot),
        refreshAfterTurnPause() {}, handleTurnPause() {}, updateTurnTimer() {}, scheduleBotLoop() {}
    });
    const begin = source.indexOf('        document.addEventListener("local-game-action"');
    vm.runInContext(source.slice(begin, source.indexOf('        document.addEventListener("visibilitychange"', begin)), context);
    const committed = { val: () => ({ spillere: [{ kort: [] }] }) };
    listener({ detail: { game, phase: "saved", snapshot: committed } });
    assert.deepEqual(accepted, [committed]);
});

test("result screens never show new game toasts", () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "js", "connection.js"), "utf8");
    const context = vm.createContext({
        hidden: 0, hideGameToast: () => context.hidden++,
        currentGameSpeed: () => "slow", GAME_SPEED_MS: { slow: 9000 }
    });
    vm.runInContext(source.slice(source.indexOf("        function showGameToast("),
        source.indexOf("        function archiveGameToast(")), context);
    context.showGameToast("Late message", { status: "F" });
    assert.equal(context.hidden, 1);
});

test("the driver waits for its final toast before finishing the game", () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "js", "connection.js"), "utf8");
    let visible = true;
    let finishes = 0;
    const pause = { id: "final", pendingGameEnd: true, botUntil: 0 };
    const game = {
        turnPause: pause, presentationCompletedPauseId: pause.id,
        players: [], getPlayer: () => null,
        finishGame: () => finishes++, save() {}
    };
    const context = vm.createContext({
        currentGame: game, currentPlayerName: "Spectator", gameToastsHidden: () => false,
        document: { getElementById: () => ({ classList: { contains: () => visible } }) },
        GamePresence: { canDrive: () => true, now: () => 1000 }
    });
    vm.runInContext(source.slice(source.indexOf("        var presentationSnapshots = [];"),
        source.indexOf("        function handleRoundStartVote(")), context);
    context.publishPresentationReady(game, pause);
    assert.equal(finishes, 0);
    visible = false;
    context.publishPresentationReady(game, pause);
    assert.equal(finishes, 1);
});

test("readiness is published only after completion and rechecks the current named seat transactionally", async () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "js", "connection.js"), "utf8");
    const { GamePresence } = vm.runInContext("({ GamePresence })", load());
    const player = { name: "Owner", playerKey: "owner-key" };
    const pause = { id: "action", presentationVersion: 1 };
    const record = {
        status: "S", turnPause: pause, sinTur: 0,
        spillere: [{ nick: "Owner", spillerKey: "owner-key" }]
    };
    let saved;
    let writes = 0;
    let beforeAttempt = () => {};
    const paths = [];
    const game = {
        status: "S", turnPause: pause, turn: 0, players: [player], getPlayer: () => player,
        databaseRef: { child: name => ({ transaction(transform) {
            writes++;
            paths.push(name);
            beforeAttempt();
            saved = transform(record.turnPause);
            return Promise.resolve();
        } }) }
    };
    const context = vm.createContext({
        console, currentGame: game, currentPlayerName: player.name,
        getPlayerKey: () => player.playerKey,
        GamePresence: {
            isBot: (game, player) => GamePresence.isBot(game, player),
            playerId: player => GamePresence.playerId(player), now: () => 12345
        }
    });
    vm.runInContext(source.slice(source.indexOf("        var presentationSnapshots = [];"),
        source.indexOf("        function handleRoundStartVote(")), context);
    context.publishPresentationReady(game, pause);
    assert.equal(writes, 0);
    game.presentationCompletedPauseId = pause.id;
    context.publishPresentationReady(game, pause);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(saved.until, 12345);
    assert.equal(saved.readyAt, 12345);
    assert.deepEqual(paths, ["turnPause"], "Readiness never rewrites the whole game");
    record.turnPause = { id: "new-action" };
    context.publishPresentationReady(game, pause);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(saved, undefined, "A delayed readiness acknowledgment cannot unlock a newer action");
    record.turnPause = pause;
    beforeAttempt = () => { game.players = [{ name: "Other", playerKey: "other-key" }]; };
    context.publishPresentationReady(game, pause);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(saved, undefined, "A seat that changed before the attempt cannot report readiness");
    game.players = [player];
    beforeAttempt = () => {
        game.controllers = { [GamePresence.playerId(player)]: { reason: "idle" } };
    };
    context.publishPresentationReady(game, pause);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(saved, undefined, "A seat a bot took over cannot report readiness");
});

test("automatically selected exchange cards scroll into view without playing-turn selection", () => {
    const scrolls = [];
    const context = load({
        window: { requestAnimationFrame: callback => callback() }
    });
    context.hand = {
        scrollWidth: 900, clientWidth: 300, scrollLeft: 0,
        getBoundingClientRect: () => ({ left: 0, right: 300, width: 300 }),
        querySelectorAll: selector => {
            assert.equal(selector, ".game-card.is-selected, .game-card.is-exchange-selected");
            return ["1:14", "2:14"].map((key, index) => ({
                dataset: { cardKey: key },
                getBoundingClientRect: () => ({
                    left: 700 + index * 30, right: 780 + index * 30, width: 80
                })
            }));
        }
    };
    context.recordScroll = value => scrolls.push(value);
    vm.runInContext(`
        selectedCardOwner = "game:Boms";
        selectedCardKeys.clear();
        animateHandScroll = (element, target) => recordScroll(target);
        GameLayout.centerHandSelection(hand, "game:Boms", ["1:14", "2:14"]);
    `, context);
    assert.deepEqual(scrolls, [558]);
    vm.runInContext('GameLayout.centerHandSelection(hand, "game:Boms", ["1:7"])', context);
    assert.equal(scrolls.length, 1, "A stale selection must not scroll the hand");
});

test("local actions render before the network write and remain guarded until acknowledgment", () => {
    const events = [];
    const snapshots = [];
    let complete;
    const context = load({
        document: { dispatchEvent: event => {
            events.push(event.detail.phase);
            snapshots.push(event.detail.snapshot);
        } },
        CustomEvent: class { constructor(type, options) { this.detail = options.detail; } }
    });
    context.databaseRef = {
        transaction(transform, callback) {
            assert.deepEqual(events, ["started"]);
            complete = () => callback(null, true, { val: () => ({ status: "S", turnSeconds: 2 }) });
        }
    };
    vm.runInContext(`
        var owner = new PresidentPlayer("Owner", "owner-key");
        var game = Object.assign(Object.create(PresidentGame.prototype), {
            id: "test", status: "S", rules: {}, players: [owner], piles: [],
            round: 1, turn: 0, localPlayerName: owner.name, databaseRef,
            updatePublicListing() {}
        });
        game.recordHumanAction(owner);
        game.save();
    `, context);
    assert.equal(vm.runInContext("game.localWritePending", context), true);
    assert.throws(() => vm.runInContext("game.assertSessionActive()", context), /Venter/);
    complete();
    assert.equal(vm.runInContext("game.localWritePending", context), false);
    assert.deepEqual(events, ["started", "saved"]);
    assert.equal(snapshots[1].val().status, "S");
});

test("clear starts before the deadline but does not unlock the next turn early", () => {
    let now = 1000;
    const timers = [];
    const context = vm.createContext({
        currentGame: null, turnPauseRefreshTimer: null, lastShownTurnPauseId: null,
        activeToastPauseId: null, gameToastExpiresAt: 0,
        Date: { now: () => now }, clearTimeout() {},
        setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; },
        currentGameSpeed: () => "fast", GAME_SPEED_MS: { fast: 3000 },
        showGameToast() {},
        clearAnimationStartsAt: pause => pause.until - 300,
        completeTurnPause: () => { context.completions++; }, completions: 0
    });
    const source = fs.readFileSync(path.join(__dirname, "..", "js", "connection.js"), "utf8");
    vm.runInContext(source.slice(source.indexOf("        function handleTurnPause("),
        source.indexOf("        function handleRoundStartVote(")), context);
    context.currentGame = { id: "test", turnPause: {
        id: "clear", kind: "clear", until: 2000, clearedPiles: [{}]
    } };
    context.handleTurnPause(context.currentGame);
    assert.equal(timers.at(-1).delay, 700);
    now = 1500;
    context.handleTurnPause(context.currentGame);
    assert.equal(timers.at(-1).delay, 200, "A repeated snapshot must retain the clear start time");
    now = 1700;
    timers.at(-1).callback();
    assert.equal(context.completions, 1);
});

test("failed local writes notify once, release the pending guard and do not emit success", async () => {
    const events = [];
    const context = load({
        console: { error() {} },
        document: { dispatchEvent: event => events.push(event.detail.phase) },
        CustomEvent: class { constructor(type, options) { this.detail = options.detail; } }
    });
    const error = new Error("Write rejected");
    context.databaseRef = { transaction(transform, complete) {
        complete(error, false, null);
        return Promise.reject(error);
    } };
    const write = vm.runInContext(`
        var owner = new PresidentPlayer("Owner", "owner-key");
        var game = Object.assign(Object.create(PresidentGame.prototype), {
            status: "S", rules: {}, players: [owner], piles: [], localPlayerName: owner.name,
            databaseRef, updatePublicListing() {}
        });
        game.recordHumanAction(owner);
        game.save();
    `, context);
    await assert.rejects(write, /Write rejected/);
    assert.deepEqual(events, ["started", "failed"]);
    assert.equal(vm.runInContext("game.localWritePending", context), false);
});

test("reduced motion skips flights but still completes the animation lifecycle", () => {
    const context = load({     document: {},
    window: { matchMedia: () => ({ matches: true }) } });
    assert.equal(vm.runInContext(`
        var completions = 0;
        GameLayout.animatePlayedCards({}, [], null, () => completions++);
        completions;
    `, context), 1);
});
