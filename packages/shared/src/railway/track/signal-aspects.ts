/** why: the value is how many lights the signal can show; placement always starts on the most restrictive. */
export const SignalAspect = {
	SHUNT: 1,
	TWO_ASPECT: 2,
	THREE_ASPECT: 3,
	FOUR_ASPECT: 4,
} as const;

export type SignalAspectValue =
	(typeof SignalAspect)[keyof typeof SignalAspect];
