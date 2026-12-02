/** why: the shared library throws these so the app can show them; the C++ editor used QMessageBox. */
export class RailwayError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "RailwayError";
	}
}

export class ElementAlreadyExistsError extends RailwayError {
	constructor(
		public readonly x: number,
		public readonly y: number,
	) {
		super(`An element already exists at (${x}, ${y}).`);
		this.name = "ElementAlreadyExistsError";
	}
}

export class ElementNotFoundError extends RailwayError {
	constructor(
		public readonly x: number,
		public readonly y: number,
	) {
		super(`No element found at (${x}, ${y}).`);
		this.name = "ElementNotFoundError";
	}
}

export class TrackNotConnectedError extends RailwayError {
	constructor() {
		super("Not all tracks are connected.");
		this.name = "TrackNotConnectedError";
	}
}

export class ZeroTrackError extends RailwayError {
	constructor() {
		super("There are zero tracks stored.");
		this.name = "ZeroTrackError";
	}
}

export class LinkedTrackError extends RailwayError {
	constructor(message: string) {
		super(message);
		this.name = "LinkedTrackError";
	}
}
