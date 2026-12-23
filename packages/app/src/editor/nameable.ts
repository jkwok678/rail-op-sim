import type { Map as Map_, NamedElement } from "@rail-op-sim/shared";
import type { NameableKind } from "#/store/editor-store";

/**
 * why: a cell can hold more than one nameable thing, and the click names
 * the first of named location, concourse, bridge or underpass, then platform.
 */
export function nameableKindAt(
	map: Map_,
	gx: number,
	gy: number,
): NameableKind | null {
	if (map.getNamedLocationAt(gx, gy)) return "namedLocation";
	if (map.getConcourseAt(gx, gy)) return "concourse";
	const track = map.getTrackAt(gx, gy);
	if (track?.data.kind === "bridgeUnderpass") return "bridgeUnderpass";
	if (track?.hasPlatform()) return "platform";
	return null;
}

export function nameableElementAt(
	map: Map_,
	gx: number,
	gy: number,
	kind: NameableKind,
): NamedElement | null {
	switch (kind) {
		case "namedLocation":
			return map.getNamedLocationAt(gx, gy);
		case "concourse":
			return map.getConcourseAt(gx, gy);
		case "platform":
		case "bridgeUnderpass":
			return map.getTrackAt(gx, gy);
	}
}

/**
 * why: an unnamed element with text goes through createAddLinkText, which
 * flood-fills adjacent elements of the same domain. Named locations stay in
 * their own domain; tracks, concourses and bridges share the other.
 */
export function setElementName(
	map: Map_,
	gx: number,
	gy: number,
	kind: NameableKind,
	name: string,
): void {
	const element = nameableElementAt(map, gx, gy, kind);
	const text = element?.getText();
	if (text) {
		map.changeDeleteText(name, name !== "", text);
	} else if (element && name !== "") {
		map.createAddLinkText(gx, gy, name, true, {
			family: "JetBrains Mono",
			pointSize: 12,
		});
	}
}
