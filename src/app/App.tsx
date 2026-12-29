import { type JSX, useState } from "react";

type Theme = "dark" | "light";

function readInitialTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "light"
    ? "light"
    : "dark";
}

export function App(): JSX.Element {
  const [theme, setTheme] = useState<Theme>(readInitialTheme);

  const nextTheme: Theme = theme === "dark" ? "light" : "dark";

  function handleToggleTheme(): void {
    document.documentElement.setAttribute("data-theme", nextTheme);
    setTheme(nextTheme);
  }

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{
        backgroundColor: "var(--color-bg-app)",
        color: "var(--color-text-primary)",
      }}
    >
      <header
        className="flex items-center justify-between px-4 py-2.5 border-b"
        style={{
          backgroundColor: "var(--color-bg-surface)",
          borderColor: "var(--color-border-subtle)",
        }}
      >
        <div className="flex items-center gap-2.5">
          <span
            className="text-xs px-1.5 py-0.5 rounded font-medium"
            style={{
              fontFamily: "var(--font-mono)",
              backgroundColor: "var(--color-bg-elevated)",
              color: "var(--color-accent-text)",
              border: "1px solid var(--color-border-subtle)",
            }}
          >
            TRK
          </span>
          <h1 className="text-sm font-semibold m-0">Trackline</h1>
        </div>
        <button
          type="button"
          onClick={handleToggleTheme}
          className="min-h-6 text-xs px-2.5 py-1 rounded cursor-pointer"
          style={{
            backgroundColor: "var(--color-bg-elevated)",
            color: "var(--color-text-primary)",
            border: "1px solid var(--color-border-strong)",
          }}
        >
          Switch to {nextTheme} theme
        </button>
      </header>

      <main className="flex-1 p-6 max-w-3xl">
        <section
          className="p-4 rounded border"
          style={{
            backgroundColor: "var(--color-bg-surface)",
            borderColor: "var(--color-border-subtle)",
          }}
        >
          <div className="flex items-center gap-2 mb-1.5">
            <span
              className="text-xs"
              style={{
                fontFamily: "var(--font-mono)",
                color: "var(--color-text-muted)",
              }}
            >
              TRK-001
            </span>
            <h2 className="text-sm font-medium m-0">
              Local-first issue workspace initialized
            </h2>
          </div>
          <p
            className="m-0 text-xs"
            style={{ color: "var(--color-text-secondary)" }}
          >
            Keyboard-first sprint and issue tracking with instant local
            persistence and patch-based undo/redo.
          </p>
        </section>
      </main>
    </div>
  );
}
