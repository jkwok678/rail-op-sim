import type { Map as Map_, Track } from "@rail-op-sim/shared";
import { Container, type Sprite } from "pixi.js";
import { debugLog } from "#/lib/debugLogger";
import { CELL_SIZE } from "#/lib/grid";
import { makeTrackSprite } from "#/renderer/layers/TrackLayer";
import type { TextureCache } from "#/renderer/textureCache";

/**
 * why: platform sides are the reverse of addPlatform, so the overlay matches
 * the side the map stored.
 */
interface PlatformSideMapping {
	platform1Side: string | null;
	platform2Side: string | null;
}

const PLATFORM_SIDE_MAP: Record<string, PlatformSideMapping> = {
	STRAIGHTH: { platform1Side: "UP", platform2Side: "DOWN" },
	STRAIGHTV: { platform1Side: "LEFT", platform2Side: "RIGHT" },

	DIRECTEDUP: { platform1Side: "LEFT", platform2Side: "RIGHT" },
	DIRECTEDDOWN: { platform1Side: "LEFT", platform2Side: "RIGHT" },
	DIRECTEDLEFT: { platform1Side: "UP", platform2Side: "DOWN" },
	DIRECTEDRIGHT: { platform1Side: "UP", platform2Side: "DOWN" },

	BUFFERUP: { platform1Side: "LEFT", platform2Side: "RIGHT" },
	BUFFERDOWN: { platform1Side: "LEFT", platform2Side: "RIGHT" },
	BUFFERLEFT: { platform1Side: "UP", platform2Side: "DOWN" },
	BUFFERRIGHT: { platform1Side: "UP", platform2Side: "DOWN" },

	SIGNALUP: { platform1Side: "LEFT", platform2Side: "RIGHT" },
	SIGNALDOWN: { platform1Side: "LEFT", platform2Side: "RIGHT" },
	SIGNALLEFT: { platform1Side: "UP", platform2Side: "DOWN" },
	SIGNALRIGHT: { platform1Side: "UP", platform2Side: "DOWN" },

	BRIDGE1: { platform1Side: "UP", platform2Side: "DOWN" },
	BRIDGE2: { platform1Side: "LEFT", platform2Side: "RIGHT" },
	UNDERPASS1: { platform1Side: "UP", platform2Side: "DOWN" },
	UNDERPASS2: { platform1Side: "LEFT", platform2Side: "RIGHT" },

	SWITCHTIGHT1: { platform1Side: null, platform2Side: "DOWN" },
	SWITCHTIGHT2: { platform1Side: null, platform2Side: "DOWN" },
	SWITCH1: { platform1Side: null, platform2Side: "DOWN" },
	SWITCH2: { platform1Side: null, platform2Side: "DOWN" },
	SWITCHTIGHT3: { platform1Side: "UP", platform2Side: null },
	SWITCHTIGHT4: { platform1Side: "UP", platform2Side: null },
	SWITCH3: { platform1Side: "UP", platform2Side: null },
	SWITCH4: { platform1Side: "UP", platform2Side: null },
	SWITCHTIGHT5: { platform1Side: null, platform2Side: "RIGHT" },
	SWITCHTIGHT7: { platform1Side: null, platform2Side: "RIGHT" },
	SWITCH5: { platform1Side: null, platform2Side: "RIGHT" },
	SWITCH7: { platform1Side: null, platform2Side: "RIGHT" },
	SWITCHTIGHT6: { platform1Side: "LEFT", platform2Side: null },
	SWITCHTIGHT8: { platform1Side: "LEFT", platform2Side: null },
	SWITCH6: { platform1Side: "LEFT", platform2Side: null },
	SWITCH8: { platform1Side: "LEFT", platform2Side: null },
};

function platformSvgKey(side: string, isNamed: boolean): string {
	const suffix = isNamed ? "_SET" : "_UNSET";
	return `PLATFORM_${side}${suffix}`;
}

function cellKey(gx: number, gy: number): string {
	return `${gx},${gy}`;
}

const LC_SUFFIX = ":lc";

interface SpriteEntry {
	sprite: Sprite;
	lookupKey: string;
	parent: Container;
}

export interface ElementLayer {
	container: Container;
	/**
	 * why: named locations fill the cell, so they sit under the track the way
	 * RailOS paints them, or they would hide the line.
	 */
	underlay: Container;
	sync(map: Map_): void;
	upsertElement(lookupKey: string, gx: number, gy: number): void;
	removeCell(gx: number, gy: number): void;
	/**
	 * why: operate mode swaps in barrier art by cell key, and a missing file or
	 * an empty map leaves the usual crossing. Null hides it.
	 */
	setLevelCrossingArt(art: ReadonlyMap<string, string | null>): void;
	clear(): void;
	destroy(): void;
}

export function createElementLayer(
	textures: Pick<TextureCache, "get" | "getFile">,
): ElementLayer {
	const container = new Container();
	container.label = "element-layer";
	const underlay = new Container();
	underlay.label = "element-underlay";

	const spriteEntries = new Map<string, SpriteEntry>();
	/** why: a rebuild drops the sprites, so the last operate art is kept and put back. */
	let crossingArt: ReadonlyMap<string, string | null> = new Map();

	const resolveCrossingTexture = (
		file: string | null | undefined,
		entry: SpriteEntry,
	) => {
		const override = file ? textures.getFile(file) : null;
		return override ?? textures.get(entry.lookupKey);
	};

	const syncCrossingSprite = (key: string, entry: SpriteEntry) => {
		const file = crossingArt.get(key.slice(0, -LC_SUFFIX.length));
		entry.sprite.visible = file !== null;
		const texture = resolveCrossingTexture(file, entry);
		if (!texture || entry.sprite.texture === texture) return;
		entry.sprite.texture = texture;
		entry.sprite.width = CELL_SIZE;
		entry.sprite.height = CELL_SIZE;
	};

	const applyCrossingArt = () => {
		for (const [key, entry] of spriteEntries) {
			if (key.endsWith(LC_SUFFIX)) syncCrossingSprite(key, entry);
		}
	};

	const removeSpriteEntry = (key: string, entry: SpriteEntry) => {
		entry.parent.removeChild(entry.sprite);
		entry.sprite.destroy();
		spriteEntries.delete(key);
	};

	const matchesEntry = (
		existing: SpriteEntry | undefined,
		lookupKey: string,
		parent: Container,
	): boolean =>
		existing !== undefined &&
		existing.lookupKey === lookupKey &&
		existing.parent === parent;

	const upsertSprite = (
		compositeKey: string,
		lookupKey: string,
		gx: number,
		gy: number,
		parent: Container = container,
	) => {
		const texture = textures.get(lookupKey);
		if (!texture) {
			debugLog(
				"trackLayer",
				`elementLayer upsertSprite SKIP at (${compositeKey}) — no texture for "${lookupKey}"`,
			);
			return;
		}
		const existing = spriteEntries.get(compositeKey);
		if (matchesEntry(existing, lookupKey, parent)) return;
		if (existing) removeSpriteEntry(compositeKey, existing);
		const sprite = makeTrackSprite(texture, gx, gy);
		sprite.label = `element-${compositeKey}`;
		parent.addChild(sprite);
		spriteEntries.set(compositeKey, { sprite, lookupKey, parent });
	};

	return {
		container,
		underlay,

		sync(map) {
			const seenSpriteKeys = new Set<string>();

			for (const nl of map.getNamedLocationList()) {
				const gx = nl.getLocationX();
				const gy = nl.getLocationY();
				const key = cellKey(gx, gy);
				const isNamed = nl.getNamed();
				const lookupKey = isNamed ? "NAMEDLOCATION_SET" : "NAMEDLOCATION_UNSET";
				seenSpriteKeys.add(key);
				const parent = map.getTrackAt(gx, gy) ? underlay : container;
				upsertSprite(key, lookupKey, gx, gy, parent);
			}

			for (const c of map.getConcourseList()) {
				const gx = c.getLocationX();
				const gy = c.getLocationY();
				const key = cellKey(gx, gy);
				const isNamed = c.getNamed();
				const lookupKey = isNamed ? "CONCOURSE_SET" : "CONCOURSE_UNSET";
				seenSpriteKeys.add(key);
				upsertSprite(key, lookupKey, gx, gy);
			}

			for (const p of map.getParapetList()) {
				const gx = p.getLocationX();
				const gy = p.getLocationY();
				const key = cellKey(gx, gy);
				const lookupKey = p.getParapetType();
				seenSpriteKeys.add(key);
				upsertSprite(key, lookupKey, gx, gy);
			}

			// why: platforms, bridges, and crossings share one walk of the tracks.
			map.forEachTrack((track: Track) => {
				const gx = track.getLocationX();
				const gy = track.getLocationY();
				const isNamed = track.getNamed();
				const subtype = track.data.subtype;

				if (track.hasPlatform()) {
					const mapping = PLATFORM_SIDE_MAP[subtype];
					if (mapping) {
						const p1 = track.getPlatform1();
						const p2 = track.getPlatform2();
						if (p1 && mapping.platform1Side) {
							const lookupKey = platformSvgKey(mapping.platform1Side, isNamed);
							const key = `${cellKey(gx, gy)}:p1`;
							seenSpriteKeys.add(key);
							upsertSprite(key, lookupKey, gx, gy);
						}
						if (p2 && mapping.platform2Side) {
							const lookupKey = platformSvgKey(mapping.platform2Side, isNamed);
							const key = `${cellKey(gx, gy)}:p2`;
							seenSpriteKeys.add(key);
							upsertSprite(key, lookupKey, gx, gy);
						}
					}
				}

				if (track.data.kind === "bridgeUnderpass") {
					const lookupKey = isNamed ? subtype : `${subtype}_UNSET`;
					const key = `${cellKey(gx, gy)}:bridge`;
					seenSpriteKeys.add(key);
					upsertSprite(key, lookupKey, gx, gy);
				}

				if (track.data.kind === "straight" && track.hasLevelCrossing()) {
					const lcKey =
						subtype === "STRAIGHTH"
							? "LEVELCROSSING_H"
							: subtype === "STRAIGHTV"
								? "LEVELCROSSING_V"
								: "LEVELCROSSING";
					const key = cellKey(gx, gy) + LC_SUFFIX;
					seenSpriteKeys.add(key);
					upsertSprite(key, lcKey, gx, gy);
				}
			});

			let removed = 0;
			for (const [key, entry] of spriteEntries) {
				if (!seenSpriteKeys.has(key)) {
					removeSpriteEntry(key, entry);
					removed++;
				}
			}
			// why: a rebuild starts crossings on their usual art, so the operate override is put back.
			applyCrossingArt();

			debugLog(
				"trackLayer",
				`elementLayer sync complete — ${spriteEntries.size} sprites, ${removed} removed`,
			);
		},

		upsertElement(lookupKey, gx, gy) {
			const key = cellKey(gx, gy);
			upsertSprite(key, lookupKey, gx, gy);
		},

		removeCell(gx, gy) {
			const key = cellKey(gx, gy);
			const existing = spriteEntries.get(key);
			if (existing) removeSpriteEntry(key, existing);
		},

		setLevelCrossingArt(art) {
			crossingArt = art;
			applyCrossingArt();
		},

		clear() {
			for (const [key, entry] of spriteEntries) removeSpriteEntry(key, entry);
		},

		destroy() {
			this.clear();
			underlay.destroy({ children: true });
			container.destroy({ children: true });
		},
	};
}
