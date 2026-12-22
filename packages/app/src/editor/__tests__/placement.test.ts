// @vitest-environment jsdom

import { expect, it } from "vitest";
import { placement } from "#/editor/placement";
import { mountPlacementController } from "./mountController";

it("holds the live controller until it detaches", () => {
	const { controller } = mountPlacementController();
	expect(placement.current).toBe(controller);
	controller.detach();
	expect(placement.current).toBeNull();
});

it("keeps a newer controller when an older one detaches", () => {
	const older = mountPlacementController().controller;
	const newer = mountPlacementController().controller;
	older.detach();
	expect(placement.current).toBe(newer);
	newer.detach();
});
