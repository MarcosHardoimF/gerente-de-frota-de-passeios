import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/app";
import "./styles.css";

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="auth">
        <h1>DJ’s CARS</h1>
        <p>Something went wrong. / Algo deu errado.</p>
        <a className="btn btn-main" href="/">
          OK
        </a>
      </main>
    );
  }
}

createRoot(document.getElementById("root")!).render(
  <Boundary>
    <QueryClientProvider client={new QueryClient()}>
      <App />
    </QueryClientProvider>
  </Boundary>,
);
