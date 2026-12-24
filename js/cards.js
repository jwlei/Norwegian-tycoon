class CardDeck extends Array {
    constructor(...items) {
        super(...items);
    }
    addStandardCards(createCard = function (suit, rank) { return new Card(suit, rank) }) {
        for (let suit = 1; suit <= 4; suit++) {
            for (let rank = 1; rank <= 13; rank++) {
                this.push(createCard(suit, rank));
            }
        }
    }
    shuffle() {
        for (var i = this.length - 1; i > 0; i--) {
            let swapIndex = Math.floor(Math.random() * (i + 1));
            var previousValue = this[i];
            this[i] = this[swapIndex];
            this[swapIndex] = previousValue;
        }
    }
    sortCards() {
        if (this.length <= 1) { return; }
        this.sort(this[0].compareByStrength);
    }
}

// The printed foil: each foil's own pattern as SVG, in the same geometry as its reflection in css/foil.css.
// The two are tuned to the card art. Both leave the index columns clear, so rank and suit stay readable.
class FoilPrint {
    // SVG for a saved foil ID, to go last inside a card whose outline has this corner radius
    static draw(foil, opacity, radius) { return this.#press(foil, opacity, radius); }

    static #press = (() => {
        // The CSS foil layer covers this box, in the 80 x 120 units of the card's viewBox.
        const BOX = { x: .75, y: .75, width: 78.5, height: 118.5 };
        const CENTER = { x: 40, y: 60 };
        const CLIP = "card-foil-clip";
        const INK = "#182244";
        const HUES = ["#ff8a86", "#ffd76a", "#a9ec7c", "#7fe9e4", "#8ba0ff", "#d58cf5"];
        const round = (value, digits = 2) => String(Number(value.toFixed(digits)));
        const range = (length, map) => Array.from({ length }, (_, index) => map(index)).join("");

        const stops = colors => colors.map((color, index) =>
            `<stop offset="${round(index / (colors.length - 1))}" stop-color="${color}"/>`).join("");
        // A straight gradient through the card's centre. angle follows CSS: 0 points up, 90 points right.
        function linear(name, angle, reach, content, spread = "pad") {
            const x = Math.sin(angle * Math.PI / 180) * reach, y = -Math.cos(angle * Math.PI / 180) * reach;
            return `<linearGradient id="card-foil-${name}" gradientUnits="userSpaceOnUse" x1="${round(CENTER.x - x)}" y1="${round(CENTER.y - y)}" x2="${
                round(CENTER.x + x)}" y2="${round(CENTER.y + y)}" spreadMethod="${spread}">${content}</linearGradient>`;
        }
        const radial = (name, x, y, radius, content, spread = "pad") => `<radialGradient id="card-foil-${name}" gradientUnits="userSpaceOnUse" cx="${
            x}" cy="${y}" r="${radius}" spreadMethod="${spread}">${content}</radialGradient>`;
        // A tile centred on the card, as background-position: center places it in the CSS layer.
        function tile(name, columns, rows, draw) {
            const width = BOX.width / columns, height = BOX.height / rows;
            return `<pattern id="card-foil-${name}" patternUnits="userSpaceOnUse" x="${round(CENTER.x - width / 2)}" y="${
                round(CENTER.y - height / 2)}" width="${width}" height="${height}">${draw(width, height)}</pattern>`;
        }
        // Fades every print over the two index columns. calm also halves a busy pattern towards the middle, so it stays a
        // border effect and does not cut through the engraved faces and robes.
        const quiet = calm => `<radialGradient id="card-foil-fade"><stop offset=".62" stop-color="#000000" stop-opacity=".88"/><stop offset="1" stop-color="#000000" stop-opacity="0"/></radialGradient>
            <mask id="card-foil-quiet"><rect width="80" height="120" fill="#ffffff"/>${calm ? '<ellipse cx="40" cy="60" rx="34" ry="64" fill="url(#card-foil-fade)" opacity=".6"/>' : ""}<ellipse cx="9" cy="20.5" rx="16" ry="26" fill="url(#card-foil-fade)"/><ellipse cx="71" cy="99.5" rx="16" ry="26" fill="url(#card-foil-fade)"/></mask>`;
        const cover = (name, opacity) => `<rect x="1.5" y="1.5" width="77" height="117" fill="url(#card-foil-${name})" opacity="${opacity}"/>`;
        const path = (d, attributes) => `<path d="${d}" ${attributes}/>`;

        // Every entry returns { defs, art, rim, calm }; rim is drawn outside the fade. Opacities are before the foil's own strength.
        // The keys are the saved foil IDs; Card.foilConfigNames has the English names used in the comments.
        const PRINTS = {
            "full-art"() { // rings: fine rings around an open middle, one hue each, where the CSS layer lights them
                const step = Math.hypot(BOX.width / 2, BOX.height / 2) / 10;
                return { defs: "", art: `<g fill="none" stroke-width="1.5" opacity=".42">${range(9, index =>
                    `<circle cx="40" cy="60" r="${round(step * (index + 1.5))}" stroke="${HUES[index % 6]}"/>`)}</g>
                    <g fill="none" stroke="${INK}" stroke-width=".3" opacity=".2">${range(9, index =>
                        `<circle cx="40" cy="60" r="${round(step * (index + 1.5) + .9)}"/>`)}</g>` };
            },
            holo() { // stripes: pinstripes that step through the hues, each with a hairline shadow
                const step = BOX.width / 12, x = index => BOX.x + step * (index + .5);
                return { calm: true, defs: "", art: `<g opacity=".45">${range(12, index =>
                    path(`M${round(x(index))} 1V119`, `stroke="${HUES[index % 6]}" stroke-width="1.5"`))}</g>${
                    path(range(12, index => `M${round(x(index) + .9)} 1V119`), `stroke="${INK}" stroke-width=".3" opacity=".2"`)}` };
            },
            "trainer-full-art"() { // weave: diamonds of thread running alternately both ways
                const threads = (width, height, centers, turn) => centers.map(([x, y]) => [-.75, -.25, .25, .75].map(offset => {
                    const u = offset * width / 2, v = width / 2;
                    return turn ? `M${round(x + (v + u) / 2)} ${round(y + (v - u) / 2)}L${round(x + (u - v) / 2)} ${round(y - (v + u) / 2)}`
                        : `M${round(x + (u + v) / 2)} ${round(y + (u - v) / 2)}L${round(x + (u - v) / 2)} ${round(y + (u + v) / 2)}`;
                }).join("")).join("");
                return { calm: true, defs: linear("wash", 133, 70, stops(["#f3b6c4", "#ffe3a3", "#b8ead0", "#a9d0f5", "#cdb8f2"])) +
                    tile("weave", 5, 7.5, (width, height) =>
                        path(`M0 0H${width}L0 ${height}H${width}Z`, `fill="#fff" opacity=".35"`) +
                        path(threads(width, height, [[width / 2, 0], [width / 2, height]], false), `stroke="${INK}" stroke-width=".5" opacity=".5"`) +
                        path(threads(width, height, [[0, height / 2], [width, height / 2]], true), `stroke="${INK}" stroke-width=".5" opacity=".9"`)),
                    art: cover("wash", .17) + cover("weave", .24) };
            },
            vstar() { // facets: cut-gem triangles, each its own tint
                const tints = ["#ffffff", "#8ba0ff", "#7fe9e4", "#182244", "#ffd76a", "#ffffff", "#ff8a86", "#d58cf5"];
                return { calm: true, defs: tile("facets", 3, 4, (width, height) => {
                    const x = width / 2, y = height / 2;
                    const rim = [[x, 0], [width, 0], [width, y], [width, height], [x, height], [0, height], [0, y], [0, 0]];
                    return rim.map((point, index) => {
                        const next = rim[(index + 1) % 8];
                        return path(`M${round(x)} ${round(y)}L${point.map(round).join(" ")} ${next.map(round).join(" ")}Z`,
                            `fill="${tints[index]}"${index === 3 ? ' opacity=".25"' : ""}`);
                    }).join("") + path(`M0 0L${width} ${height}M${width} 0L0 ${height}M${x} 0V${height}M0 ${y}H${width}`,
                        `stroke="${INK}" stroke-width=".3" opacity=".4"`);
                }), art: cover("facets", .24) };
            },
            radiant() { // grid: fine upright lines, every second square faintly tinted
                return { calm: true, defs: linear("wash", 35, 70, stops(["#8fd8ff", "#b9b4ff", "#ffb3d9", "#ffd9a0"])) +
                    tile("grid", 4, 6, (width, height) => {
                        const x = width / 2, y = height / 2;
                        const lines = shift => `M${shift} 0V${height}M${x + shift} 0V${height}M0 ${shift}H${width}M0 ${y + shift}H${width}`;
                        return path(`M0 0H${x}V${height}H${width}V${y}H0Z`, `fill="#b9b4ff" opacity=".4"`) +
                            path(lines(.4), `stroke="#c9c4ff" stroke-width=".8"`) + path(lines(1), `stroke="${INK}" stroke-width=".35" opacity=".5"`);
                    }), art: cover("wash", .1) + cover("grid", .25) };
            },
            vmax() { // waves: slim rolling lines from edge to edge, two shades a row
                return { calm: true, defs: linear("wash", 180, 60, stops(["#7fd4ff", "#6fe3d2", "#8ba0ff", "#6fd0ff"])) +
                    tile("waves", 2, 10, (width, height) => {
                        // Starts a quarter period early and ends one late, so the strokes run on across the tile's edges.
                        const wave = y => `M${round(-width / 2)} ${round(y)}q${round(width / 4)} ${round(height * .8)} ${round(width / 2)} 0${`t${round(width / 2)} 0`.repeat(3)}`;
                        const rows = offsets => offsets.map(row => wave(height * row)).join("");
                        return `<g fill="none">${path(rows([0, 1]), `stroke="#7f9cff" stroke-width="2.4"`)}${
                            path(rows([.36, 1.36, -.64]), `stroke="#6fdcd8" stroke-width=".9"`)}${path(rows([.13, 1.13]), `stroke="${INK}" stroke-width=".35" opacity=".45"`)}</g>`;
                    }), art: cover("wash", .06) + cover("waves", .28) };
            },
            "gallery-v"() { // pearlescent: pale nacre, soft bands around an off-centre middle
                const nacre = ["#ffb3cf", "#ffeec4", "#a4ecd4", "#b3c5ff", "#e3b3fb", "#ffb3cf"];
                return { defs: radial("nacre", 16, 22, 62, stops(nacre), "repeat"),
                    art: cover("nacre", .27) };
            },
            v() { // prism: one spectral beam through the robes and a slim one on each side, clear of faces and index
                const spectrum = ["#ff8a86", "#ffd76a", "#a9ec7c", "#7fe9e4", "#8ba0ff", "#d58cf5"];
                // Offsets in card units from the centre, across the beam.
                const beam = (middle, width, opacity) => [[-.5, 0], [-.42, 0], ...spectrum.map((color, index) => [index / 5 * .7 - .35, 1]), [.42, 0], [.5, 0]]
                    .map(([at, shown], index, all) => `<stop offset="${round(.5 + (middle + at * width) / 138, 4)}" stop-color="${
                        spectrum[Math.max(0, Math.min(5, index - 2))]}" stop-opacity="${shown * opacity}"/>`).join("");
                return { defs: linear("beam", 133, 69, beam(-27.5, 8, .8) + beam(0, 22, 1) + beam(27.5, 8, .8)), art: cover("beam", .36) };
            },
            "gallery-vmax"() { // rays: slim, tapering rays, long and short in turn, with the middle left open
                const point = (radius, angle) => `${round(40 + Math.sin(angle * Math.PI / 180) * radius)} ${round(60 - Math.cos(angle * Math.PI / 180) * radius)}`;
                const ray = (angle, start, half) => `M${point(start, angle)}L${point(76, angle - half)} ${point(76, angle + half)}Z`;
                return { defs: "", art: `<g opacity=".4">${range(6, hue => path([0, 1, 2].map(turn => {
                    const angle = turn * 120 + hue * 20 + 10;
                    return ray(angle, 16, 2.4) + ray(angle + 10, 34, .9);
                }).join(""), `fill="${HUES[hue]}"`))}</g>` };
            },
            galaxy() { // stardust: a nebula, scattered dust and a few bright stars
                const dust = range(34, index => {
                    const x = 4 + (index * .754878 % 1) * 72, y = 4 + (index * .569840 % 1) * 112;
                    return `M${round(x)} ${round(y)}h0`;
                });
                const star = ([x, y, size]) => `M${x} ${y - size}Q${x} ${y} ${x + size} ${y}Q${x} ${y} ${x} ${y + size}Q${x} ${y} ${x - size} ${y}Q${x} ${y} ${x} ${y - size}Z`;
                return { defs: radial("nebula", 58, 30, 66, stops(["#ff9fd6", "#a98bff", "#5f8dff", "#6fe0ee"])),
                    art: cover("nebula", .2) + path(dust, `stroke="#fff" stroke-width="1" stroke-linecap="round" opacity=".7"`) +
                        path(STARS.map(star).join(""), `fill="#fff" stroke="#7b6bd0" stroke-width=".35" opacity=".8"`) };
            },
            "rainbow-alt"() { return { defs: "", art: "" }; }, // contrast: drawn by the CSS layer alone
            rainbow() { // rainbow: real arcs, one bright bow and its paler echo
                const bow = ["#c98bf0", "#8ba0ff", "#7fe9e4", "#a9ec7c", "#ffd76a", "#ff8a86"];
                // Radius of each arc from a middle 72 units below the card's: the bow crosses the robes, the echo the top edge.
                const arc = (colors, from, step, opacity) => [[colors[0], from - step * 1.5, 0], ...colors.map((color, index) => [color, from + step * index, opacity]),
                    [colors[5], from + step * 6.5, 0]].map(([color, radius, shown]) =>
                    `<stop offset="${round(radius / 134, 4)}" stop-color="${color}" stop-opacity="${shown}"/>`).join("");
                return { defs: radial("bow", 40, 132, 134, arc(bow, 52, 4.6, 1) + arc([...bow].reverse(), 110, 2.6, .6)), art: cover("bow", .36) };
            },
            "gallery-holo"() { // iridescent: the spectrum as a smooth film
                return { defs: linear("film", 68, 66, stops(["#ff7773", "#ffed5f", "#a8ff5f", "#83fff7", "#7894ff", "#d875ff", "#ff7773"])),
                    art: cover("film", .23) };
            },
            gold(radius) { // gold sheen: polished bands, a gilded rim and two glints
                const rim = ["#b8862f", "#e9c766", "#fff3c4", "#d9ab45", "#a87424", "#e3bd5a", "#fff3c4", "#c8973a", "#b8862f"];
                // Deep gold stays thin, or it turns a dark card brown; only the polished highlights are dense.
                const polish = [["#b8780f", 0, .22], ["#dd9d22", .34, .34], ["#ffc93a", .45, .95], ["#ffe08a", .5, 1], ["#ffc93a", .55, .95],
                    ["#dd9d22", .64, .34], ["#ffd766", .7, .8], ["#ffd766", .72, .8], ["#dd9d22", .77, .3], ["#b8780f", 1, .22]]
                    .map(([color, offset, opacity]) => `<stop offset="${offset}" stop-color="${color}" stop-opacity="${opacity}"/>`).join("");
                return { defs: linear("polish", 110, 48, polish, "repeat") + linear("rim", 150, 66, stops(rim)),
                    art: cover("polish", .44), rim: `<g fill="none" stroke="url(#card-foil-rim)"><rect x="3" y="3" width="74" height="114" rx="${Math.max(0, radius - 1.5)}" stroke-width="2.2" opacity=".85"/></g>` +
                        path([[70, 12.5, 5.2], [10, 107.5, 5.2], [73, 22, 2.2], [7, 98, 2.2]].map(([x, y, size]) =>
                            `M${x} ${y - size}Q${x} ${y} ${x + size} ${y}Q${x} ${y} ${x} ${y + size}Q${x} ${y} ${x - size} ${y}Q${x} ${y} ${x} ${y - size}Z`).join(""),
                        `fill="#fff6cf" stroke="#a87424" stroke-width=".4" opacity=".9"`) };
            }
        };
        // x, y, arm length. In the side margins, clear of the indexes, faces and corner suits. The CSS layer dodges what lies under it, so these stars flare as the light passes.
        const STARS = [[70.5, 12, 5], [70, 40, 3.2], [71.5, 66, 2.2], [49, 48, 1.8], [57, 70, 1.6],
            [9.5, 108, 5], [10, 80, 3.2], [8.5, 54, 2.2], [31, 72, 1.8], [23, 50, 1.6]];

        return (foil, opacity, radius) => {
            const { defs, art, rim = "", calm = false } = PRINTS[foil](radius);
            return `<defs>${defs}${art && quiet(calm)}<clipPath id="${CLIP}"><rect x="1.5" y="1.5" width="77" height="117" rx="${radius}"/></clipPath></defs><g data-foil="${
                foil}" opacity="${round(opacity)}" clip-path="url(#${CLIP})">${art && `<g mask="url(#card-foil-quiet)">${art}</g>`}${rim}</g>`;
        };
    })();
}

class Card {
    static foilConfigNames = {
        holo: "stripes", 
        galaxy: "stardust", 
        v: "prism", 
        vmax: "waves", 
        vstar: "facets",
        "full-art": "rings", 
        "trainer-full-art": "weave", 
        rainbow: "rainbow",
        "rainbow-alt": "contrast", 
        gold: "gold-sheen", 
        radiant: "grid",
        "gallery-holo": "iridescent", 
        "gallery-v": "pearlescent", 
        "gallery-vmax": "rays"
    };
    static foilTreatments = {
        stripes: { opacityReduction: 30, saturation: 75, blend: "soft-light", printedFoil: true, fullReflection: false },
        stardust: { opacityReduction: 30, saturation: 50, blend: "original", printedFoil: true, fullReflection: false },
        prism: { opacityReduction: 20, saturation: 75, blend: "original", printedFoil: true, fullReflection: false },
        waves: { opacityReduction: 0, saturation: 100, blend: "original", printedFoil: true, fullReflection: false },
        facets: { opacityReduction: 30, saturation: 75, blend: "original", printedFoil: true, fullReflection: false },
        rings: { opacityReduction: 20, saturation: 75, blend: "original", printedFoil: true, fullReflection: false },
        weave: { opacityReduction: 20, saturation: 75, blend: "original", printedFoil: true, fullReflection: false },
        rainbow: { opacityReduction: 10, saturation: 100, blend: "original", printedFoil: true, fullReflection: false },
        contrast: { opacityReduction: 30, saturation: 100, blend: "original", printedFoil: false, fullReflection: false },
        "gold-sheen": { opacityReduction: 30, saturation: 100, blend: "original", printedFoil: true, fullReflection: false },
        grid: { opacityReduction: 20, saturation: 100, blend: "original", printedFoil: true, fullReflection: false },
        iridescent: { opacityReduction: 30, saturation: 100, blend: "original", printedFoil: true, fullReflection: false },
        pearlescent: { opacityReduction: 30, saturation: 75, blend: "original", printedFoil: true, fullReflection: false },
        rays: { opacityReduction: 30, saturation: 75, blend: "original", printedFoil: true, fullReflection: false }
    };

    static suitInfo(suitNumber) {
        return [
            {},
            { name: "Spar", code: "S" },
            { name: "Hjerter", code: "H" },
            { name: "Kløver", code: "C" },
            { name: "Ruter", code: "D" }
        ][suitNumber];
    }
    static rankInfo(rankNumber) {
        return [
            {},
            { name: "Ess", singularName: "Ess", pluralName: "Ess", code: "A" },
            { name: "2", singularName: "toer", pluralName: "toere", code: "2" },
            { name: "3", singularName: "treer", pluralName: "treere", code: "3" },
            { name: "4", singularName: "firer", pluralName: "firere", code: "4" },
            { name: "5", singularName: "femmer", pluralName: "femmere", code: "5" },
            { name: "6", singularName: "sekser", pluralName: "seksere", code: "6" },
            { name: "7", singularName: "syver", pluralName: "syvere", code: "7" },
            { name: "8", singularName: "åtter", pluralName: "Åttere", code: "8" },
            { name: "9", singularName: "nier", pluralName: "niere", code: "9" },
            { name: "10", singularName: "tier", pluralName: "tiere", code: "0" },
            { name: "Knekt", singularName: "Knekt", pluralName: "Knekter", code: "J" },
            { name: "Dame", singularName: "Dame", pluralName: "Damer", code: "Q" },
            { name: "Konge", singularName: "Konge", pluralName: "Konger", code: "K" }
        ][rankNumber];
    }
    constructor(suit, rank) {
        this.suit = suit;
        this.rank = rank;
    }
    code() { return `${Card.suitInfo(this.suit).code}${Card.rankInfo(this.rank).code}`; }
    getName(includeSuit = true) {
        var rank = Card.rankInfo(this.rank).name;
        return includeSuit ? `${Card.suitInfo(this.suit).name} ${rank}` : rank;
    }
    static normalizeStyle(style, playerName = "", playerKey = "") {
        if (style == "botanical") {
            return Card.hasAllAppearanceUnlocks(playerName, playerKey) || ["mrhotbox", "tåkefyrsten", "bjørn"].includes(
                playerName.trim().toLocaleLowerCase()) ? style : "normal";
        }
        return [
            "normal", 
            "holo", 
            "gold", 
            "pixel", "parallax", "neon",
            "monochrome", "minimalist", "cyberpunk", "glitched", "cosmic", "origami", "gothic",
            "silver", "crystal", "onyx-gold", "love-notes", "cherry-blossom", "solar-eclipse",
            "marble-noir", "stained-glass", "spellbook", "space-explorer", "tarot-moon",
            "desert-caravan", "butterfly-garden", "astronomy-atlas"].includes(style)
            ? style : "normal";
    }
    static hasAllAppearanceUnlocks(playerName, playerKey = "") {
        return playerKey == "source" ||
            ["h4cker", "tåkefyrsten"].includes((playerName || "").trim().normalize("NFC").toLowerCase());
    }
    static styleUnlockRounds(style) {
        return {
            normal: 0, botanical: 0,
            monochrome: 1, minimalist: 2, "onyx-gold": 3, "love-notes": 5,
            "cherry-blossom": 7, origami: 9, gold: 12, "solar-eclipse": 15,
            "marble-noir": 19, "stained-glass": 23, crystal: 27, silver: 32,
            holo: 37, spellbook: 43, cosmic: 50, "space-explorer": 57,
            "tarot-moon": 66, gothic: 76, parallax: 86, "desert-caravan": 98,
            "butterfly-garden": 109, pixel: 119, neon: 129, cyberpunk: 137,
            glitched: 145, "astronomy-atlas": 150
        }[style] ?? null;
    }
    static foilOptions() {
        return [
            { id: "none", name: "Ingen folie" },
            { id: "holo", name: "Stripet" },
            { id: "galaxy", name: "Stjernestøv" },
            { id: "v", name: "Prisme" },
            { id: "vmax", name: "Bølger" },
            { id: "vstar", name: "Fasetter" },
            { id: "full-art", name: "Ringer" },
            { id: "trainer-full-art", name: "Vev" },
            { id: "rainbow", name: "Regnbue" },
            { id: "rainbow-alt", name: "Kontrast" },
            { id: "gold", name: "Gullglans" },
            { id: "radiant", name: "Rutenett" },
            { id: "gallery-holo", name: "Fargespill" },
            { id: "gallery-v", name: "Perlemor" },
            { id: "gallery-vmax", name: "Stråler" }
        ];
    }
    static normalizeFoil(foil) {
        return Card.foilOptions().some(option => option.id == foil) ? foil : "none";
    }
    static foilUnlockWins(foil) {
        return {
            none: 0,
            holo: 2,
            galaxy: 31,
            v: 17,
            vmax: 9,
            vstar: 4,
            "full-art": 1,
            "trainer-full-art": 3,
            radiant: 6,
            "rainbow-alt": 40,
            "gallery-holo": 62,
            "gallery-v": 13,
            "gallery-vmax": 23,
            rainbow: 50,
            gold: 75
        }[foil] ?? null;
    }
    static foilOptionsByUnlock() {
        const order = ["none", "full-art", "holo", "trainer-full-art", "vstar", "radiant", "vmax",
            "gallery-v", "v", "gallery-vmax", "galaxy", "rainbow-alt", "rainbow", "gallery-holo", "gold"];
        const options = Card.foilOptions();
        return order.map(id => options.find(option => option.id == id));
    }
    static foilTreatment(foil) {
        return Card.foilTreatments[Card.foilConfigNames[foil]];
    }
    static foilOverlay(foil, applyTreatment = true, style = "normal") {
        foil = Card.normalizeFoil(foil);
        if (foil == "none") { return ""; }
        const treatment = Card.foilTreatment(foil);
        // Saturation and blend belong to the reflection in css/foil.css; the print is drawn in its final colours.
        const opacity = applyTreatment ? (1 - treatment.opacityReduction / 100) * Number(treatment.printedFoil) : 1;
        // Pixel is the one card with square corners
        return FoilPrint.draw(foil, opacity, style == "pixel" ? 0 : 8);
    }
    static imageCache = new Map();
    toImageDataUri(style = "normal", cardFoil = "none", applyFoilTreatment = true) {
        const cacheKey = JSON.stringify([this.suit, this.rank, style, cardFoil, applyFoilTreatment]);
        if (Card.imageCache.has(cacheKey)) { return Card.imageCache.get(cacheKey); }
        const face = CardArt.face(this.suit, this.rank, style);
        const foil = Card.foilOverlay(cardFoil, applyFoilTreatment, style);
        const source = Card.imageSource(foil ? face.replace(/<\/svg>$/, () => `${foil}</svg>`) : face);
        // Bound retained SVGs when players browse many style/foil combinations.
        if (Card.imageCache.size >= 256) {
            Card.imageCache.delete(Card.imageCache.keys().next().value);
        }
        Card.imageCache.set(cacheKey, source);
        return source;
    }
    static imageSource(svg) {
        return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
    }
    static compareByStrength(a, b) {
        return (a.suit - b.suit) * 100 + (a.rank - b.rank);
    }
    static createBack(variant = 0) {
        return {
            toImageDataUri() { return Card.imageSource(CardArt.back(variant)); },
            getName() { return ""; }
        }
    }
}