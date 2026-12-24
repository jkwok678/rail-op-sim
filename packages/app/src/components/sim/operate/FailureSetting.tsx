import { LevelSetting } from "#/components/sim/operate/LevelSetting";
import { setFailureMode } from "#/lib/operateActions";

export function FailureSetting() {
	return (
		<LevelSetting
			label="Random failures"
			setting="failures"
			onChange={setFailureMode}
		/>
	);
}
