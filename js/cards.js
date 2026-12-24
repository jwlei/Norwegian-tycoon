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
        prism: { opacityReduction: 20, saturation: 75, blend: "original", printedFoil: false, fullReflection: false },
        waves: { opacityReduction: 0, saturation: 100, blend: "original", printedFoil: false, fullReflection: false },
        facets: { opacityReduction: 30, saturation: 75, blend: "original", printedFoil: true, fullReflection: false },
        rings: { opacityReduction: 20, saturation: 75, blend: "original", printedFoil: true, fullReflection: false },
        weave: { opacityReduction: 20, saturation: 75, blend: "original", printedFoil: true, fullReflection: false },
        rainbow: { opacityReduction: 10, saturation: 100, blend: "original", printedFoil: true, fullReflection: false },
        contrast: { opacityReduction: 30, saturation: 100, blend: "original", printedFoil: false, fullReflection: false },
        "gold-sheen": { opacityReduction: 30, saturation: 100, blend: "original", printedFoil: true, fullReflection: false },
        grid: { opacityReduction: 20, saturation: 100, blend: "original", printedFoil: false, fullReflection: false },
        iridescent: { opacityReduction: 30, saturation: 100, blend: "original", printedFoil: true, fullReflection: false },
        pearlescent: { opacityReduction: 30, saturation: 75, blend: "original", printedFoil: true, fullReflection: false },
        rays: { opacityReduction: 30, saturation: 75, blend: "original", printedFoil: false, fullReflection: false }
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
    static foilOverlay(foil, applyTreatment = true) {
        foil = Card.normalizeFoil(foil);
        if (foil == "none") { return ""; }
        const treatment = applyTreatment ? Card.foilTreatment(foil) : null;
        const opacity = treatment ? .23 * (1 - treatment.opacityReduction / 100) * Number(treatment.printedFoil) : .23;
        const appearance = treatment ? ` style="filter:saturate(${treatment.saturation / 100});${
            treatment.blend === "original" ? "" : `mix-blend-mode:${treatment.blend};`}"` : "";
        const index = Card.foilOptions().findIndex(option => option.id == foil);
        const angle = { holo: 90, galaxy: 82, v: 133, vmax: -33, vstar: 133,
            "full-art": 133, "trainer-full-art": 133, rainbow: -20, "rainbow-alt": -20,
            gold: 110, radiant: 55, "gallery-holo": -22, "gallery-v": 133, "gallery-vmax": 133 }[foil];
        const gold = foil == "gold";
        const colors = gold ? ["#775120", "#e0bc63", "#fff2bf", "#c4963a", "#775120"] :
            ["#ff7773", "#ffed5f", "#a8ff5f", "#83fff7", "#7894ff", "#d875ff", "#ff7773"];
        const spectrum = `<linearGradient id="card-foil-spectrum" gradientTransform="rotate(${angle} .5 .5)">${colors.map((color, i) =>
            `<stop offset="${i / (colors.length - 1)}" stop-color="${color}"/>`).join("")}</linearGradient>`;
        const pattern = foil == "galaxy"
            ? Array.from({ length: 22 }, (_, i) => `<circle cx="${(i * 37 + 11) % 80}" cy="${(i * 43 + 7) % 120}" r="${i % 3 + 0.5}" fill="#fff" opacity="${i % 2 ? 0.18 : 0.6}"/>`).join("")
            : foil == "radiant"
                ? '<path d="M0 0h12v12H0zM12 12h12v12H12z" fill="#fff" opacity=".4"/>'
                : `<path d="M0 0v24M${3 + index % 5} 0v24" stroke="#fff" stroke-width="${foil == "holo" ? 1 : 0.6}" opacity=".6"/>
                    <path d="m0 0 24 24m-24 0 24-24" stroke="#182244" stroke-width=".6" opacity=".35"/>`;
        const texture = `<pattern id="card-foil-texture" width="${foil == "galaxy" ? 80 : 9 + index}" height="${foil == "galaxy" ? 120 : 9 + index}" patternUnits="userSpaceOnUse" patternTransform="rotate(${angle})">${pattern}</pattern>`;
        return `<defs>${spectrum}${texture}<clipPath id="card-foil-clip">
            <rect x="1.5" y="1.5" width="77" height="117" rx="8"/>
        </clipPath></defs><g data-foil="${foil}" opacity="${opacity}"${appearance} clip-path="url(#card-foil-clip)">
            <rect x="1.5" y="1.5" width="77" height="117" fill="url(#card-foil-spectrum)"/>
            <rect x="1.5" y="1.5" width="77" height="117" fill="url(#card-foil-texture)" opacity=".7"/>
        </g>`;
    }
    static imageCache = new Map();
    toImageDataUri(style = "normal", cardFoil = "none", applyFoilTreatment = true) {
        const cacheKey = JSON.stringify([this.suit, this.rank, style, cardFoil, applyFoilTreatment]);
        if (Card.imageCache.has(cacheKey)) { return Card.imageCache.get(cacheKey); }
        const face = CardArt.face(this.suit, this.rank, style);
        const foil = Card.foilOverlay(cardFoil, applyFoilTreatment);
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