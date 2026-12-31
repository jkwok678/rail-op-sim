import { formatSimTime } from "@rail-op-sim/shared";
import { useShallow } from "zustand/react/shallow";
import { useOperateStore } from "#/store/operate-store";

/** why: the view changes ten times a second, but at normal speed the clock reads the same for most of them. */
export function useOperateClock() {
	return useOperateStore(
		useShallow(({ view }) => ({
			time: view && formatSimTime(view.time, true),
			run: view?.run,
			speed: view?.speed ?? 1,
		})),
	);
}
