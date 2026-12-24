import { LevelSetting } from "#/components/sim/operate/LevelSetting";
import { setDelayMode } from "#/lib/operateActions";

export function DelaySetting() {
	return (
		<LevelSetting
			label="Random delays"
			setting="delays"
			onChange={setDelayMode}
		/>
	);
}
