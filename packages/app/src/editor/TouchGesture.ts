import { isDrag } from "#/editor/tools/Tool";

interface Position {
	clientX: number;
	clientY: number;
}

interface Finger {
	start: Position & { touch: true };
	at: Position;
}

/** why: `about` is where the fingers were, so scaling there and then shifting keeps the map point under them. */
export interface TouchMotion {
	about: Position;
	scale: number;
	dx: number;
	dy: number;
}

const positionOf = ({ clientX, clientY }: Position): Position => ({
	clientX,
	clientY,
});

export class TouchGesture {
	private readonly fingers = new Map<number, Finger>();
	private claimed = false;

	/** why: true once the touch is a pan or a pinch, and it stays true after the last lift so that release is not taken for a click. */
	get taken(): boolean {
		return this.claimed;
	}

	down(e: PointerEvent): void {
		// why: a primary touch means no other finger is down, so a lift that never arrived cannot turn every later tap into a pinch.
		if (e.isPrimary) this.fingers.clear();
		this.endIfLifted();
		this.fingers.set(e.pointerId, {
			start: { ...positionOf(e), touch: true },
			at: positionOf(e),
		});
		if (this.fingers.size > 1) this.claimed = true;
	}

	move(e: PointerEvent, oneFingerPans: () => boolean): TouchMotion | null {
		const finger = this.fingers.get(e.pointerId);
		if (!finger) return null;
		return this.fingers.size > 1
			? this.pinch(finger, e)
			: this.drag(finger, e, oneFingerPans);
	}

	lift(pointerId: number): void {
		this.fingers.delete(pointerId);
	}

	/** why: a mouse or pen used after a touch must not be held off by it. */
	endIfLifted(): void {
		if (this.fingers.size === 0) this.claimed = false;
	}

	reset(): void {
		this.fingers.clear();
		this.claimed = false;
	}

	private drag(
		finger: Finger,
		to: Position,
		oneFingerPans: () => boolean,
	): TouchMotion | null {
		let from = finger.at;
		finger.at = positionOf(to);
		if (!this.claimed) {
			if (!isDrag(finger.start, to) || !oneFingerPans()) return null;
			this.claimed = true;
			// why: the first step covers the travel spent proving this was no tap, so the map stays under the finger.
			from = finger.start;
		}
		return {
			about: from,
			scale: 1,
			dx: to.clientX - from.clientX,
			dy: to.clientY - from.clientY,
		};
	}

	private pinch(finger: Finger, to: Position): TouchMotion | null {
		const before = this.span();
		finger.at = positionOf(to);
		const after = this.span();
		if (!before || !after) return null;
		return {
			about: before.middle,
			scale: before.length && after.length ? after.length / before.length : 1,
			dx: after.middle.clientX - before.middle.clientX,
			dy: after.middle.clientY - before.middle.clientY,
		};
	}

	/** why: only the first two fingers down steer, so a third resting on the screen changes nothing. */
	private span(): { middle: Position; length: number } | null {
		const [a, b] = this.fingers.values();
		if (!a || !b) return null;
		return {
			middle: {
				clientX: (a.at.clientX + b.at.clientX) / 2,
				clientY: (a.at.clientY + b.at.clientY) / 2,
			},
			length: Math.hypot(
				a.at.clientX - b.at.clientX,
				a.at.clientY - b.at.clientY,
			),
		};
	}
}
