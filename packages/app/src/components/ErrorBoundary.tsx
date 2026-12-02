import { Component, type ErrorInfo, type ReactNode } from "react";
import { debugLog } from "#/lib/debugLogger";

interface ErrorBoundaryProps {
	name: string;
	fallback: (args: { error: Error; reset: () => void }) => ReactNode;
	children: ReactNode;
}

interface ErrorBoundaryState {
	error: Error | null;
}

/**
 * why: React unmounts up to the nearest boundary, and with none the app goes
 * blank. A class because React has no hook for catching render errors.
 */
export class ErrorBoundary extends Component<
	ErrorBoundaryProps,
	ErrorBoundaryState
> {
	override state: ErrorBoundaryState = { error: null };

	static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
		return { error: error instanceof Error ? error : new Error(String(error)) };
	}

	override componentDidCatch(error: Error, info: ErrorInfo): void {
		debugLog("ui", `${this.props.name} crashed: ${error.message}`);
		console.error(`${this.props.name} crashed`, error, info.componentStack);
	}

	reset = (): void => {
		this.setState({ error: null });
	};

	override render(): ReactNode {
		const { error } = this.state;
		if (error) return this.props.fallback({ error, reset: this.reset });
		return this.props.children;
	}
}
