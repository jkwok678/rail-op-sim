export interface GuardableTicker {
	update(currentTime?: number): void;
	stop(): void;
}

/**
 * why: PixiJS only asks for the next frame after `update` returns, so a throw
 * inside it freezes the canvas. The frame loop calls `update` through `this`,
 * so the replacement on the instance is what runs, and stopping the ticker
 * reports a fault that repeats every frame only once.
 */
export function guardTicker(
	ticker: GuardableTicker,
	onError: (error: Error) => void,
): void {
	const update = ticker.update.bind(ticker);
	ticker.update = (currentTime?: number) => {
		try {
			update(currentTime);
		} catch (error) {
			ticker.stop();
			onError(error instanceof Error ? error : new Error(String(error)));
		}
	};
}
