/**
 * SkyGuard Cargo Packer Logic
 * Ported from cargo_calculator.py - High Fidelity Version
 */

// Weight (kg) of the permanently installed technical kit in the AFT lower deck (C4):
// Spare nose wheel (1), spare main wheel (1), and jack (1) — by airline management decision.
// This applies to BOTH aircraft (UK75057 and UK75058).
const TECH_KIT_WEIGHT_KG = 300;

// Belly holds have no loading equipment — ground crew load every box by hand
// through the hatch, so a single box may not exceed this weight.
const LOWER_DECK_MAX_BOX_KG = 75;

// Сколько основания коробки должно опираться на ярус снизу. Требовать все 100 %
// слишком строго — свес на соседнюю коробку под сеткой это обычная практика, и
// жёсткое правило теряло до 13 мест на борт. Но центр тяжести обязан быть над
// опорой, иначе коробка опрокинется или повиснет.
const MIN_SUPPORT_FRACTION = 0.70;
// На столько коробка может выступать за опорную площадку при подборе места;
// фактический процент опоры всё равно проверяется отдельно.
const SUPPORT_OVERHANG_CM = 45;

// Продольная (повёрнутая) загрузка ULD разрешена мануалом только как LNG 1 и
// LNG 2 — максимум ДВЕ паллеты на борт, только Size Code A, и только если
// установлена система Ancra 83680-20 (1-62-010 / 1-63-121). На бортах
// OL0182-28833 и OL0182-32388 установлена 83680-13: продольной загрузки нет.
const MAX_LONGITUDINAL_ULD = 2;

const CONFIG = {
    AIRCRAFT_NAME: "Boeing 757-200 PCF",
    MAX_FUSELAGE_HEIGHT_CM: 205,
    // 1-62-101 Page 3 of 3: проём главной грузовой двери 136 x 85 in.
    DOOR_MAIN: { width: 345, height: 215 },
    DOOR_FWD_BELLY: { width: 140, height: 108 },
    DOOR_AFT_BELLY: { width: 140, height: 112 },

    PALLET_OPTIONS: {
        PAG: {
            code: "PAG",
            name: "PAG (High) - 15 positions",
            count: 15,
            length_cross: 301,  // real measured usable cm
            width_long: 209,    // real measured usable cm
            max_height: 205,
            tare_weight: 110,
            contour_start_height: 114.3,
            contour_mid_height: 174.5,
            width_base: 304.0,
            width_fuselage_start: 317.0,
            width_mid_taper: 223.0,
            width_top: 117.0,
            weight_limits: { 1: 2716, 8: 4264, 9: 4264 },
            default_weight: 2948
        },
        PMC: {
            code: "PMC",
            name: "PMC (Wide) - 13 positions",
            count: 13,
            length_cross: 301,  // real measured usable cm
            width_long: 229,    // real measured usable cm
            max_height: 205,
            tare_weight: 120,
            contour_start_height: 114.3,
            contour_mid_height: 174.5,
            width_base: 304.0,
            width_fuselage_start: 317.0,
            width_mid_taper: 223.0,
            width_top: 117.0,
            weight_limits: { 1: 2856, 6: 4652, 7: 4652 },
            default_weight: 3216
        }
    },

    LOWER_DECK: [
        {
            id: "FWD",
            name: "FWD HOLD",
            max_weight: 7142,
            door: { width: 140, height: 108 },
            floor_width_cm: 120,
            compartments: [
                {
                    id: "C1", name: "C1 (FWD)",
                    max_weight: 2470, max_volume: 5.2,
                    max_length_cm: 295, max_height_cm: 108,
                    obstacles: [{ l: 140, w: 72, h: 134, name: "Structural Block" }]
                },
                {
                    id: "C2", name: "C2 (FWD)",
                    max_weight: 4672, max_volume: 14.6,
                    max_length_cm: 560, max_height_cm: 108,
                    obstacles: [{ l: 97, w: 70, h: 27, name: "Corner Protrusion" }]
                }
            ]
        },
        {
            id: "AFT",
            name: "AFT HOLD",
            max_weight: 9079,
            door: { width: 140, height: 112 },
            floor_width_cm: 120,
            min_floor_width_cm: 90,
            compartments: [
                {
                    id: "C3", name: "C3 (AFT)",
                    max_weight: 3733, max_volume: 14.25,
                    max_length_cm: 440, max_height_cm: 112
                },
                {
                    id: "C4", name: "C4 (AFT)",
                    // max_weight reduced by TECH_KIT_WEIGHT_KG (300 kg) for permanently installed
                    // spare wheels and jack stored in the rear lower baggage compartment.
                    max_weight: 5306 - TECH_KIT_WEIGHT_KG, // = 5006 kg available for cargo
                    max_volume: 30.7,
                    // Structural obstacle occupies 238 cm at the START (nose side) of C4.
                    // Usable cargo length = 608 - 238 = 370 cm.
                    max_length_cm: 608 - 238, // = 370 cm usable
                    max_height_cm: 112,
                    obstacles: [{ l: 238, w: 72, h: 134, name: "Structural Block" }],
                    tech_kit_reserved_kg: TECH_KIT_WEIGHT_KG
                }
            ]
        }
    ],

    // ── ДЕРЕВЯННЫЕ ЕВРО-ПАЛЛЕТЫ ─────────────────────────────────────────────
    // Кладутся на базу ULD и поднимают груз на 15 см. Груз оказывается выше
    // бортика/сетки и может свешиваться на всю базу поддона, а не только на
    // «чистую» площадку. Плата за это — 15 см высоты и вес самого дерева.
    // Включается галочкой в шапке (options.euroPallets); выключено — поведение
    // полностью прежнее.
    EURO_PALLET: {
        lift_cm: 15,              // на сколько поднимается груз
        pallets_per_uld: 4,       // деревянных паллет на один ULD
        weight_each_kg: 25,       // вес одной деревянной паллеты
        footprint: {              // площадка, доступная при укладке на дерево
            PAG: { length_cross: 317, width_long: 223 },
            PMC: { length_cross: 317, width_long: 243 }
        }
    },

    // ── ПОВЁРНУТЫЕ ПАЛЛЕТЫ (НЕГАБАРИТ) ──────────────────────────────────────
    // Замки крепления идут по полу с постоянным шагом: 223 см под PAG (88")
    // и 244 см под PMC (96"). Обычный паллет ставится «223 вдоль борта,
    // 317 поперёк» и съедает ровно один шаг.
    //
    // Повёрнутый паллет ставится наоборот — 317 см вдоль борта. Сам поворот
    // площадку НЕ увеличивает (301×209 и 209×301 — один и тот же
    // прямоугольник). Выигрыш в двух других вещах:
    //   1) груз может свешиваться за край ВДОЛЬ борта — поперёк свешивать
    //      некуда, там обвод фюзеляжа;
    //   2) поперёк остаётся всего 209/229 см вместо 301, поэтому сужение
    //      фюзеляжа почти не режет высоту.
    //
    // Плата — занятая длина пола. Половину шага замков поделить нельзя,
    // поэтому занятое место округляется вверх до ПОЛУПОЗИЦИИ:
    //   пустой повёрнутый паллет 317 см  → 1,5 позиции
    //   груз 4 м (410 см пола)           → 2,0 позиции → 7 паллет вместо 15
    //   груз 5 м (510 см пола)           → 2,5 позиции → 6 паллет
    //   груз 6 м (610 см пола)           → 3,0 позиции → 5 паллет
    // Это ровно те «6-7 вместо 15», которые получаются на практике.
    LOCK_PITCH_CM: { PAG: 223, PMC: 244 },

    ROTATED_PALLET: {
        // Мануал называет это LONGITUDINAL ULD LOADING, позиции LNG 1 и LNG 2
        // (1-60-021: B.A. 904.5-1030.5 и 1030.5-1156.5, то есть по 126 in
        // пола на каждую). Предел веса на позицию LNG — 10000 lb / 4536 кг
        // (1-60-003), против 2948 кг на обычной позиции.
        max_gross_weight: 4536,
        max_cargo_length: 600,   // предельная длина груза вместе со свесом
        floor_base: 317,         // длина самого паллета по полу в повороте
        clearance: 10,           // зазор от свеса до соседней позиции
        // Под длинномер деревянные евро-паллеты кладут ВСЕГДА — иначе
        // крутить поддон нет смысла. Поэтому площадка повёрнутого поддона
        // это всегда полная база ULD, а не «чистые» 301×209/229, и груз
        // всегда поднят на 15 см (высота груза 190 см, +100 кг дерева).
        footprint: {
            PAG: { cross: 223, along: 317 },
            PMC: { cross: 243, along: 317 }
        }
    },

    AIRCRAFT_SPEC: {
        "UK75057": { name: "UK75057", max_gross_payload: 36513 },
        "UK75058": { name: "UK75058", max_gross_payload: 35818 }
    }
};

const FUSELAGE_PROFILES = {
    // Обводы сняты с Weight & Balance Manual B757-200PCF, 1-62-101 Page 2 of 3
    // (сечения главной палубы). Пол (top of conveying surface) WL 209.9,
    // потолок WL 294.7 = 215.4 см над полом.
    // Полуширина у пола: BL 62.7 на STA 345/1680, BL 64.3 на STA 423-1540.
    // Из снятых значений вычтена только 1.5 см (толщина линии чертежа):
    // это ГОЛЫЙ обвод борта. Зазор до обшивки вычитается отдельно, в
    // getFuselageWidthFromProfile, через SIDEWALL_CLEARANCE_CM.
    // NOSE/TAIL - узкое концевое сечение STA 345 / STA 1680.
    NOSE: [
        [0, 318.2], [10, 318.2], [20, 318.2], [30, 318.2], [40, 318.2], [50, 321.2], [60, 322.2],
        [70, 321.2], [80, 319.2], [90, 316.2], [100, 312.2], [110, 306.2], [120, 299.2],
        [130, 290.2], [134, 287.2], [140, 280.2], [149, 269.2], [153, 264.2], [160, 253.2],
        [170, 237.2], [180, 216.2], [190, 192.2], [200, 163.2], [205, 146.2]
    ],
    // MIDDLE - основное сечение STA 423-1540 (широкое).
    MIDDLE: [
        [0, 326.2], [10, 332.2], [20, 337.2], [30, 342.2], [40, 345.2], [50, 347.2], [60, 345.2],
        [70, 343.2], [80, 339.2], [90, 334.2], [100, 328.2], [110, 321.2], [120, 313.2],
        [130, 312.2], [134, 308.2], [140, 302.2], [149, 291.2], [153, 286.2], [160, 276.2],
        [170, 260.2], [180, 241.2], [190, 220.2], [200, 193.2], [205, 176.2]
    ],
    TAIL: [
        [0, 318.2], [10, 318.2], [20, 318.2], [30, 318.2], [40, 318.2], [50, 321.2], [60, 322.2],
        [70, 321.2], [80, 319.2], [90, 316.2], [100, 312.2], [110, 306.2], [120, 299.2],
        [130, 290.2], [134, 287.2], [140, 280.2], [149, 269.2], [153, 264.2], [160, 253.2],
        [170, 237.2], [180, 216.2], [190, 192.2], [200, 163.2], [205, 146.2]
    ]
};

// Pre-sort profiles once at module load so getFuselageWidthFromProfile doesn't sort on every call
Object.keys(FUSELAGE_PROFILES).forEach(k => FUSELAGE_PROFILES[k].sort((a, b) => a[0] - b[0]));

// Высота, с которой начинается РЕАЛЬНОЕ сужение грузовой кабины.
// По мануалу обвод начинает уходить уже с ~50 см, но по факту до этой высоты
// борт груз не ограничивает: ширину задаёт сама паллета (301 см чистой
// площадки, 317 см база под деревянными поддонами). Решение эксплуатанта.
// Поставить 0, чтобы вернуться к чистому обводу мануала.
const TAPER_START_CM = 150;

// Зазор до обшивки С КАЖДОЙ стороны. Мануал 1-63-121 Page 1 рекомендует
// 2 дюйма (5.08 см): "The minimum clearance to the ceiling and sidewall
// should be 2 inches". По решению эксплуатанта планируем по голому обводу.
// Поставить 5.08, чтобы вернуть запас мануала.
const SIDEWALL_CLEARANCE_CM = 0;

// Максимальная ширина сечения в зоне — ею ограничен груз ниже TAPER_START_CM.
const PROFILE_MAX_WIDTH = {};

function getFuselageWidthFromProfile(heightCm, zone) {
    const sorted = FUSELAGE_PROFILES[zone] || FUSELAGE_PROFILES.MIDDLE;
    const clear = 2 * SIDEWALL_CLEARANCE_CM;
    // Ниже начала сужения борт не ограничивает груз.
    if (heightCm <= TAPER_START_CM) {
        if (PROFILE_MAX_WIDTH[zone] === undefined)
            PROFILE_MAX_WIDTH[zone] = Math.max(...sorted.map(p => p[1]));
        return Math.max(0, PROFILE_MAX_WIDTH[zone] - clear);
    }
    if (heightCm <= sorted[0][0]) return Math.max(0, sorted[0][1] - clear);
    if (heightCm >= sorted[sorted.length - 1][0]) return Math.max(0, sorted[sorted.length - 1][1] - clear);
    for (let i = 0; i < sorted.length - 1; i++) {
        const [h0, w0] = sorted[i];
        const [h1, w1] = sorted[i + 1];
        if (heightCm >= h0 && heightCm <= h1) {
            const t = (heightCm - h0) / (h1 - h0);
            return Math.max(0, w0 + t * (w1 - w0) - clear);
        }
    }
    return 0;
}

class CargoItem {
    constructor(id, name, length, width, height, weight, count, allowTipping = false, noStack = false) {
        this.id = id;
        this.name = name;
        // Store raw dimensions explicitly so spread-clones pass correct values to packAircraft()
        this.length = length;
        this.width = width;
        this.height = height;
        this.dims = [length, width, height].sort((a, b) => a - b);
        this.originalDims = [length, width, height];
        this.weight = weight;
        this.count = count;
        this.allowTipping = allowTipping;
        this.noStack = noStack || false;
        this.volumeM3 = (length * width * height) / 1000000.0;
    }

    getVariants() {
        let variants = [];
        let possibleHeights = this.allowTipping ? Array.from(new Set(this.dims)) : [this.originalDims[2]];

        for (let h of possibleHeights) {
            let remDims = [...this.originalDims];
            let idx = remDims.indexOf(h);
            if (idx > -1) remDims.splice(idx, 1);
            else {
                let temp = [...this.dims];
                temp.splice(temp.indexOf(h), 1);
                remDims = temp;
            }
            let l = Math.max(...remDims);
            let w = Math.min(...remDims);
            variants.push({ l, w, h, weight: this.weight, name: this.name, ref: this });
        }
        return variants;
    }
}

class Pallet {
    constructor(id, config, opts = {}) {
        this.id = id;
        this.config = config;
        this.rotated = !!opts.rotated;
        // Повёрнутый паллет ставится в середину борта (в нос и хвост он не
        // влезает — там обвод), поэтому у него всегда зона MIDDLE.
        // По весу он стоит на 1,5-3 позициях, нагрузка распределяется на
        // бóльшую длину пола, поэтому предел берём как у усиленных позиций
        // (PAG 4264 кг, PMC 4652 кг) — решение загрузчика.
        this.maxGrossWeight = this.rotated
            ? (CONFIG.ROTATED_PALLET.max_gross_weight
               || Math.max(config.default_weight, ...Object.values(config.weight_limits)))
            : (config.weight_limits[id] || config.default_weight);
        this.tareWeight = config.tare_weight;
        this.woodWeight = config.euro_wood_weight || 0;   // деревянные евро-паллеты (0 если выкл.)
        this.maxNetWeight = this.maxGrossWeight - this.tareWeight - this.woodWeight;
        this.currentWeight = 0;
        this.currentHeight = 0;
        this.layers = [];

        if (this.rotated) this.zone = 'MIDDLE';
        else if (id === 1) this.zone = 'NOSE';
        else if ((config.code === "PMC" && id === 13) || (config.code === "PAG" && id === 15)) this.zone = 'TAIL';
        else this.zone = 'MIDDLE';

        if (this.rotated) {
            this.positions = 0;      // сколько замковых позиций занял (шаг 0,5)
            this.floorUsed = 0;      // занятая длина пола, см
            this.maxAlong = 0;       // самый длинный груз вдоль борта, см
            this.overhangMode = opts.overhangMode === 'one' ? 'one' : 'both';
        }
    }

    getFuselageWidth(heightCm) {
        // На евро-паллетах груз начинается на 15 см выше пола поддона,
        // поэтому обвод фюзеляжа берём по РЕАЛЬНОЙ высоте. Без евро lift = 0.
        const lift = this.config.euro_lift || 0;
        return Math.min(this.config.length_cross, getFuselageWidthFromProfile(heightCm + lift, this.zone));
    }

    remainingWeight() { return this.maxNetWeight - this.currentWeight; }
}

const Packer = {
    /**
     * Эффективный конфиг поддона. Без евро-паллет возвращает исходный объект
     * CONFIG.PALLET_OPTIONS[code] как есть. С евро-паллетами площадка
     * расширяется до базы ULD, высота груза уменьшается на 15 см, а вес
     * дерева вычитается из грузоподъёмности позиции.
     */
    resolveConfig: (configCode, options = {}) => {
        const base = CONFIG.PALLET_OPTIONS[configCode];
        if (!options.euroPallets) return base;
        const E = CONFIG.EURO_PALLET;
        const fp = E.footprint[configCode];
        if (!fp) return base;
        return {
            ...base,
            length_cross: fp.length_cross,
            width_long: fp.width_long,
            max_height: base.max_height - E.lift_cm,
            euro: true,
            euro_lift: E.lift_cm,
            euro_wood_weight: E.pallets_per_uld * E.weight_each_kg
        };
    },

    /**
     * Конфиг ПОВЁРНУТОГО поддона. Под длинномер деревянные поддоны кладут
     * всегда, поэтому площадка — всегда полная база ULD: 317 см вдоль борта
     * (опора под свес) и 223/243 см поперёк. Груз при этом поднят на 15 см,
     * значит высота груза 190 см и +100 кг дерева на поддон — независимо от
     * галочки евро-паллет в шапке.
     */
    resolveRotatedConfig: (configCode) => {
        const base = CONFIG.PALLET_OPTIONS[configCode];
        const R = CONFIG.ROTATED_PALLET;
        const E = CONFIG.EURO_PALLET;
        const fp = R.footprint[configCode];
        if (!base || !fp) return null;
        return {
            ...base,
            length_cross: fp.cross,   // поперёк борта
            width_long: fp.along,     // вдоль борта — опорная площадка
            max_height: base.max_height - E.lift_cm,
            euro: true,
            euro_lift: E.lift_cm,
            euro_wood_weight: E.pallets_per_uld * E.weight_each_kg,
            rotated: true,
            rotated_max_length: R.max_cargo_length,
            rotated_floor_base: R.floor_base,
            rotated_clearance: R.clearance
        };
    },

    // Занятые замковые позиции с округлением вверх до половины шага —
    // половину шага замков поделить нельзя.
    rotatedPositions: (floorNeedCm, pitchCm) =>
        Math.ceil((floorNeedCm / pitchCm) * 2) / 2,

    // Влезает ли место на ОБЫЧНЫЙ (неповёрнутый) поддон хоть в какой-то
    // ориентации, с учётом обвода фюзеляжа на своей высоте.
    fitsNormalPallet: (item, cfg) => item.getVariants().some(v => {
        if (v.h > cfg.max_height + 1e-6) return false;
        const fw = Math.min(cfg.length_cross,
            getFuselageWidthFromProfile(v.h + (cfg.euro_lift || 0), 'MIDDLE'));
        return (v.l <= fw + 1e-6 && v.w <= cfg.width_long + 1e-6) ||
               (v.w <= fw + 1e-6 && v.l <= cfg.width_long + 1e-6);
    }),

    // Влезает ли место на ПОВЁРНУТЫЙ поддон: длинная сторона идёт вдоль борта
    // (до rotated_max_length вместе со свесом), короткая — поперёк, в обвод.
    fitsRotatedPallet: (item, rcfg) => item.getVariants().some(v => {
        if (v.h > rcfg.max_height + 1e-6) return false;
        const along = Math.max(v.l, v.w), cross = Math.min(v.l, v.w);
        const fw = Math.min(rcfg.length_cross,
            getFuselageWidthFromProfile(v.h + (rcfg.euro_lift || 0), 'MIDDLE'));
        return along <= rcfg.rotated_max_length + 1e-6 && cross <= fw + 1e-6;
    }),

    // Check if item can physically pass through a door opening.
    // item.dims is sorted ascending [smallest, mid, largest].
    // For an item to fit through a door, its two smallest dimensions must
    // be <= the door's two dimensions (in some orientation).
    fitsThroughDoor: (item, door) => {
        const [i_min, i_mid] = item.dims; // item.dims sorted asc; largest dim is depth along cargo direction
        const d_min = Math.min(door.width, door.height);
        const d_max = Math.max(door.width, door.height);
        return i_min <= d_min && i_mid <= d_max;
    },

    calculateLayer: (pallet, variant) => {
        let checkHeight = pallet.currentHeight + variant.h;
        if (checkHeight > pallet.config.max_height) return null;

        let fuselageW = pallet.getFuselageWidth(checkHeight);
        let availCross = Math.min(pallet.config.length_cross, fuselageW);
        let availLong = pallet.config.width_long;

        if (availCross < Math.min(variant.l, variant.w)) return null;

        /**
         * Enhanced Two-Block Partitioning for Identical Rectangles
         * Tries various ways to split the area into two blocks and fill each with different orientations.
         */
        function tryPartition(dimCross, dimLong) {
            let bestSplit = { total: 0, meta: { main: { r: 0, c: 0 }, side: null } };

            // 1. Vertical Split: Primary grid on the left, rotated items on the right gap
            let colsV = Math.floor(availCross / dimCross);
            let rowsV = Math.floor(availLong / dimLong);
            if (colsV >= 1 && rowsV >= 1) {
                let totalV = colsV * rowsV;
                let remWidth = availCross - (colsV * dimCross);
                let sideV = null;
                if (remWidth >= dimLong && availLong >= dimCross) {
                    let sCols = Math.floor(remWidth / dimLong);
                    let sRows = Math.floor(availLong / dimCross);
                    sideV = { r: sRows, c: sCols, count: sCols * sRows };
                    totalV += sideV.count;
                }
                if (totalV > bestSplit.total) {
                    bestSplit = { total: totalV, meta: { main: { r: rowsV, c: colsV }, side: sideV } };
                }
            }

            // 2. Horizontal Split: Primary grid at the bottom, rotated items in the top gap
            let rowsH = Math.floor(availLong / dimLong);
            let colsH = Math.floor(availCross / dimCross);
            if (rowsH >= 1 && colsH >= 1) {
                let totalH = rowsH * colsH;
                let remLength = availLong - (rowsH * dimLong);
                let sideH = null;
                if (remLength >= dimCross && availCross >= dimLong) {
                    let sRows = Math.floor(remLength / dimCross);
                    let sCols = Math.floor(availCross / dimLong);
                    sideH = { r: sRows, c: sCols, count: sCols * sRows, type: 'HORIZONTAL' };
                    totalH += sideH.count;
                }
                if (totalH > bestSplit.total) {
                    bestSplit = { total: totalH, meta: { main: { r: rowsH, c: colsH }, side: sideH } };
                }
            }

            return bestSplit;
        }

        let a = tryPartition(variant.l, variant.w);
        let b = tryPartition(variant.w, variant.l);
        let best = a.total >= b.total ? { ...a, type: 'A' } : { ...b, type: 'B' };

        if (best.total === 0) return null;
        return {
            count: best.total,
            height: variant.h,
            weight: variant.weight,
            name: variant.name,
            meta: best.meta,
            orientType: best.type,
            dim_cross: best.type === 'A' ? variant.l : variant.w,
            dim_long: best.type === 'A' ? variant.w : variant.l
        };
    },

    // Simulates stacking a variant from the pallet's current height up to max_height,
    // re-checking calculateLayer at each successive z so fuselage taper (which shrinks
    // available width at greater height) is accounted for rather than assumed uniform.
    // Returns the true achievable total count and the first layer's result (what
    // actually gets applied this iteration).
    simulateFullStack: (pallet, item, variant) => {
        let h = pallet.currentHeight;
        let total = 0;
        let first = null;
        while (true) {
            const pseudoPallet = { config: pallet.config, currentHeight: h, getFuselageWidth: pallet.getFuselageWidth.bind(pallet) };
            let res = Packer.calculateLayer(pseudoPallet, variant);
            if (!res) break;
            total += res.count;
            if (!first) first = res;
            h += variant.h;
            if (item.noStack) break;
        }
        return { total, first };
    },

    // ─────────────────────────────────────────────────────────────────────
    //  MIXED-TIER PACKING CORE
    //
    //  Both the main-deck pallets and the belly compartments are packed as a
    //  stack of horizontal tiers, and a tier may hold SEVERAL different box
    //  types side by side. Previously one tier held one box type, so a single
    //  small carton consumed the entire footprint for its full height — which
    //  is why a 70 m³ manifest did not fit into a 250 m³ aircraft.
    //
    //  A "container" is anything with a floor and a ceiling:
    //    { crossWidth, longLength, maxHeight, currentHeight }
    //  where crossWidth may be a function of height (fuselage taper on a pallet)
    //  or a plain number (constant belly floor width).
    // ─────────────────────────────────────────────────────────────────────

    containerWidthAt: (container, z) =>
        typeof container.crossWidth === 'function' ? container.crossWidth(z) : container.crossWidth,

    // All footprints an item can present once a variant has fixed which
    // dimension points up: the other two may still be laid either way round.
    footprintsFor: (variant) => {
        if (variant.l === variant.w) return [{ w: variant.l, l: variant.w }];
        return [
            { w: variant.l, l: variant.w },   // long side across
            { w: variant.w, l: variant.l }    // long side along
        ];
    },

    // MaxRects free-space update: every free rectangle that the newly placed box
    // overlaps is cut into the (up to four) maximal rectangles that remain, then
    // rectangles fully contained in another are dropped. Keeping MAXIMAL — i.e.
    // overlapping — free rectangles is what lets the packer mix orientations in
    // one tier; a plain guillotine split loses roughly one box in five.
    rectContains: (inner, outer) =>
        inner.x >= outer.x - 1e-6 && inner.y >= outer.y - 1e-6 &&
        inner.x + inner.w <= outer.x + outer.w + 1e-6 &&
        inner.y + inner.l <= outer.y + outer.l + 1e-6,

    updateFreeRects: (freeList, used) => {
        const out = [];
        for (const fr of freeList) {
            const disjoint = used.x >= fr.x + fr.w - 1e-6 || used.x + used.w <= fr.x + 1e-6 ||
                             used.y >= fr.y + fr.l - 1e-6 || used.y + used.l <= fr.y + 1e-6;
            if (disjoint) { out.push(fr); continue; }
            if (used.x > fr.x + 1e-6)
                out.push({ x: fr.x, y: fr.y, w: used.x - fr.x, l: fr.l });
            if (used.x + used.w < fr.x + fr.w - 1e-6)
                out.push({ x: used.x + used.w, y: fr.y, w: fr.x + fr.w - used.x - used.w, l: fr.l });
            if (used.y > fr.y + 1e-6)
                out.push({ x: fr.x, y: fr.y, w: fr.w, l: used.y - fr.y });
            if (used.y + used.l < fr.y + fr.l - 1e-6)
                out.push({ x: fr.x, y: used.y + used.l, w: fr.w, l: fr.y + fr.l - used.y - used.l });
        }

        const kept = [];
        for (let i = 0; i < out.length; i++) {
            if (out[i].w < 0.01 || out[i].l < 0.01) continue;
            let redundant = false;
            for (let j = 0; j < out.length; j++) {
                if (i === j || out[j].w < 0.01 || out[j].l < 0.01) continue;
                if (Packer.rectContains(out[i], out[j])) {
                    // Identical rectangles contain each other — keep the first only.
                    if (!Packer.rectContains(out[j], out[i]) || j < i) { redundant = true; break; }
                }
            }
            if (!redundant) kept.push(out[i]);
        }
        return kept;
    },

    /**
     * Optimal regular layout for a run of IDENTICAL rectangles: a main grid plus
     * an optional 90°-rotated block in the leftover strip. For uniform cargo this
     * beats any incremental placement, so a tier is seeded with it.
     * Returns explicit { x, y, w, l } positions.
     */
    gridLayout: (availCross, availLong, fpA, fpB) => {
        let best = [];
        const consider = (dimCross, dimLong, rotCross, rotLong) => {
            const cols = Math.floor(availCross / dimCross);
            const rows = Math.floor(availLong / dimLong);
            if (cols < 1 || rows < 1) return;

            const layout = [];
            for (let r = 0; r < rows; r++)
                for (let c = 0; c < cols; c++)
                    layout.push({ x: c * dimCross, y: r * dimLong, w: dimCross, l: dimLong });

            // Rotated block in the strip left over across the container
            const remCross = availCross - cols * dimCross;
            if (rotCross > 0 && remCross >= rotCross && availLong >= rotLong) {
                const sCols = Math.floor(remCross / rotCross);
                const sRows = Math.floor(availLong / rotLong);
                for (let r = 0; r < sRows; r++)
                    for (let c = 0; c < sCols; c++)
                        layout.push({ x: cols * dimCross + c * rotCross, y: r * rotLong, w: rotCross, l: rotLong });
            }

            // Rotated block in the strip left over along the container
            const remLong = availLong - rows * dimLong;
            if (rotLong > 0 && remLong >= rotLong && availCross >= rotCross) {
                const sRows = Math.floor(remLong / rotLong);
                const sCols = Math.floor(availCross / rotCross);
                for (let r = 0; r < sRows; r++)
                    for (let c = 0; c < sCols; c++)
                        layout.push({ x: c * rotCross, y: rows * dimLong + r * rotLong, w: rotCross, l: rotLong });
            }

            if (layout.length > best.length) best = layout;
        };

        consider(fpA.w, fpA.l, fpB.w, fpB.l);
        if (fpB) consider(fpB.w, fpB.l, fpA.w, fpA.l);
        return best;
    },

    // Доля основания коробки, реально лежащая на опоре, и опёрт ли её центр.
    supportCheck: (pos, supportRects) => {
        const area = pos.w * pos.l;
        if (area <= 0) return { frac: 0, centred: false };
        let covered = 0;
        for (const r of supportRects) {
            const w = Math.min(pos.x + pos.w, r.x + r.w) - Math.max(pos.x, r.x);
            const l = Math.min(pos.y + pos.l, r.y + r.l) - Math.max(pos.y, r.y);
            if (w > 0 && l > 0) covered += w * l;
        }
        const cx = pos.x + pos.w / 2, cy = pos.y + pos.l / 2;
        const centred = supportRects.some(r =>
            cx >= r.x - 1e-6 && cx <= r.x + r.w + 1e-6 &&
            cy >= r.y - 1e-6 && cy <= r.y + r.l + 1e-6);
        return { frac: covered / area, centred };
    },

    // ─── ОПОРА ПОД ВЕРХНИМИ ЯРУСАМИ ──────────────────────────────────────
    // Ярус раньше укладывался так, будто под ним сплошной пол. Это неверно:
    // нижний ярус заполнен не полностью, и коробка могла встать над пустотой
    // (проверка опоры показывала места с 0 % опоры — они буквально висели
    // в воздухе). Теперь верхний ярус кладётся только на те площадки, которые
    // реально что-то держит.

    // Площадки, на которые можно ставить следующий ярус: верх коробок, которые
    // дотягиваются до потолка яруса. Коробка ниже яруса оставляет над собой
    // пустоту и опорой не считается.
    tierSupportRects: (tier) => {
        if (!tier || !tier.placements) return null;
        const top = tier.height;
        return tier.placements
            .filter(p => Math.abs(p.h - top) < 2.5)
            .map(p => ({ x: p.x, y: p.y, w: p.w, l: p.l }));
    },

    // Слияние соседних площадок в максимальные прямоугольники — иначе коробка
    // не сможет встать сразу на две стоящие рядом коробки снизу.
    mergeSupportRects: (rects, bounds) => {
        if (!rects || !rects.length) return [];

        const addAxis = (set, lo, hi) => { set.add(lo); set.add(hi); };
        const xs = new Set(), ys = new Set();
        addAxis(xs, bounds.x, bounds.x + bounds.w);
        addAxis(ys, bounds.y, bounds.y + bounds.l);
        for (const r of rects) { addAxis(xs, r.x, r.x + r.w); addAxis(ys, r.y, r.y + r.l); }

        const clip = (set, lo, hi) => Array.from(set)
            .filter(v => v >= lo - 1e-6 && v <= hi + 1e-6)
            .sort((a, b) => a - b)
            .filter((v, i, a) => i === 0 || v - a[i - 1] > 1e-6);
        const X = clip(xs, bounds.x, bounds.x + bounds.w);
        const Y = clip(ys, bounds.y, bounds.y + bounds.l);
        const nx = X.length - 1, ny = Y.length - 1;
        if (nx < 1 || ny < 1) return [];
        // На очень дробной сетке слияние не окупается — берём площадки как есть.
        if (nx * ny > 900) return rects.slice();

        const cov = [];
        for (let i = 0; i < nx; i++) {
            cov.push([]);
            const cx = (X[i] + X[i + 1]) / 2;
            for (let j = 0; j < ny; j++) {
                const cy = (Y[j] + Y[j + 1]) / 2;
                cov[i].push(rects.some(r =>
                    cx > r.x && cx < r.x + r.w && cy > r.y && cy < r.y + r.l));
            }
        }

        const out = [];
        // Проход 1: растём вправо, потом вниз. Проход 2: наоборот. Вместе они
        // дают все прямоугольники, которые нужны на практике.
        for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
            if (!cov[i][j]) continue;
            let i2 = i; while (i2 + 1 < nx && cov[i2 + 1][j]) i2++;
            let j2 = j;
            grow: while (j2 + 1 < ny) {
                for (let k = i; k <= i2; k++) if (!cov[k][j2 + 1]) break grow;
                j2++;
            }
            out.push({ x: X[i], y: Y[j], w: X[i2 + 1] - X[i], l: Y[j2 + 1] - Y[j] });

            let jj = j; while (jj + 1 < ny && cov[i][jj + 1]) jj++;
            let ii = i;
            grow2: while (ii + 1 < nx) {
                for (let k = j; k <= jj; k++) if (!cov[ii + 1][k]) break grow2;
                ii++;
            }
            out.push({ x: X[i], y: Y[j], w: X[ii + 1] - X[i], l: Y[jj + 1] - Y[j] });
        }

        const kept = [];
        for (let i = 0; i < out.length; i++) {
            if (out[i].w < 0.5 || out[i].l < 0.5) continue;
            let redundant = false;
            for (let j = 0; j < out.length; j++) {
                if (i === j) continue;
                if (Packer.rectContains(out[i], out[j]) &&
                    (!Packer.rectContains(out[j], out[i]) || j < i)) { redundant = true; break; }
            }
            if (!redundant) kept.push(out[i]);
        }
        return kept;
    },

    /**
     * Fills ONE tier of a container with a mix of box types.
     *
     * @param {Object} container  { crossWidth, longLength, maxHeight, currentHeight }
     * @param {number} tierHeight vertical space this tier consumes
     * @param {Array}  candidates [{ item, variant }] usable in this container
     * @param {Object} caps       { weightRemaining, grossRemaining, volumeRemaining }
     * @param {boolean} seedGrid  start from the optimal grid of the largest box type
     * @returns {Object|null} { placements, placedWeight, placedVolume, height, availCross }
     */
    fillTier: (container, tierHeight, candidates, caps, seedGrid, supportRects, supportRaw, existing) => {
        const topZ = container.currentHeight + tierHeight;
        if (topZ > container.maxHeight + 0.001) return null;

        // The usable width is the narrowest point the stack reaches, i.e. the
        // width at the TOP of the tier (matters where the fuselage tapers).
        const availCross = Packer.containerWidthAt(container, topZ);
        const availLong = container.longLength;
        if (availCross <= 0 || availLong <= 0) return null;

        // Biggest footprints first, so large boxes claim open floor before
        // small ones fragment it.
        const entries = candidates
            .filter(c => c.variant.h <= tierHeight + 0.001)
            .map(c => ({
                item: c.item,
                variant: c.variant,
                footprints: Packer.footprintsFor(c.variant),
                taken: 0
            }))
            .filter(e => e.footprints.some(fp => fp.w <= availCross && fp.l <= availLong))
            .sort((a, b) => {
                const areaA = a.variant.l * a.variant.w, areaB = b.variant.l * b.variant.w;
                if (areaB !== areaA) return areaB - areaA;
                return b.variant.h - a.variant.h;
            });

        if (!entries.length) return null;

        // Cargo is centred across the container, so any taper stays symmetric.
        const crossOffset = (Packer.containerWidthAt(container, 0) - availCross) / 2;

        // Пол первого яруса — вся площадка. Выше класть можно только туда, где
        // под коробкой действительно что-то стоит, иначе она повиснет в воздухе.
        // Опора в координатах этого яруса (сужение фюзеляжа сдвигает начало).
        // Для подбора места берутся СЛИТЫЕ площадки, а для измерения доли опоры —
        // исходные: слитые максимальные прямоугольники перекрываются, и сумма
        // их пересечений с коробкой считала бы опору дважды.
        const localSupport = supportRects
            ? supportRects.map(r => ({ x: r.x - crossOffset, y: r.y, w: r.w, l: r.l }))
            : null;
        const localRaw = supportRaw
            ? supportRaw.map(r => ({ x: r.x - crossOffset, y: r.y, w: r.w, l: r.l }))
            : localSupport;

        let free;
        if (localSupport) {
            // Площадки расширены на допустимый свес: коробка может чуть выступать
            // за опору, но доля опоры и положение центра проверяются в admit().
            const M = SUPPORT_OVERHANG_CM;
            free = localSupport
                .map(r => {
                    const x0 = Math.max(0, r.x - M), y0 = Math.max(0, r.y - M);
                    const x1 = Math.min(availCross, r.x + r.w + M);
                    const y1 = Math.min(availLong, r.y + r.l + M);
                    return { x: x0, y: y0, w: x1 - x0, l: y1 - y0 };
                })
                .filter(r => r.w > 0.5 && r.l > 0.5);
            if (!free.length) return null;
        } else {
            free = [{ x: 0, y: 0, w: availCross, l: availLong }];
        }

        // Добор: в ярусе уже стоят коробки — вычитаем их из свободного места.
        if (existing && existing.length) {
            for (const e of existing) {
                free = Packer.updateFreeRects(free,
                    { x: e.x - crossOffset, y: e.y, w: e.w, l: e.l });
            }
            if (!free.length) return null;
        }

        const placements = [];
        let placedWeight = 0, placedVolume = 0;

        // Stock is shared between entries of the same item (one entry per
        // variant), so track consumption per item as well as per entry.
        const usedPerItem = new Map();

        const admit = (e, pos) => {
            const unitVolume = (e.variant.l * e.variant.w * e.variant.h) / 1000000;
            const alreadyUsed = usedPerItem.get(e.item) || 0;
            if (e.item.count - alreadyUsed <= 0) return false;

            // Выше первого яруса коробка должна реально на чём-то стоять.
            if (localRaw) {
                const s = Packer.supportCheck(pos, localRaw);
                if (!s.centred || s.frac < MIN_SUPPORT_FRACTION) return false;
            }
            if (placedWeight + e.variant.weight > caps.weightRemaining + 0.001) return false;
            if (placedWeight + e.variant.weight > caps.grossRemaining + 0.001) return false;
            if (caps.volumeRemaining !== undefined &&
                placedVolume + unitVolume > caps.volumeRemaining + 1e-9) return false;

            placements.push({
                item: e.item,
                name: e.variant.name,
                x: crossOffset + pos.x,
                y: pos.y,
                w: pos.w,
                l: pos.l,
                h: e.variant.h,
                weight: e.variant.weight
            });
            free = Packer.updateFreeRects(free, pos);
            usedPerItem.set(e.item, alreadyUsed + 1);
            placedWeight += e.variant.weight;
            placedVolume += unitVolume;
            return true;
        };

        // Seed with the optimal regular grid of the largest box type. For a
        // uniform manifest this alone is the answer; for a mixed one the
        // remaining gaps are filled incrementally below.
        if (seedGrid) {
            const e = entries[0];
            // На верхних ярусах сетку раскладываем внутри опорной площадки,
            // а не по всему полу — иначе её коробки встанут над пустотой.
            const base = (supportRects || (existing && existing.length))
                ? free.slice().sort((a, b) => (b.w * b.l) - (a.w * a.l))[0]
                : { x: 0, y: 0, w: availCross, l: availLong };
            const fps = base ? e.footprints.filter(fp => fp.w <= base.w && fp.l <= base.l) : [];
            if (base && fps.length) {
                const layout = Packer.gridLayout(base.w, base.l, fps[0], fps[1] || fps[0])
                    .map(p => ({ ...p, x: p.x + base.x, y: p.y + base.y }));
                for (const pos of layout) if (!admit(e, pos)) break;
            }
        }

        let progress = true;
        while (progress) {
            progress = false;
            for (const e of entries) {
                if (e.item.count - (usedPerItem.get(e.item) || 0) <= 0) continue;

                // Best short-side fit over every free rectangle / orientation
                let best = null;
                for (let i = 0; i < free.length; i++) {
                    const fr = free[i];
                    for (const fp of e.footprints) {
                        if (fp.w > fr.w + 0.001 || fp.l > fr.l + 0.001) continue;
                        const leftover = Math.min(fr.w - fp.w, fr.l - fp.l);
                        if (!best || leftover < best.leftover) best = { idx: i, fp, leftover };
                    }
                }
                if (!best) continue;

                const fr = free[best.idx];
                if (!admit(e, { x: fr.x, y: fr.y, w: best.fp.w, l: best.fp.l })) continue;
                progress = true;
                break; // restart from the biggest box again
            }
        }

        if (!placements.length) return null;
        return { placements, placedWeight, placedVolume, height: tierHeight, availCross };
    },

    /**
     * Chooses the tier height that packs the most volume per centimetre of
     * stack height — stack height is the scarce resource — and returns that tier.
     *
     * @param {Function} variantFilter optional (item, variant) => boolean
     */
    buildBestTier: (container, items, caps, variantFilter, prevTier) => {
        const headroom = container.maxHeight - container.currentHeight;
        if (headroom <= 0) return null;

        // Опора под этот ярус: верх коробок предыдущего яруса, слитый в
        // максимальные прямоугольники (чтобы коробка могла встать сразу на две
        // соседние). Для первого яруса опора — весь пол.
        let supportRects = null, supportRaw = null;
        if (prevTier) {
            supportRaw = Packer.tierSupportRects(prevTier);
            if (!supportRaw || !supportRaw.length) return null;   // ставить не на что
            supportRects = Packer.mergeSupportRects(supportRaw, {
                x: 0, y: 0,
                w: Packer.containerWidthAt(container, 0),
                l: container.longLength
            });
            if (!supportRects.length) return null;
        }

        const candidates = [];
        const heightSet = new Set();
        for (const item of items) {
            if (item.count <= 0) continue;
            if (item.weight > caps.weightRemaining || item.weight > caps.grossRemaining) continue;
            for (const variant of item.getVariants()) {
                if (variant.h > headroom + 0.001) continue;
                if (variantFilter && !variantFilter(item, variant)) continue;
                candidates.push({ item, variant });
                heightSet.add(variant.h);
            }
        }
        if (!candidates.length) return null;

        // Trying every distinct height is wasteful on large manifests; a spread
        // of them finds the same answer in practice.
        let heights = Array.from(heightSet).sort((a, b) => b - a);
        if (heights.length > 24) {
            const step = heights.length / 24;
            const sampled = [];
            for (let i = 0; i < 24; i++) sampled.push(heights[Math.floor(i * step)]);
            heights = Array.from(new Set(sampled));
        }

        let best = null, bestScore = -1;
        for (const h of heights) {
            // Pools of candidates to try for this tier height:
            //  1) every variant that fits under h (mixed tiers, as before);
            //  2) only variants whose height is EXACTLY h.
            // Pool 2 matters when tipping is allowed: fillTier greedily places the
            // biggest footprint first, so a box laid flat (e.g. 135x120, h=100)
            // could crowd out the upright orientation (120x100, h=135) that fits
            // twice as many per tier — ticking "Tip OK" then made the load WORSE
            // (120x100x135 x150 on PAG: 30 instead of 60).
            // Tiers are chosen greedily, so a better first tier can occasionally
            // spoil later ones. Pool 2 is therefore only used in the 'exact' run,
            // and packAircraft keeps that run only when it is at least as good in
            // BOTH boxes and kg (see the wrapper at the top of packAircraft).
            const exact = container.exactHeightPool
                ? candidates.filter(c => Math.abs(c.variant.h - h) < 0.001) : [];
            const pools = (exact.length && exact.length < candidates.length) ? [candidates, exact] : [candidates];
            for (const pool of pools) {
                // Grid-seeded and free-form fills win in different situations
                // (uniform vs. mixed cargo), so try both and keep the fuller tier.
                for (const seedGrid of [true, false]) {
                    const tier = Packer.fillTier(container, h, pool, caps, seedGrid, supportRects, supportRaw);
                    if (!tier) continue;
                    const score = tier.placedVolume / h;   // m³ gained per cm of height
                    if (score > bestScore) { bestScore = score; best = tier; }
                }
            }
        }
        return best;
    },

    // Groups a tier's individual placements into per-box-type rows for reports.
    summariseTier: (placements) => {
        const byType = new Map();
        for (const pl of placements) {
            const key = `${pl.name}_${pl.w}x${pl.l}x${pl.h}`;
            if (byType.has(key)) byType.get(key).count++;
            else byType.set(key, { name: pl.name, w: pl.w, l: pl.l, h: pl.h, weight: pl.weight, count: 1 });
        }
        return Array.from(byType.values()).sort((a, b) => b.count - a.count);
    },

    // ─────────────────────────────────────────────────────────────────────
    //  ПОВЁРНУТЫЙ ПАЛЛЕТ — УКЛАДКА ПОЛОСАМИ
    //
    //  Длинномер кладётся вдоль борта и свешивается за край поддона. Висящий
    //  конец ничем не поддержан, поэтому в одной полосе поперёк может лежать
    //  только ОДНО место: каждое место обязано накрывать опорную площадку
    //  поддона. Полосы набираются поперёк борта (209/229 см), полосы
    //  складываются в ярусы по высоте — так же, как это делают грузчики.
    //
    //  Свес: 'both' — груз по центру, свешивается с двух сторон симметрично;
    //        'one'  — груз прижат к одному краю, свешивается в одну сторону.
    //  На занятую длину пола режим не влияет, только на геометрию.
    // ─────────────────────────────────────────────────────────────────────
    fillRotatedTier: (pallet, tierHeight, candidates, caps, supportRaw) => {
        const cfg = pallet.config;
        const topZ = pallet.currentHeight + tierHeight;
        if (topZ > cfg.max_height + 0.001) return null;

        const availCross = pallet.getFuselageWidth(topZ);
        const maxLen = cfg.rotated_max_length;
        const supported = cfg.width_long;
        if (availCross <= 0) return null;

        const entries = [];
        for (const c of candidates) {
            if (c.variant.h > tierHeight + 0.001) continue;
            const along = Math.max(c.variant.l, c.variant.w);
            const cross = Math.min(c.variant.l, c.variant.w);
            if (along > maxLen + 1e-6) continue;
            if (cross > availCross + 1e-6) continue;
            entries.push({ item: c.item, variant: c.variant, along, cross });
        }
        if (!entries.length) return null;

        // Самые объёмные полосы первыми — они задают занятую длину пола,
        // и рядом с ними выгоднее доложить что-то ещё, а не наоборот.
        entries.sort((a, b) => (b.along * b.cross) - (a.along * a.cross));

        const placements = [];
        let used = 0, placedWeight = 0, placedVolume = 0;
        const usedPerItem = new Map();

        let progress = true;
        while (progress) {
            progress = false;
            for (const e of entries) {
                const taken = usedPerItem.get(e.item) || 0;
                if (e.item.count - taken <= 0) continue;
                if (used + e.cross > availCross + 1e-6) continue;
                if (placedWeight + e.variant.weight > caps.weightRemaining + 0.001) continue;
                if (placedWeight + e.variant.weight > caps.grossRemaining + 0.001) continue;

                placements.push({
                    item: e.item,
                    name: e.variant.name,
                    xRaw: used,
                    y: 0,                     // окончательный y ставится ниже
                    w: e.cross,
                    l: e.along,
                    h: e.variant.h,
                    weight: e.variant.weight,
                    overhang: Math.max(0, e.along - supported)
                });
                used += e.cross;
                usedPerItem.set(e.item, taken + 1);
                placedWeight += e.variant.weight;
                placedVolume += (e.along * e.cross * e.variant.h) / 1000000;
                progress = true;
                break;
            }
        }
        if (!placements.length) return null;

        // Начало координат вдоль борта — передний край ОПОРНОЙ площадки
        // поддона, то есть y ∈ [0, supported] это сам поддон. Свес уходит за
        // эти границы: при одностороннем режиме только вперёд (y = 0), при
        // двустороннем симметрично в минус и в плюс.
        const crossOffset = (availCross - used) / 2;
        const maxAlong = placements.reduce((m, p) => Math.max(m, p.l), 0);
        for (const p of placements) {
            p.x = crossOffset + p.xRaw;
            delete p.xRaw;
            p.y = pallet.overhangMode === 'one'
                ? 0                            // прижат к одному краю
                : (supported - p.l) / 2;       // по центру, свес с двух сторон
        }

        // Выше первого яруса полоса должна лежать на полосах снизу. Обычно они
        // совпадают сами (лента всегда сплошная и по центру), но верхний ярус
        // может оказаться шире нижнего — тогда края повиснут.
        let kept = placements;
        if (supportRaw && supportRaw.length) {
            kept = placements.filter(p => {
                const s = Packer.supportCheck(p, supportRaw);
                return s.centred && s.frac >= MIN_SUPPORT_FRACTION;
            });
            if (!kept.length) return null;
            if (kept.length !== placements.length) {
                placedWeight = kept.reduce((a, p) => a + p.weight, 0);
                placedVolume = kept.reduce((a, p) => a + (p.l * p.w * p.h) / 1000000, 0);
            }
        }

        return {
            placements: kept, placedWeight, placedVolume,
            height: tierHeight, availCross,
            maxAlong: kept.reduce((m, p) => Math.max(m, p.l), 0)
        };
    },

    // Подбирает высоту яруса повёрнутого паллета по тому же принципу, что и
    // buildBestTier: максимум объёма на сантиметр высоты стопки.
    buildBestRotatedTier: (pallet, items, caps, prevTier) => {
        const headroom = pallet.config.max_height - pallet.currentHeight;
        if (headroom <= 0) return null;

        const supportRaw = prevTier ? Packer.tierSupportRects(prevTier) : null;
        if (prevTier && (!supportRaw || !supportRaw.length)) return null;

        const candidates = [];
        const heightSet = new Set();
        for (const item of items) {
            if (item.count <= 0) continue;
            if (item.weight > caps.weightRemaining || item.weight > caps.grossRemaining) continue;
            for (const variant of item.getVariants()) {
                if (variant.h > headroom + 0.001) continue;
                candidates.push({ item, variant });
                heightSet.add(variant.h);
            }
        }
        if (!candidates.length) return null;

        let best = null, bestScore = -1;
        for (const h of Array.from(heightSet).sort((a, b) => b - a)) {
            const tier = Packer.fillRotatedTier(pallet, h, candidates, caps, supportRaw);
            if (!tier) continue;
            const score = tier.placedVolume / h;
            if (score > bestScore) { bestScore = score; best = tier; }
        }
        return best;
    },

    // Что реально загружено в план — для сравнения вариантов между собой.
    // chg — chargeable weight по правилу IATA 1:6000 (max из фактического и
    // объёмного веса каждого места). Это единственная метрика, которая
    // честно сравнивает «12 тонн мелочи» с «лёгким, но огромным негабаритом».
    loadTally: (r) => {
        const VOL_KG_PER_M3 = 1000000 / 6000;   // ≈166,7 кг/м³
        let boxes = 0, kg = 0, vol = 0, chg = 0;
        const add = (pieceKg, pieceVol, n = 1) => {
            kg += pieceKg * n; vol += pieceVol * n;
            chg += Math.max(pieceKg, pieceVol * VOL_KG_PER_M3) * n;
        };
        r.pallets.forEach(p => {
            p.layers.forEach(l => {
                boxes += (l.count || 0);
                if (l.placements && l.placements.length)
                    l.placements.forEach(pl => add(pl.weight, (pl.w * pl.l * pl.h) / 1000000));
                else if (l.dim_cross && l.dim_long && l.height && l.count)
                    add(l.weight, (l.dim_cross * l.dim_long * l.height) / 1000000, l.count);
            });
        });
        r.lowerDeck.forEach(h => h.compartments.forEach(c =>
            c.items.forEach(i => { boxes += i.count; add(i.weight, (i.l * i.w * i.h) / 1000000, i.count); })
        ));
        return { boxes, kg, vol, chg };
    },

    packAircraft: (configCode, cargoItems, options = {}) => {
        // ── ЕВРО-ПАЛЛЕТЫ «АВТО»: часть позиций на евро-паллетах, часть на обычных ──
        // Перебираем, сколько позиций ставить на евро-паллеты (0..N), и берём
        // вариант с наибольшим весом загруженного груза (приоритет — вес),
        // затем больше мест, затем меньше евро-паллет (меньше дерева).
        if (options.euroAuto && options._euroK === undefined) {
            const N = CONFIG.PALLET_OPTIONS[configCode].count;
            let bestRes = null, bestS = null;
            for (let k = 0; k <= N; k++) {
                const r = Packer.packAircraft(configCode, cargoItems,
                    { ...options, euroPallets: false, _euroK: k });
                const s = Packer.loadTally(r);
                const e = r.floor.euroCount || 0;
                const better = !bestS || s.kg > bestS.kg + 1e-6 ||
                    (Math.abs(s.kg - bestS.kg) <= 1e-6 && (s.boxes > bestS.boxes ||
                     (s.boxes === bestS.boxes && e < bestS.e)));
                if (better) { bestS = { ...s, e }; bestRes = r; }
            }
            return bestRes;
        }
        // ── СКОЛЬКО ПОВЁРНУТЫХ ПАЛЛЕТ СТАВИТЬ ───────────────────────────
        // Повёрнутый паллет съедает 1,5-3 позиции, поэтому «поставить все,
        // какие можно» нередко выбрасывает с борта тонны обычного груза.
        // Поэтому перебираем число повёрнутых паллет от 0 и берём вариант с
        // наибольшим chargeable weight (1:6000) — он сам балансирует тяжёлое
        // против объёмного; при равенстве — больше кг, затем больше мест.
        // Ноль всегда среди вариантов, поэтому включённая галочка не может
        // дать план хуже выключенной.
        if (options.rotatedPallets && options._rotBudget === undefined) {
            // Перебор идёт ровно в тех же условиях, что и финальный расчёт
            // (с обоими режимами ярусов), иначе выбранный бюджет может
            // оказаться хуже нулевого.
            const probe = Packer.packAircraft(configCode, cargoItems, { ...options, _rotBudget: MAX_LONGITUDINAL_ULD });
            const maxRot = probe.floor.rotatedCount;
            if (!maxRot) return probe;   // негабарита нет — это и есть вариант «0»

            const better = (s, t) => (s.chg - t.chg > 1e-6) ||
                (Math.abs(s.chg - t.chg) <= 1e-6 && (s.kg - t.kg > 1e-6 ||
                 (Math.abs(s.kg - t.kg) <= 1e-6 && s.boxes > t.boxes)));

            let bestRes = probe, bestScore = Packer.loadTally(probe);
            for (let k = maxRot - 1; k >= 0; k--) {
                const r = Packer.packAircraft(configCode, cargoItems, { ...options, _rotBudget: k });
                const s = Packer.loadTally(r);
                if (better(s, bestScore)) { bestScore = s; bestRes = r; }
            }
            return bestRes;
        }

        // Two tier-building modes (see buildBestTier): 'classic' is exactly the
        // build 4.1 behaviour; 'exact' additionally tries single-orientation
        // tiers. The 'exact' result replaces 'classic' ONLY if it loads at least
        // as many boxes AND at least as many kg, and strictly more of one —
        // so switching this on can never make a load plan worse than 4.1.
        if (!options._tierMode) {
            const classic = Packer.packAircraft(configCode, cargoItems, { ...options, _tierMode: 'classic' });
            const exact = Packer.packAircraft(configCode, cargoItems, { ...options, _tierMode: 'exact' });
            const tally = (r) => {
                let boxes = 0, kg = 0;
                r.pallets.forEach(p => { kg += p.currentWeight; p.layers.forEach(l => boxes += (l.count || 0)); });
                r.lowerDeck.forEach(h => h.compartments.forEach(c => {
                    kg += c.weight; c.items.forEach(i => boxes += i.count);
                }));
                return { boxes, kg };
            };
            const a = tally(classic), b = tally(exact);
            const exactWins = b.boxes >= a.boxes && b.kg >= a.kg - 1e-6 && (b.boxes > a.boxes || b.kg > a.kg + 1e-6);
            return exactWins ? exact : classic;
        }
        const config = Packer.resolveConfig(configCode, options);
        const aircraftId = options.aircraftId || "UK75057";
        const maxGrossLimit = CONFIG.AIRCRAFT_SPEC[aircraftId]?.max_gross_payload || 999999;
        const mainDeckOnlyGlobal = options.mainDeckOnly || false;

        // Главная палуба считается не «15 поддонов», а бюджетом ДЛИНЫ ПОЛА:
        // шаг замков × число позиций. Обычный поддон съедает один шаг,
        // повёрнутый — 1,5 шага и больше (см. CONFIG.ROTATED_PALLET).
        const pitch = CONFIG.LOCK_PITCH_CM[configCode] || 223;
        const totalFloor = config.count * pitch;
        const rotCfg = options.rotatedPallets ? Packer.resolveRotatedConfig(configCode) : null;
        let floorUsed = 0;
        let rotatedPallets = [];
        let currentTotalGross = 0;

        // --- PRE-PROCESS: GROUP & CLASSIFY ITEMS ---
        let groupedItemsMap = new Map();
        for (let i of cargoItems) {
            if (i.count <= 0) continue;
            let key = `${i.length}_${i.width}_${i.height}_${i.weight}_${i.priority || false}_${i.noStack || false}_${i.allowTipping || false}_${i.mainDeckOnly || false}_${i.lowerDeckOnly || false}_${i.mode || 'AUTO'}`;
            if (groupedItemsMap.has(key)) {
                groupedItemsMap.get(key).count += i.count;
            } else {
                groupedItemsMap.set(key, { ...i });
            }
        }
        
        let workingItems = Array.from(groupedItemsMap.values()).map(i => {
            const item = new CargoItem(i.id, i.name, i.length, i.width, i.height, i.weight, i.count, i.allowTipping, i.noStack);
            item.priority = i.priority || false;
            item.mode = i.mode || 'AUTO';   // AUTO | STD | EURO | ROT
            // Евро-паллеты и повёрнутые — это схемы главной палубы
            item.mainDeckOnly = (i.mainDeckOnly || item.mode === 'EURO' || item.mode === 'ROT') || false;
            item.lowerDeckOnly = i.lowerDeckOnly || false;
            return item;
        });

        // --- PASS 0: ПОВЁРНУТЫЕ ПАЛЛЕТЫ ПОД НЕГАБАРИТ ---
        // Берём только те места, которые на обычный поддон не встают ни в
        // какой ориентации, но встают на повёрнутый. Поэтому включение
        // галочки не может ухудшить план: она только добавляет то, что иначе
        // осталось бы в остатке.
        if (rotCfg) {
            const euroProbe = options._euroK > 0 ? Packer.resolveConfig(configCode, { euroPallets: true }) : null;
            const oversize = workingItems.filter(i =>
                i.count > 0 &&
                !i.lowerDeckOnly &&
                i.mode !== 'STD' && i.mode !== 'EURO' &&
                Packer.fitsThroughDoor(i, CONFIG.DOOR_MAIN) &&
                Packer.fitsRotatedPallet(i, rotCfg) &&
                (i.mode === 'ROT' ||
                 (!Packer.fitsNormalPallet(i, config) &&
                  !(euroProbe && Packer.fitsNormalPallet(i, euroProbe)))));

            // Тару на этом этапе резервируем по максимуму позиций — это
            // консервативно; точное число ULD известно только после прохода.
            let provisionalGross = config.count * (config.tare_weight + (config.euro_wood_weight || 0));
            const minPositions = Packer.rotatedPositions(rotCfg.rotated_floor_base, pitch);
            let rid = 0;

            const budget = options._rotBudget === undefined ? MAX_LONGITUDINAL_ULD
                : Math.min(options._rotBudget, MAX_LONGITUDINAL_ULD);
            while (oversize.some(i => i.count > 0)) {
                if (rotatedPallets.length >= budget) break;
                const availPositions = Math.floor(((totalFloor - floorUsed) / pitch) * 2) / 2;
                if (availPositions < minPositions) break;

                // Длиннее, чем осталось свободного пола, брать нельзя.
                const maxLenThis = Math.min(rotCfg.rotated_max_length,
                    availPositions * pitch - rotCfg.rotated_clearance);
                const palletCfg = { ...rotCfg, rotated_max_length: maxLenThis };
                const p = new Pallet(`R${++rid}`, palletCfg,
                    { rotated: true, overhangMode: options.overhangMode });

                while (true) {
                    if (!oversize.some(i => i.count > 0)) break;
                    if (provisionalGross >= maxGrossLimit) break;
                    if (p.currentHeight >= palletCfg.max_height) break;

                    const caps = {
                        weightRemaining: p.remainingWeight(),
                        grossRemaining: maxGrossLimit - provisionalGross
                    };
                    if (caps.weightRemaining <= 0 || caps.grossRemaining <= 0) break;

                    const tier = Packer.buildBestRotatedTier(p, oversize, caps,
                        p.layers.length ? p.layers[p.layers.length - 1] : null);
                    if (!tier) break;

                    let closePallet = false;
                    for (const pl of tier.placements) {
                        pl.item.count -= 1;
                        if (pl.item.noStack) closePallet = true;
                    }
                    p.currentWeight += tier.placedWeight;
                    provisionalGross += tier.placedWeight;
                    p.maxAlong = Math.max(p.maxAlong, tier.maxAlong);

                    const contents = Packer.summariseTier(tier.placements);
                    const dominant = contents[0];
                    p.layers.push({
                        box_name: contents.length > 1 ? `Mixed — ${contents.length} types` : dominant.name,
                        count: tier.placements.length,
                        height: tier.height,
                        z_start: p.currentHeight,
                        z_end: p.currentHeight + tier.height,
                        weight: dominant.weight,
                        total_weight: tier.placedWeight,
                        placements: tier.placements.map(pl => ({
                            name: pl.name, x: pl.x, y: pl.y, w: pl.w, l: pl.l, h: pl.h,
                            weight: pl.weight, overhang: pl.overhang
                        })),
                        contents,
                        avail_cross: tier.availCross,
                        rotated: true,
                        meta: { main: { r: 0, c: 0 }, side: null },
                        orient_type: 'R',
                        dim_cross: dominant.w,
                        dim_long: dominant.l
                    });

                    p.currentHeight += tier.height;
                    if (closePallet) p.currentHeight = palletCfg.max_height;
                }

                // Ничего не влезло — дальше тоже не влезет, иначе вечный цикл.
                if (!p.layers.length) break;

                const floorNeed = Math.max(rotCfg.rotated_floor_base,
                    p.maxAlong + rotCfg.rotated_clearance);
                p.positions = Packer.rotatedPositions(floorNeed, pitch);
                p.floorUsed = p.positions * pitch;
                floorUsed += p.floorUsed;
                rotatedPallets.push(p);
            }
        }

        // Classification helper — mirrors Packer.fitsThroughDoor logic
        const fitsInAnyLowerDoor = (item) => {
            return CONFIG.LOWER_DECK.some(hold => {
                const [i_min, i_mid] = item.dims; // sorted asc; we check two smallest vs door opening
                const d_min = Math.min(hold.door.width, hold.door.height);
                const d_max = Math.max(hold.door.width, hold.door.height);
                return i_min <= d_min && i_mid <= d_max;
            });
        };

        // Split items based on where they CAN and SHOULD go
        const mustMainItems = workingItems.filter(i => !i.lowerDeckOnly && (i.mainDeckOnly || !fitsInAnyLowerDoor(i)));
        const flexibleItems = workingItems.filter(i => !i.mainDeckOnly && !i.lowerDeckOnly && fitsInAnyLowerDoor(i));
        const mustLowerItems = workingItems.filter(i => i.lowerDeckOnly && fitsInAnyLowerDoor(i));

        // Sorting for Main Deck: Big volume first
        const sortForMain = (items) => items.sort((a, b) => {
            if (a.priority !== b.priority) return a.priority ? -1 : 1;
            return b.volumeM3 - a.volumeM3;
        });

        // --- PASS 1: PACK ON MAIN DECK ---
        // Обычных поддонов влезает столько, сколько целых шагов замков
        // осталось после повёрнутых.
        const normalCount = Math.max(0, Math.floor((totalFloor - floorUsed) / pitch));
        let pallets = [];
        // Смесь: первые k позиций (от середины борта к краям) — на евро-паллетах
        const euroSet = new Set();
        let euroCfgMix = null;
        if (options._euroK > 0) {
            euroCfgMix = Packer.resolveConfig(configCode, { euroPallets: true });
            const mid = (normalCount + 1) / 2;
            Array.from({ length: normalCount }, (_, x) => x + 1)
                .sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b)
                .slice(0, options._euroK)
                .forEach(id => euroSet.add(id));
        }
        for (let i = 1; i <= normalCount; i++) {
            pallets.push(new Pallet(i, euroSet.has(i) ? euroCfgMix : config));
        }
        // Повёрнутые идут в конец списка: на их опорную площадку (301×209)
        // обычные проходы могут доложить груз сверху стандартным способом.
        pallets.push(...rotatedPallets);

        // Тара считается по РЕАЛЬНОМУ числу ULD: повёрнутый паллет занимает
        // 1,5+ позиции, но сам он один, поэтому поддонов на борту меньше.
        // У повёрнутых своя тара — под ними дерево есть всегда.
        const uldTare = config.tare_weight + (config.euro_wood_weight || 0);
        const rotTare = rotCfg ? rotCfg.tare_weight + (rotCfg.euro_wood_weight || 0) : 0;
        const totalTare = pallets.filter(p => !p.rotated).reduce((a, p) => a + p.tareWeight + p.woodWeight, 0)
            + rotatedPallets.length * rotTare;
        currentTotalGross = totalTare
            + rotatedPallets.reduce((a, p) => a + p.currentWeight, 0);

        const packToPallets = (targetItems) => {
            sortForMain(targetItems);
            for (let p of pallets) {
                // Схема груза: STD — обычная позиция, EURO — евро-паллет,
                // ROT — повёрнутый паллет, AUTO — любая.
                const modeOK = (it) => {
                    const m = it.mode || 'AUTO';
                    if (m === 'ROT') return !!p.rotated;
                    if (m === 'EURO') return !p.rotated && !!p.config.euro;
                    if (m === 'STD') return !p.rotated && !p.config.euro;
                    return true;
                };
                const elig = targetItems.filter(modeOK);
                // A pallet is a container whose usable width shrinks with height
                // because of the fuselage taper.
                const container = {
                    crossWidth: (z) => Math.min(p.config.length_cross, p.getFuselageWidth(z)),
                    longLength: p.config.width_long,
                    maxHeight: p.config.max_height,
                    currentHeight: p.currentHeight,
                    exactHeightPool: options._tierMode === 'exact'
                };

                while (true) {
                    if (elig.every(x => x.count === 0)) break;
                    if (currentTotalGross >= maxGrossLimit) break;
                    if (p.currentHeight >= p.config.max_height) break;

                    container.currentHeight = p.currentHeight;
                    const caps = {
                        weightRemaining: p.remainingWeight(),
                        grossRemaining: maxGrossLimit - currentTotalGross
                    };
                    if (caps.weightRemaining <= 0 || caps.grossRemaining <= 0) break;

                    // Only boxes that clear the main cargo door. Выше первого яруса
                    // класть можно только на опору предыдущего — см. buildBestTier.
                    const tier = Packer.buildBestTier(container, elig, caps,
                        (item) => Packer.fitsThroughDoor(item, CONFIG.DOOR_MAIN),
                        p.layers.length ? p.layers[p.layers.length - 1] : null);
                    if (!tier) break;

                    // Commit: consume stock, weight and stack height
                    let closePallet = false;
                    for (const pl of tier.placements) {
                        pl.item.count -= 1;
                        if (pl.item.noStack) closePallet = true;
                    }

                    p.currentWeight += tier.placedWeight;
                    currentTotalGross += tier.placedWeight;

                    const contents = Packer.summariseTier(tier.placements);
                    const dominant = contents[0];

                    p.layers.push({
                        box_name: contents.length > 1 ? `Mixed — ${contents.length} types` : dominant.name,
                        count: tier.placements.length,
                        height: tier.height,
                        z_start: p.currentHeight,
                        z_end: p.currentHeight + tier.height,
                        weight: dominant.weight,
                        total_weight: tier.placedWeight,
                        placements: tier.placements.map(pl => ({
                            name: pl.name, x: pl.x, y: pl.y, w: pl.w, l: pl.l, h: pl.h, weight: pl.weight
                        })),
                        contents,
                        avail_cross: tier.availCross,
                        meta: { main: { r: 0, c: 0 }, side: null },
                        orient_type: dominant.w >= dominant.l ? 'A' : 'B',
                        dim_cross: dominant.w,
                        dim_long: dominant.l
                    });

                    p.currentHeight += tier.height;
                    if (closePallet) p.currentHeight = p.config.max_height;
                }
            }
        };

        // ── ДОБОР СВОБОДНОГО ПОЛА В УЖЕ НАЧАТЫХ ЯРУСАХ ──────────────────
        // Основной проход жадный: ярус набирается один раз и больше не
        // пересматривается. Если в ярусе осталась свободная площадь (например,
        // на поддоне стоит одна коробка высотой 116 см, а пол пустой), то груз,
        // оставшийся «за бортом», туда не попадал. Здесь мы возвращаемся к уже
        // выложенным ярусам и ставим в свободное место оставшиеся коробки —
        // с теми же проверками: контур фюзеляжа, опора снизу, вес, дверь,
        // высота не больше высоты яруса (чтобы не трогать ярусы выше).
        const fillGaps = (targetItems) => {
            let added = 0;
            for (const p of pallets) {
                if (p.rotated) continue;
                const modeOK = (it) => {
                    const m = it.mode || 'AUTO';
                    if (m === 'ROT') return false;
                    if (m === 'EURO') return !!p.config.euro;
                    if (m === 'STD') return !p.config.euro;
                    return true;
                };
                for (let li = 0; li < p.layers.length; li++) {
                    const layer = p.layers[li];
                    const isTop = li === p.layers.length - 1;
                    const container = {
                        crossWidth: (z) => Math.min(p.config.length_cross, p.getFuselageWidth(z)),
                        longLength: p.config.width_long,
                        maxHeight: layer.z_start + layer.height,
                        currentHeight: layer.z_start,
                        exactHeightPool: false
                    };
                    const caps = {
                        weightRemaining: p.remainingWeight(),
                        grossRemaining: maxGrossLimit - currentTotalGross
                    };
                    if (caps.weightRemaining <= 0 || caps.grossRemaining <= 0) continue;

                    const candidates = [];
                    for (const item of targetItems) {
                        if (item.count <= 0 || !modeOK(item)) continue;
                        if (item.weight > caps.weightRemaining || item.weight > caps.grossRemaining) continue;
                        // noStack: безопасно только на верхнем ярусе, и тогда поддон закрывается
                        if (item.noStack && !isTop) continue;
                        if (!Packer.fitsThroughDoor(item, CONFIG.DOOR_MAIN)) continue;
                        for (const variant of item.getVariants()) {
                            if (variant.h > layer.height + 0.001) continue;
                            candidates.push({ item, variant });
                        }
                    }
                    if (!candidates.length) continue;

                    let supportRects = null, supportRaw = null;
                    if (li > 0) {
                        const prev = p.layers[li - 1];
                        supportRaw = Packer.tierSupportRects({ height: prev.height, placements: prev.placements });
                        if (!supportRaw || !supportRaw.length) continue;
                        supportRects = Packer.mergeSupportRects(supportRaw, {
                            x: 0, y: 0,
                            w: Packer.containerWidthAt(container, 0),
                            l: container.longLength
                        });
                        if (!supportRects.length) continue;
                    }

                    // Каждый вариант (с выделением по одному ярусу) — пробуем оба режима
                    let best = null;
                    for (const seedGrid of [false, true]) {
                        const t = Packer.fillTier(container, layer.height, candidates, caps,
                            seedGrid, supportRects, supportRaw, layer.placements);
                        if (t && (!best || t.placedVolume > best.placedVolume)) best = t;
                    }
                    if (!best) continue;

                    let closePallet = false;
                    for (const pl of best.placements) {
                        pl.item.count -= 1;
                        if (pl.item.noStack) closePallet = true;
                        layer.placements.push({
                            name: pl.name, x: pl.x, y: pl.y, w: pl.w, l: pl.l, h: pl.h, weight: pl.weight
                        });
                    }
                    layer.count = layer.placements.length;
                    layer.total_weight += best.placedWeight;
                    layer.contents = Packer.summariseTier(layer.placements);
                    layer.box_name = layer.contents.length > 1
                        ? `Mixed — ${layer.contents.length} types` : layer.contents[0].name;
                    p.currentWeight += best.placedWeight;
                    currentTotalGross += best.placedWeight;
                    added += best.placements.length;
                    if (closePallet) p.currentHeight = p.config.max_height;
                }
            }
            return added;
        };

        let lowerDeckResults = [];

        // Usable floor width of a belly compartment. The AFT hold narrows toward
        // the tail, so it carries a conservative minimum width.
        const bellyFloorWidth = (hold, compSpec) =>
            compSpec.floor_width_cm || hold.min_floor_width_cm || hold.floor_width_cm;

        const passesHatch = (item, hold) => {
            const [i_min, i_mid] = item.dims;
            const d_min = Math.min(hold.door.width, hold.door.height);
            const d_max = Math.max(hold.door.width, hold.door.height);
            return i_min <= d_min && i_mid <= d_max;
        };

        // Can this box ride in the belly at all — hatch, manual-lift limit, and
        // does it physically fit inside at least one compartment?
        const bellyEligible = (item) => {
            if (item.weight > LOWER_DECK_MAX_BOX_KG) return false;
            return CONFIG.LOWER_DECK.some(hold => {
                if (!passesHatch(item, hold)) return false;
                return hold.compartments.some(cs => {
                    const floorW = bellyFloorWidth(hold, cs);
                    return item.getVariants().some(v =>
                        v.h <= cs.max_height_cm &&
                        Math.min(v.l, v.w) <= floorW &&
                        Math.max(v.l, v.w) <= Math.max(floorW, cs.max_length_cm));
                });
            });
        };

        const packToLowerDeck = (targetItems) => {
            if (mainDeckOnlyGlobal) return;
            for (let hold of CONFIG.LOWER_DECK) {
                let holdRes = lowerDeckResults.find(h => h.name === hold.name);
                if (!holdRes) {
                    holdRes = { name: hold.name, current_weight: 0, compartments: [] };
                    hold.compartments.forEach(comp => {
                        holdRes.compartments.push({
                            id: comp.id, name: comp.name, items: [], tiers: [],
                            weight: 0, volume: 0, height_used: 0,
                            max_weight: comp.max_weight, max_volume: comp.max_volume,
                            max_length_cm: comp.max_length_cm, max_height_cm: comp.max_height_cm,
                            floor_width_cm: bellyFloorWidth(hold, comp)
                        });
                    });
                    lowerDeckResults.push(holdRes);
                }

                for (let compData of holdRes.compartments) {
                    const compSpec = hold.compartments.find(c => c.id === compData.id);

                    // A compartment is a box-shaped container: floor width across,
                    // usable corridor length along, ceiling above.
                    const container = {
                        crossWidth: compData.floor_width_cm,
                        longLength: compSpec.max_length_cm,
                        maxHeight: compSpec.max_height_cm,
                        currentHeight: compData.height_used,
                        exactHeightPool: options._tierMode === 'exact'
                    };

                    while (true) {
                        if (targetItems.every(x => x.count === 0)) break;
                        if (currentTotalGross >= maxGrossLimit) break;
                        if (holdRes.current_weight >= hold.max_weight) break;
                        if (compData.weight >= compSpec.max_weight) break;
                        if (compData.height_used >= compSpec.max_height_cm) break;

                        container.currentHeight = compData.height_used;
                        const caps = {
                            weightRemaining: Math.min(
                                compSpec.max_weight - compData.weight,
                                hold.max_weight - holdRes.current_weight
                            ),
                            grossRemaining: maxGrossLimit - currentTotalGross,
                            volumeRemaining: compSpec.max_volume - compData.volume
                        };
                        if (caps.weightRemaining <= 0 || caps.grossRemaining <= 0 || caps.volumeRemaining <= 0) break;

                        const tier = Packer.buildBestTier(container, targetItems, caps,
                            (item) => passesHatch(item, hold) && item.weight <= LOWER_DECK_MAX_BOX_KG,
                            compData.tiers.length ? compData.tiers[compData.tiers.length - 1] : null);
                        if (!tier) break;

                        for (const pl of tier.placements) pl.item.count -= 1;

                        const contents = Packer.summariseTier(tier.placements);
                        compData.tiers.push({
                            z_start: compData.height_used,
                            z_end: compData.height_used + tier.height,
                            height: tier.height,
                            count: tier.placements.length,
                            total_weight: tier.placedWeight,
                            placements: tier.placements.map(pl => ({
                                name: pl.name, x: pl.x, y: pl.y, w: pl.w, l: pl.l, h: pl.h, weight: pl.weight
                            })),
                            contents
                        });

                        contents.forEach(c => {
                            const existing = compData.items.find(i =>
                                i.name === c.name && i.l === c.l && i.w === c.w && i.h === c.h);
                            if (existing) existing.count += c.count;
                            else compData.items.push({ name: c.name, count: c.count, l: c.l, w: c.w, h: c.h, weight: c.weight });
                        });

                        compData.height_used += tier.height;
                        compData.weight += tier.placedWeight;
                        holdRes.current_weight += tier.placedWeight;
                        currentTotalGross += tier.placedWeight;
                        compData.volume += tier.placedVolume;
                    }
                }
            }
        };

        // PASS 1 — items that can only ride on the main deck (too big for the
        // hatch, or flagged Main Deck Only).
        packToPallets(mustMainItems);

        // PASS 2 — items explicitly flagged Lower Deck Only.
        packToLowerDeck(mustLowerItems);

        // PASS 3 — fill the belly with the small, light cargo it exists for.
        // The belly is loaded BEFORE the main deck: its volume is unusable by
        // anything else, while every box left on a pallet costs main-deck stack
        // height. Biggest eligible boxes go first so the holds fill densely.
        const bellyCandidates = flexibleItems
            .filter(i => i.count > 0 && bellyEligible(i))
            .sort((a, b) => b.volumeM3 - a.volumeM3);
        packToLowerDeck(bellyCandidates);

        // PASS 4 — everything still outstanding goes onto the pallets.
        packToPallets(flexibleItems);

        // PASS 4b — добор свободного пола в уже начатых ярусах (см. fillGaps).
        fillGaps(mustMainItems);
        fillGaps(flexibleItems);

        // PASS 5 — anything the main deck could not take, retry in the belly
        // (weight caps on a pallet may have blocked it earlier).
        packToLowerDeck(flexibleItems);

        // PASS 6 — после подвала на поддонах мог освободиться вес: ещё раз добираем.
        fillGaps(mustMainItems);
        fillGaps(flexibleItems);

        return {
            pallets,
            lowerDeck: lowerDeckResults,
            leftovers: workingItems.filter(i => i.count > 0),
            aircraftId, maxGrossLimit, config,
            floor: {
                pitch,
                totalFloor,
                totalPositions: config.count,
                normalPositions: normalCount,
                rotatedPositions: rotatedPallets.reduce((a, p) => a + p.positions, 0),
                rotatedCount: rotatedPallets.length,
                euroCount: pallets.filter(p => !p.rotated && p.config.euro).length,
                uldCount: pallets.length,
                uldTare,
                rotTare,
                totalTare
            }
        };
    },

    /**
     * Calculates the total number of flights required to transport ALL cargo items.
     * Simulates repeated packing passes (one per flight) until no cargo remains.
     *
     * @param {string} configCode  - Pallet config: "PAG" or "PMC"
     * @param {Array}  cargoItems  - Original full cargo list (not mutated)
     * @param {Object} options     - Same options as packAircraft
     * @returns {Object} { totalFlights, flightBreakdown }
     *   flightBreakdown: Array of { flightNum, loaded, leftovers } per flight
     */
    calculateTotalFlights: (configCode, cargoItems, options = {}) => {
        // Deep-clone the cargo so we don't mutate the caller's list
        let remaining = cargoItems
            .filter(i => i.count > 0)
            .map(i => ({ ...i, count: i.count }));

        const flightBreakdown = [];
        let flightNum = 0;
        const MAX_FLIGHTS = 100; // Safety cap — prevent infinite loops

        while (remaining.some(i => i.count > 0) && flightNum < MAX_FLIGHTS) {
            flightNum++;

            // Run a full pack simulation for this flight
            const result = Packer.packAircraft(configCode, remaining, options);

            // Count how many were loaded this flight
            const mdLoaded = result.pallets.reduce(
                (acc, p) => acc + p.layers.reduce((la, l) => la + l.count, 0), 0
            );
            const ldLoaded = result.lowerDeck.reduce(
                (acc, h) => acc + h.compartments.reduce(
                    (ca, c) => ca + c.items.reduce((ia, i) => ia + i.count, 0), 0
                ), 0
            );
            const totalLoaded = mdLoaded + ldLoaded;

            const leftoverCount = result.leftovers.reduce((acc, i) => acc + i.count, 0);

            flightBreakdown.push({
                flightNum,
                loaded: totalLoaded,
                mdLoaded,
                ldLoaded,
                leftoverCount,
                leftovers: result.leftovers.map(i => ({
                    name: i.name, count: i.count,
                    length: i.length, width: i.width, height: i.height, weight: i.weight,
                    allowTipping: i.allowTipping, noStack: i.noStack, priority: i.priority,
                    mainDeckOnly: i.mainDeckOnly, lowerDeckOnly: i.lowerDeckOnly, mode: i.mode
                }))
            });

            // Nothing could be loaded — the rest is physically un-loadable. Drop this
            // empty flight from the count; an aircraft that carries nothing is not
            // a flight, and reporting one made the total misleading.
            if (totalLoaded === 0) {
                flightBreakdown.pop();
                flightNum--;
                break;
            }

            // Advance remaining = only the leftovers after this flight
            remaining = result.leftovers
                .filter(i => i.count > 0)
                .map(i => ({ ...i, count: i.count }));
        }

        return {
            totalFlights: flightNum,
            flightBreakdown,
            allCleared: remaining.every(i => i.count === 0)
        };
    }
};

// export { Packer, CONFIG };
if (typeof module !== 'undefined') {
    module.exports = { Packer, CONFIG, LOWER_DECK_MAX_BOX_KG, MIN_SUPPORT_FRACTION, MAX_LONGITUDINAL_ULD };
}
