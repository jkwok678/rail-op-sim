import { applyPatch, type Patch } from "../../util/patch";
import { readStopTimes, type StopTimes } from "./stopTimes";
import type { SimTime } from "./time";
import {
	type Action,
	type ActionOf,
	actionEndTime,
	type IntermediateAction,
	isIntermediateAction,
	type Service,
} from "./types";

/** why: another service answers these links at the old time, so the author has to choose again. A new kind is a compile error until it is listed. */
const BLANK_LINKS = {
	stop: {},
	pass: {},
	changeDirection: {},
	frontSplit: { newRef: "" },
	rearSplit: { newRef: "" },
	joinedBy: { otherRef: "" },
	changeDescription: {},
	changeMaxSpeed: {},
} satisfies { [K in IntermediateAction["kind"]]: Patch<ActionOf<K>> };

function reverseAction(
	action: IntermediateAction,
	stopTimes: StopTimes | null | undefined,
	mirror: (time: SimTime) => SimTime,
): IntermediateAction {
	if (action.kind !== "stop") {
		return applyPatch(action, {
			...BLANK_LINKS[action.kind],
			time: mirror(action.time),
			warning: undefined,
		});
	}
	const { arrive = null, depart = null } = stopTimes ?? {};
	return {
		kind: "stop",
		location: action.location,
		...(depart !== null && { arrive: mirror(depart) }),
		...(arrive !== null && { depart: mirror(arrive) }),
	};
}

/** why: as RailOS's Invert, it starts at 00:00, ready to be moved to its real time. RailOS leaves its start and finish as text to fill in; a blank link is the nearest a service can hold. */
export function reverseService(service: Service): Service {
	const times = service.actions
		.map(actionEndTime)
		.filter((time) => time !== null);
	const end = times.at(-1) ?? 0;
	const mirror = (time: SimTime): SimTime => end - time;
	const stopTimes = readStopTimes(service);
	const [start] = service.actions;
	const startTime = start && "time" in start ? start.time : end;
	const middle = service.actions.flatMap((action, i): Action[] =>
		isIntermediateAction(action)
			? [reverseAction(action, stopTimes[i], mirror)]
			: [],
	);
	return {
		ref: service.ref,
		...(service.train && { train: service.train }),
		actions: [
			{ kind: "startNewService", time: 0, fromRef: "" },
			...middle.reverse(),
			{ kind: "finishNewService", time: mirror(startTime), nextRef: "" },
		],
	};
}
