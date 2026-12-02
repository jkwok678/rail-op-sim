import { recordField } from "./effect-journal";
import type { ParapetType } from "./enums";
import type { FontInfo } from "./types";

export abstract class Element {
	protected locationX: number;
	protected locationY: number;

	constructor();
	constructor(currentX: number, currentY: number);
	constructor(currentX?: number, currentY?: number) {
		if (currentX !== undefined) {
			this.locationX = currentX;
		} else {
			this.locationX = 0;
		}
		if (currentY !== undefined) {
			this.locationY = currentY;
		} else {
			this.locationY = 0;
		}
	}

	getLocationX(): number {
		return this.locationX;
	}

	setLocationX(newLocationX: number): void {
		recordField("locationX", this.locationX, newLocationX, (x) => {
			this.locationX = x;
		});
		this.locationX = newLocationX;
	}

	getLocationY(): number {
		return this.locationY;
	}

	setLocationY(newLocationY: number): void {
		recordField("locationY", this.locationY, newLocationY, (y) => {
			this.locationY = y;
		});
		this.locationY = newLocationY;
	}

	locationToString(): string {
		return `${this.locationX},${this.locationY}`;
	}

	abstract toString(): string;

	abstract toSaveString(): string;
}

export class Text extends Element {
	private editableX: number;
	private editableY: number;
	private fontSize: number;
	private readableText: string;
	private font: FontInfo;

	constructor(
		newLocationX: number,
		newLocationY: number,
		newReadableText: string,
		newFont: FontInfo,
	) {
		super(newLocationX, newLocationY);
		this.readableText = newReadableText;
		this.fontSize = 12;
		this.editableX = this.locationX + this.fontSize;
		this.editableY = this.locationY + this.fontSize;
		this.font = newFont;
	}

	getEditableX(): number {
		return this.editableX;
	}

	setEditableX(newEditableX: number): void {
		recordField("editableX", this.editableX, newEditableX, (x) => {
			this.editableX = x;
		});
		this.editableX = newEditableX;
	}

	getEditableY(): number {
		return this.editableY;
	}

	setEditableY(newEditableY: number): void {
		recordField("editableY", this.editableY, newEditableY, (y) => {
			this.editableY = y;
		});
		this.editableY = newEditableY;
	}

	getFontSize(): number {
		return this.fontSize;
	}

	setFontSize(newFontSize: number): void {
		recordField("fontSize", this.fontSize, newFontSize, (n) => {
			this.fontSize = n;
		});
		this.fontSize = newFontSize;
	}

	getReadableText(): string {
		return this.readableText;
	}

	setReadableText(newReadableText: string): void {
		recordField("readableText", this.readableText, newReadableText, (t) => {
			this.readableText = t;
		});
		this.readableText = newReadableText;
	}

	getFont(): FontInfo {
		return this.font;
	}

	setFont(newFont: FontInfo): void {
		recordField("font", this.font, newFont, (f) => {
			this.font = f;
		});
		this.font = newFont;
	}

	toString(): string {
		return `Text,${this.locationToString()},${this.readableText},${this.font.family},${this.font.pointSize}`;
	}

	toSaveString(): string {
		return `${this.locationToString()},${this.readableText},${this.font.family},${this.font.pointSize}`;
	}
}

export abstract class NamedElement extends Element {
	protected text: Text | null = null;

	constructor();
	constructor(currentX: number, currentY: number);
	constructor(currentX?: number, currentY?: number) {
		if (currentX !== undefined && currentY !== undefined) {
			super(currentX, currentY);
		} else {
			super();
		}
		this.text = null;
	}

	getNamed(): boolean {
		return this.text !== null;
	}

	getText(): Text | null {
		return this.text;
	}

	/** why: every text link and unlink funnels through here, so journalling this one method makes naming and deletion invertible. */
	setText(newText: Text | null): void {
		recordField("setText", this.text, newText, (x) => {
			this.text = x;
		});
		this.text = newText;
	}

	toString(): string {
		let result = `NamedElement,${this.locationToString()}`;
		const txt = this.getText();
		if (txt) {
			result += `,${txt.toString()}`;
		}
		return result;
	}
}

/** why: drawn as a blue block and, unlike a concourse, it has to be named. */
export class NamedLocation extends NamedElement {
	constructor(newLocationX: number, newLocationY: number) {
		super(newLocationX, newLocationY);
		this.text = null;
	}

	override toString(): string {
		let result = `NamedLocation,${this.locationToString()}`;
		const txt = this.getText();
		if (txt) {
			result += `,${txt.toString()}`;
		}
		return result;
	}

	toSaveString(): string {
		let result = this.locationToString();
		const txt = this.getText();
		if (txt) {
			result += `,${txt.getReadableText()}`;
		}
		return result;
	}
}

/** why: drawn as a red block, the same role as a platform. */
export class Concourse extends NamedElement {
	constructor(newLocationX: number, newLocationY: number) {
		super(newLocationX, newLocationY);
		this.text = null;
	}

	override toString(): string {
		let result = `Concourse,${this.locationToString()}`;
		const txt = this.getText();
		if (txt) {
			result += `,${txt.toString()}`;
		}
		return result;
	}

	toSaveString(): string {
		let result = this.locationToString();
		const txt = this.getText();
		if (txt) {
			result += `,${txt.getReadableText()}`;
		}
		return result;
	}
}

const PARAPET_ENUM_PREFIX = "PARAPET";

export class Parapet extends Element {
	private parapetType: ParapetType;

	constructor(
		newParapetType: ParapetType,
		newLocationX: number,
		newLocationY: number,
	) {
		super(newLocationX, newLocationY);
		this.parapetType = newParapetType;
	}

	getParapetType(): ParapetType {
		return this.parapetType;
	}

	setParapetType(newParapetType: ParapetType): void {
		this.parapetType = newParapetType;
	}

	parapetTypeToString(): string {
		return `P${this.parapetType.slice(PARAPET_ENUM_PREFIX.length)}`;
	}

	toString(): string {
		return `Parapet,${this.parapetTypeToString()},${this.locationToString()}`;
	}

	toSaveString(): string {
		return `${this.parapetTypeToString()},${this.locationToString()}`;
	}
}
