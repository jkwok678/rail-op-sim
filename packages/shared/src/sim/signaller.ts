import { repeatOffset } from "../railway/timetable/repeats";
import type { Action, Cell, Service } from "../railway/timetable/types";
import { MinHeap } from "../util/min-heap";
import { callingOnMatches } from "./callingOn";
import type { Engine } from "./engine";
import { hasFailed } from "./failures";
import {
	endsAtBuffers,
	isFacingSignal,
	LINKS_PER_NODE,
	leavesMap,
	nodeAt,
	nodeOf,
	pathOf,
	type RailGraph,
	type Seg,
	segLength,
	stepFrom,
} from "./graph";
import {
	holderOf,
	liesAgainst,
	nextSeg,
	pathsFrom,
	sameSeg,
	trainKeys,
} from "./occupancy";
import { isJunction } from "./routes";
import { indexServices, type ServiceIndex } from "./serviceIndex";
import { isCommand } from "./timetable";
import { isWrecked } from "./trains";
import type { SimCommand, Train } from "./types";

/** why: far enough ahead that a train seldom brakes for a route it could have had. */
const LOOK_AHEAD_M = 3000;
/** why: a route held through a long stand would keep other trains out of the junction. */
const LEAVES_SOON_S = 40;
/** why: about what waiting behind another train costs, so an empty platform a little further on is worth it. */
const OCCUPIED_COST_M = 5000;

/** why: time to take a train away, and no longer, as the way out may yet clear. */
const ENTERS_SOON_S = 5;

/** why: long enough for a train to run in, and out again if that is all it has to do there. */
const KEEP_ENTRY_CLEAR_S = 300;

type Place = { location: string } | { exits: Set<number> };

/** why: what the train still has to reach before it turns round or its day ends. */
interface Itinerary {
	places: Place[];
	/** why: where it goes once it has turned round, so it is not sent to a platform it cannot get out of. */
	after: Place | null;
	/** why: standing where the two are to join, so its platform is the only one of use. */
	partner: Train | null;
}

interface Plan {
	/** why: from the red signal to where the train next stops for good. */
	segs: Seg[];
	partner: Train | null;
}

const turned = (seg: Seg): Seg => ({
	node: seg.node,
	entry: seg.exit,
	exit: seg.entry,
});

const prefers = (graph: RailGraph, seg: Seg): boolean =>
	nodeOf(graph, seg.node).preferred.some(
		(p) => p.entry === seg.entry && p.exit === seg.exit,
	);

const isAt = (graph: RailGraph, seg: Seg, place: Place): boolean =>
	"exits" in place
		? place.exits.has(seg.node) && leavesMap(graph, seg)
		: nodeOf(graph, seg.node).location === place.location;

function onward(graph: RailGraph, seg: Seg): Seg[] {
	const step = stepFrom(graph, seg.node, seg.exit);
	if (!step) return [];
	return pathsFrom(graph, step.node, step.entry)
		.map(({ entry, exit }) => ({ node: step.node, entry, exit }))
		.filter((next) => prefers(graph, next));
}

const followOnRef = (action: Action): string | null =>
	action.kind === "finishNewService" ||
	action.kind === "finishToShuttle" ||
	action.kind === "finishShuttleNewService"
		? action.nextRef
		: null;

/**
 * why: a scripted player, so a long session on a real railway can be played
 * without anyone at the controls. It gives only the commands a player has, and
 * decides from the state, which it never writes.
 */
export class Signaller {
	private readonly services: ServiceIndex;
	private readonly reachable = new Map<string, boolean>();
	private readonly routesSetFor = new Map<string, number>();
	readonly refusals = new Map<string, number>();
	readonly tally = {
		messages: 0,
		routes: 0,
		trainsRepaired: 0,
		signalsPassed: 0,
		calledOn: 0,
		trainsRemoved: 0,
	};

	constructor(private readonly engine: Engine) {
		this.services = indexServices(engine.timetable);
	}

	private command(cmd: SimCommand): boolean {
		const result = this.engine.handle(cmd);
		if (!result.ok) {
			const key = `${cmd.type}: ${result.message}`;
			this.refusals.set(key, (this.refusals.get(key) ?? 0) + 1);
		}
		return result.ok;
	}

	readMessages(): void {
		for (const { id } of [...this.engine.state.messages]) {
			this.command({ type: "acknowledge", id });
			this.tally.messages++;
		}
	}

	/** why: a command can bring up a message, which refuses the ones after it until it is read. */
	work(): void {
		this.readMessages();
		for (const train of [...this.engine.state.trains]) {
			if (isWrecked(train)) continue;
			if (!this.driveByHand(train)) this.clearTheWay(train);
			this.readMessages();
		}
		this.clearEntrances();
		this.cancelOrphanedRoutes();
	}

	/** why: a route left set for a train that has gone would lead the next one along it, wherever that one is booked. */
	private cancelOrphanedRoutes(): void {
		const { graph, state } = this.engine;
		const live = new Set(state.trains.map((train) => train.id));
		for (const [routeId, trainId] of this.routesSetFor) {
			if (state.pending?.route.id === routeId) continue;
			const start = state.routes.find(({ id }) => id === routeId)?.segs[0];
			if (!start) this.routesSetFor.delete(routeId);
			else if (!live.has(trainId)) {
				const { cell } = nodeOf(graph, start.node);
				// why: past `command`, as it is tried again until the track allows it, and those refusals say nothing about the timetable.
				this.engine.handle({ type: "cancelRoute", at: cell });
			}
		}
	}

	/**
	 * why: a train comes in on time whatever stands beyond its first cells, as in
	 * RailOS, and with no signal in between it runs into the back of one that a
	 * failure has trapped there.
	 */
	private clearEntrances(): void {
		const { graph, state } = this.engine;
		const held = trainKeys(graph, state.trains);
		for (const inside of this.entriesWithin(ENTERS_SOON_S)) {
			const id = inside
				.map((seg) => holderOf(graph, held, seg))
				.find((holder) => holder !== undefined);
			const trapped = state.trains.find((train) => train.id === id);
			if (!trapped || trapped.speed > 0) continue;
			if (trapped.control.mode === "timetable" && !isWrecked(trapped)) {
				this.command({ type: "takeControl", trainId: trapped.id });
			}
			if (this.command({ type: "removeTrain", trainId: trapped.id })) {
				this.tally.trainsRemoved++;
			}
		}
	}

	/** why: the track each train due in that soon will run over before any signal protects it. */
	private entriesWithin(seconds: number): Seg[][] {
		const { state } = this.engine;
		return state.runs.flatMap((run) => {
			if (run.status !== "pending") return [];
			const service = this.services.get(run.ref);
			const start = service?.actions[0];
			if (!service || start?.kind !== "startNew") return [];
			const due = start.time + repeatOffset(service, run.repeat);
			return due - state.time > seconds ? [] : [this.trackInside(start.rear)];
		});
	}

	/** why: empty for a service that starts inside the railway. */
	private trackInside(rear: Cell): Seg[] {
		const { graph, state } = this.engine;
		const id = nodeAt(graph, rear);
		const entry = id === null ? null : nodeOf(graph, id);
		if (entry?.kind !== "exit" || entry.deadEnd === null) return [];
		const inside: Seg[] = [];
		let seg: Seg | null = {
			node: entry.id,
			entry: entry.deadEnd,
			exit: 8 - entry.deadEnd,
		};
		while (seg && !isFacingSignal(graph, seg)) {
			inside.push(seg);
			seg = nextSeg(graph, state.lies, seg);
		}
		return inside;
	}

	/** why: true while the train is in the signaller's hands and needs no route yet. */
	private driveByHand(train: Train): boolean {
		const { id: trainId } = train;
		if (train.failed && train.control.mode === "timetable") {
			this.command({ type: "takeControl", trainId });
		}
		if (train.control.mode === "timetable") return this.passFailedSignal(train);
		if (train.working.done) return true;
		if (train.speed > 0) {
			const { allowedRedSignalNode, order } = train.control;
			if (allowedRedSignalNode === null && order.kind !== "stop") {
				this.command({ type: "stop", trainId });
			}
			return true;
		}
		if (train.failed) {
			if (this.command({ type: "repairTrain", trainId })) {
				this.tally.trainsRepaired++;
			}
		} else if (train.control.allowedRedSignalNode !== null) return true;
		this.command({ type: "restoreTimetable", trainId });
		return true;
	}

	/** why: a failed signal stays red for up to three hours, and RailOS says trains can only pass it under signaller control. */
	private passFailedSignal(train: Train): boolean {
		const { graph, state } = this.engine;
		const front = train.segs.at(-1);
		const signal = front ? nextSeg(graph, state.lies, front) : null;
		if (
			train.status !== "waiting" ||
			train.wait !== "signal" ||
			!signal ||
			!hasFailed(state, signal.node) ||
			!this.isRouted(signal) ||
			!this.isEmptyToNextSignal(signal)
		) {
			return false;
		}
		const { id: trainId } = train;
		this.command({ type: "takeControl", trainId });
		if (this.command({ type: "passRed", trainId })) this.tally.signalsPassed++;
		return true;
	}

	private isRouted(signal: Seg): boolean {
		return this.engine.state.routes.some((route) =>
			route.segs.some((seg) => sameSeg(seg, signal)),
		);
	}

	private isEmptyToNextSignal(signal: Seg): boolean {
		const { graph, state } = this.engine;
		const held = trainKeys(graph, state.trains);
		let seg: Seg | null = signal;
		do {
			if (holderOf(graph, held, seg) !== undefined) return false;
			seg = nextSeg(graph, state.lies, seg);
		} while (seg && !isFacingSignal(graph, seg));
		return true;
	}

	private clearTheWay(train: Train): void {
		if (train.control.mode !== "timetable" || train.working.done) return;
		if (this.engine.state.pending || !this.leavesSoon(train)) return;
		const signal = this.nextRedSignal(train);
		const plan = signal && this.planFrom(signal, train);
		if (!plan || this.partnerOnItsWay(train)) return;
		if (plan.partner) this.callOnTo(plan, train);
		else this.setRouteAlong(plan, train);
	}

	/**
	 * why: no route can be set onto an occupied platform, and calling on goes
	 * wherever the points lie, so they have to be thrown towards the partner first.
	 */
	private callOnTo(plan: Plan, train: Train): void {
		const { graph, state } = this.engine;
		const { segs } = plan;
		const next = segs.findIndex(
			(seg, i) => i > 0 && isFacingSignal(graph, seg),
		);
		if (next > 0) {
			this.setRouteAlong({ ...plan, segs: segs.slice(0, next + 1) }, train);
			return;
		}
		const [first] = segs;
		if (!first || train.speed > 0 || train.wait !== "signal") return;
		for (const seg of segs) {
			if (!liesAgainst(graph, state.lies, seg)) continue;
			// why: past `command`, as another train's route may hold the points for a while, which says nothing about the timetable.
			this.engine.handle({
				type: "togglePoints",
				at: nodeOf(graph, seg.node).cell,
			});
			if (liesAgainst(graph, state.lies, seg)) return;
		}
		if (!this.mayCallOn(train)) return;
		const at = nodeOf(graph, first.node).cell;
		if (this.command({ type: "callOn", at })) this.tally.calledOn++;
	}

	/** why: null until one of the two is there, so the first to arrive has its choice of platform. */
	private partnerAt(place: Place | undefined, partner: Train): Train | null {
		if (!place || !("location" in place)) return null;
		return partner.speed === 0 && partner.working.at === place.location
			? partner
			: null;
	}

	/** why: sent on before the partner has stopped, this train would be given some other platform. */
	private partnerOnItsWay(train: Train): boolean {
		const partner = this.joinPartner(train);
		const place = this.itinerary(train).places.at(-1);
		if (!partner || !place || this.partnerAt(place, partner)) return false;
		// why: a route goes from under a train as it runs in, so the last of the way is its own cells.
		const way = this.engine.state.routes
			.filter(({ id }) => this.routesSetFor.get(id) === partner.id)
			.flatMap(({ segs }) => segs)
			.concat(partner.segs);
		return way.some((seg) => isAt(this.engine.graph, seg, place));
	}

	private joinPartner(train: Train): Train | undefined {
		const { repeat } = train.working;
		const join = this.actionsOf(train)
			.slice(train.working.index)
			.find(
				({ kind }) =>
					kind === "finishJoin" ||
					kind === "joinedBy" ||
					kind === "changeDirection",
			);
		if (join?.kind !== "finishJoin" && join?.kind !== "joinedBy") {
			return undefined;
		}
		return this.engine.state.trains.find(
			({ working }) =>
				working.ref === join.otherRef && working.repeat === repeat,
		);
	}

	private mayCallOn(train: Train): boolean {
		const { graph, state } = this.engine;
		return callingOnMatches(graph, state, this.services).has(train);
	}

	private leavesSoon(train: Train): boolean {
		if (train.status !== "dwelling") return true;
		const { working } = train;
		const action = this.actionsOf(train)[working.index];
		if (!action || isCommand(action)) return false;
		return (
			working.releaseAt === null ||
			working.releaseAt - this.engine.state.time < LEAVES_SOON_S
		);
	}

	private actionsOf(train: Train): readonly Action[] {
		return this.services.get(train.working.ref)?.actions ?? [];
	}

	/** why: null while the way ahead is already set, the next signal is too far off to matter, or it is one that a train in front will come to first. */
	private nextRedSignal(train: Train): Seg | null {
		const { graph, state } = this.engine;
		const others = state.trains.filter((other) => other !== train);
		const held = trainKeys(graph, others);
		let seg = train.segs.at(-1) ?? null;
		for (let metres = 0; seg && metres < LOOK_AHEAD_M; ) {
			seg = nextSeg(graph, state.lies, seg);
			if (!seg || holderOf(graph, held, seg) !== undefined) return null;
			if (isFacingSignal(graph, seg) && !this.isRouted(seg)) return seg;
			metres += segLength(graph, seg);
		}
		return null;
	}

	private placeOf(action: Action): Place | null {
		if (action.kind === "stop" || action.kind === "pass") {
			return { location: action.location };
		}
		if (action.kind !== "finishExit") return null;
		return { exits: this.nodesAt(action.exits) };
	}

	private nodesAt(cells: readonly Cell[]): Set<number> {
		return new Set(
			cells.flatMap((cell) => nodeAt(this.engine.graph, cell) ?? []),
		);
	}

	private itinerary(train: Train): Itinerary {
		const { places, after } = this.placesAhead(train);
		const partner = this.joinPartner(train);
		return {
			places,
			after,
			partner: partner ? this.partnerAt(places.at(-1), partner) : null,
		};
	}

	private placesAhead(train: Train): Pick<Itinerary, "places" | "after"> {
		const places: Place[] = [];
		let turnedRound = false;
		for (const action of this.actionsAhead(train)) {
			if (action.kind === "finishJoin") break;
			if (action.kind === "changeDirection") turnedRound = !turnedRound;
			const place = this.placeOf(action);
			if (!place) continue;
			if (turnedRound) return { places, after: place };
			const isHere = "location" in place && place.location === train.working.at;
			if (!isHere) places.push(place);
		}
		return { places, after: null };
	}

	/** why: through into the service the train becomes, as that decides which platform is any use to it. */
	private actionsAhead(train: Train): Action[] {
		const ahead = [...this.actionsOf(train).slice(train.working.index)];
		const last = ahead.at(-1);
		const ref = last && followOnRef(last);
		const next: Service | undefined = ref ? this.services.get(ref) : undefined;
		return next ? [...ahead, ...next.actions.slice(1)] : ahead;
	}

	private planFrom(signal: Seg, train: Train): Plan | null {
		const itinerary = this.itinerary(train);
		if (itinerary.places.length === 0) return null;
		const { partner } = itinerary;
		const toPartner = partner && this.search(signal, itinerary);
		if (toPartner) return { segs: toPartner, partner };
		// why: a partner it cannot get to is no reason to stand in everyone's way.
		const segs = this.search(signal, { ...itinerary, partner: null });
		return segs && { segs, partner: null };
	}

	private search(
		start: Seg,
		{ places, after, partner }: Itinerary,
	): Seg[] | null {
		const { graph, state } = this.engine;
		interface Step {
			seg: Seg;
			reached: number;
			metres: number;
			parent: Step | null;
		}
		const held = trainKeys(graph, state.trains);
		const expected = new Set(
			this.entriesWithin(KEEP_ENTRY_CLEAR_S)
				.flat()
				.map(({ node }) => node),
		);
		const queue = new MinHeap<Step>((a, b) => a.metres < b.metres);
		const settled = new Set<number>();
		const offer = (seg: Seg, parent: Step | null): void => {
			if (expected.has(seg.node)) return;
			if (hasFailed(state, seg.node) && liesAgainst(graph, state.lies, seg)) {
				return;
			}
			let reached = parent?.reached ?? 0;
			const place = places[reached];
			if (place && isAt(graph, seg, place)) reached++;
			const holder = holderOf(graph, held, seg);
			const inTheWay = holder !== undefined && holder !== partner?.id;
			const metres =
				(parent?.metres ?? 0) +
				Math.max(1, segLength(graph, seg)) +
				(inTheWay ? OCCUPIED_COST_M : 0) +
				((pathOf(graph, seg)?.rail ?? 0) > 0 ? 1 : 0);
			queue.push({ seg, reached, metres, parent });
		};
		const isGoal = (seg: Seg): boolean =>
			partner
				? holderOf(graph, held, seg) === partner.id
				: this.isEndOfSection(seg) &&
					(!after || this.canReach(turned(seg), after));
		offer(start, null);
		for (let step = queue.pop(); step; step = queue.pop()) {
			const { seg, reached } = step;
			const key =
				((seg.node * LINKS_PER_NODE + seg.entry) * LINKS_PER_NODE + seg.exit) *
					(places.length + 1) +
				reached;
			if (settled.has(key)) continue;
			settled.add(key);
			if (reached === places.length && isGoal(seg)) {
				const segs: Seg[] = [];
				for (let at: Step | null = step; at; at = at.parent) segs.push(at.seg);
				return segs.reverse();
			}
			for (const next of onward(graph, seg)) offer(next, step);
		}
		return null;
	}

	private isEndOfSection(seg: Seg): boolean {
		const { graph } = this.engine;
		return (
			leavesMap(graph, seg) ||
			endsAtBuffers(graph, seg) ||
			onward(graph, seg).some((next) => isFacingSignal(graph, next))
		);
	}

	/** why: asked of the track alone, so each answer holds for the whole session. */
	private canReach(from: Seg, place: Place): boolean {
		const { graph } = this.engine;
		const key = `${from.node},${from.entry},${from.exit}>${
			"location" in place ? place.location : [...place.exits].join()
		}`;
		const known = this.reachable.get(key);
		if (known !== undefined) return known;
		const seen = new Set<string>();
		const open = [from];
		let found = false;
		for (let seg = open.pop(); seg && !found; seg = open.pop()) {
			const id = `${seg.node},${seg.entry},${seg.exit}`;
			if (seen.has(id)) continue;
			seen.add(id);
			found = seg !== from && isAt(graph, seg, place);
			open.push(...onward(graph, seg));
		}
		this.reachable.set(key, found);
		return found;
	}

	/**
	 * why: a train waiting on a single line meets the next one coming the other
	 * way and neither can move, so the route goes on to where it can be passed.
	 */
	private setRouteAlong({ segs }: Plan, train: Train): void {
		const { graph, state } = this.engine;
		const end = segs.findIndex((seg, i) => {
			const next = segs[i + 1];
			if (!next) return true;
			if (!isFacingSignal(graph, next)) return false;
			const facesTraffic = [seg, next].every((s) => prefers(graph, turned(s)));
			return !facesTraffic || this.isRouted(next);
		});
		const [first] = segs;
		const beyond = segs[end + 1] ?? this.signalAfter(segs[end]);
		if (!first || !beyond) return;
		const via = segs
			.slice(1, end + 1)
			.filter(
				({ node }) => node !== beyond.node && isJunction(nodeOf(graph, node)),
			);
		const seen = new Set<number>();
		const set = this.command({
			type: "setRoute",
			from: nodeOf(graph, first.node).cell,
			to: nodeOf(graph, beyond.node).cell,
			kind: "preferred",
			via: via
				.filter(({ node }) => !seen.has(node) && seen.add(node))
				.map(({ node }) => nodeOf(graph, node).cell),
		});
		if (!set) return;
		this.tally.routes++;
		const route = state.pending?.route ?? state.routes.at(-1);
		if (route) this.routesSetFor.set(route.id, train.id);
	}

	private signalAfter(seg: Seg | undefined): Seg | null {
		const { graph } = this.engine;
		if (!seg) return null;
		return (
			onward(graph, seg).find((next) => isFacingSignal(graph, next)) ?? seg
		);
	}
}
