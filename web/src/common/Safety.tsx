// If a screen crashes, show a short note and bring it back, instead of leaving it blank for the rest of the night.
import { Component, type ReactNode } from "react";

/** Waits 1.5s, 3s, 6s ... up to 30s between tries, so a screen that can't recover doesn't keep hammering the server. */
export class Safety extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  static getDerivedStateFromError() { return { broken: true }; }

  componentDidCatch(error: unknown) {
    console.error("This screen crashed and is starting again:", error);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.setState({ broken: false }), Math.min(30_000, 1500 * 2 ** this.tries++));
  }
  componentWillUnmount() { clearTimeout(this.timer); }

  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div role="alert" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center", fontSize: "clamp(20px, 2.4vw, 48px)", fontWeight: 700 }}>
        <p>One moment, getting this screen back...</p>
        <button style={{ font: "inherit", padding: "0.5em 1.2em", borderRadius: 12, cursor: "pointer" }} onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}
