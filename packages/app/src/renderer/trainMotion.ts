import {
	linkOffset,
	type SimView,
	type TrainView,
	type ViewSeg,
} from "@rail-op-sim/shared";

/** why: enough to ride out updates that arrive unevenly. A longer queue would leave the trains drawn ever further behind. */
const MAX_WAITING = 3;

type Slide = (fraction: number) => ViewSeg[];

const sameRail = (a: ViewSeg, b: ViewSeg): boolean =>
	a.gx === b.gx && a.gy === b.gy && a.entry === b.entry && a.exit === b.exit;

function leadsInto(a: ViewSeg, b: ViewSeg): boolean {
	const [outX, outY] = linkOffset(a.exit);
	const [backX, backY] = linkOffset(b.entry);
	return (
		a.gx + outX === b.gx &&
		a.gy + outY === b.gy &&
		b.gx + backX === a.gx &&
		b.gy + backY === a.gy
	);
}

/** why: null when the two do not follow on from each other, as after a reversal. */
function joinRails(
	from: readonly ViewSeg[],
	to: readonly ViewSeg[],
): { rails: ViewSeg[]; toStart: number } | null {
	const [first] = to;
	const last = from.at(-1);
	if (!first || !last) return null;
	const shared = from.findIndex((seg) => sameRail(seg, first));
	if (shared === -1) {
		return leadsInto(last, first)
			? { rails: [...from, ...to], toStart: from.length }
			: null;
	}
	const overlap = from.slice(shared);
	const agrees = overlap.every((seg, i) => {
		const other = to[i];
		return !other || sameRail(seg, other);
	});
	if (!agrees) return null;
	return {
		rails: [...from, ...to.slice(overlap.length)],
		toStart: shared,
	};
}

/** why: measured in cells along the joined rails, so a train keeps its length as it slides. */
function endsOf(
	segs: readonly ViewSeg[],
	start: number,
): { rear: number; front: number } {
	return {
		rear: start + (segs[0]?.from ?? 0),
		front: start + segs.length - 1 + (segs.at(-1)?.to ?? 0),
	};
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** why: null when there is nothing to slide, because the train stands still or has to jump. */
export function slideBetween(
	from: readonly ViewSeg[],
	to: readonly ViewSeg[],
): Slide | null {
	const joined = joinRails(from, to);
	if (!joined) return null;
	const start = endsOf(from, 0);
	const end = endsOf(to, joined.toStart);
	if (start.rear === end.rear && start.front === end.front) return null;
	return (fraction) => {
		const rear = mix(start.rear, end.rear, fraction);
		const front = mix(start.front, end.front, fraction);
		return joined.rails.flatMap((rail, i) => {
			const seg = {
				...rail,
				from: Math.max(0, rear - i),
				to: Math.min(1, front - i),
			};
			return seg.to > seg.from ? [seg] : [];
		});
	};
}

/** why: both return null when what is already drawn is still right, so a frame with nothing moving costs nothing. */
export interface TrainMotion {
	show(view: SimView | null): readonly TrainView[] | null;
	advance(ms: number): readonly TrainView[] | null;
}

/**
 * why: updates arrive about ten times a second, but not evenly, and each covers
 * a whole number of engine steps. Playing them back by the session's own clock,
 * slightly late, keeps a steady train steady. When the queue runs dry the
 * clock waits, which leaves it exactly as late as it needs to be.
 */
export function createTrainMotion(): TrainMotion {
	let current: SimView | null = null;
	let waiting: SimView[] = [];
	let clock = 0;
	let slides: { train: TrainView; slide: Slide | null }[] = [];

	const aim = (): void => {
		const next = new Map(waiting[0]?.trains.map((t) => [t.id, t.segs]));
		slides = (current?.trains ?? []).map((train) => ({
			train,
			slide: slideBetween(train.segs, next.get(train.id) ?? []),
		}));
	};

	const positions = (): TrainView[] => {
		const next = waiting[0];
		const fraction =
			current && next ? (clock - current.time) / (next.time - current.time) : 0;
		return slides.map(({ train, slide }) =>
			slide ? { ...train, segs: slide(fraction) } : train,
		);
	};

	const arrive = (view: SimView): void => {
		current = view;
		waiting = waiting.slice(1);
		clock = Math.max(clock, view.time);
	};

	const restart = (view: SimView | null): readonly TrainView[] => {
		current = view;
		waiting = [];
		clock = view?.time ?? 0;
		aim();
		return positions();
	};

	return {
		show(view) {
			const newest = waiting.at(-1) ?? current;
			if (!view || !newest || view.time < newest.time) return restart(view);
			if (view.time === newest.time) {
				// why: a command changed something without the clock moving, so this replaces the update it followed.
				if (waiting.length === 0) return restart(view);
				waiting = [...waiting.slice(0, -1), view];
			} else {
				waiting = [...waiting, view];
			}
			const [oldest] = waiting;
			const late = waiting.length > MAX_WAITING;
			if (late && oldest) arrive(oldest);
			aim();
			return late ? positions() : null;
		},
		advance(ms) {
			const [target] = waiting;
			if (!target) return null;
			clock += (ms / 1000) * target.speed;
			let arrived = false;
			for (const view of waiting) {
				if (view.time > clock) break;
				arrive(view);
				arrived = true;
			}
			if (waiting.length === 0) clock = current?.time ?? 0;
			if (arrived) aim();
			return arrived || slides.some(({ slide }) => slide) ? positions() : null;
		},
	};
}
